use std::cell::RefCell;
use std::path::Path;
use std::rc::Rc;
use std::time::Instant;

use anyhow::{bail, Context, Result};
use arcane_core::agent::{dispatch, mcp, CaptureFrameOptions, InspectorRequest, InspectorResponse};
use arcane_core::renderer::Renderer;
use arcane_core::scripting::frame_ops::{FrameInput, Viewport};
use arcane_core::scripting::render_ops::RenderBridgeState;
use arcane_core::scripting::ArcaneRuntime;
use serde_json::{json, Map, Value};

use super::start::StartOptions;
use super::{load, load_headless};

/// Run the `arcane call` command: load a game without a window and send it the requests of MCP tools,
/// in order. Prints one line of JSON per request. Stops at the first one that fails, because the later
/// ones were meant for a game where it worked.
pub fn run(entry: String, options: &StartOptions, size: Option<Viewport>, requests: Vec<String>) -> Result<()> {
    let requests = parse(&requests)?;
    // Only pictures and the cost of drawing need a graphics device
    let draws = |(tool, arguments): &(&str, Value)| *tool == "get_frame_stats" || arguments["capture"].is_string();
    let (mut runtime, mut camera) = if size.is_some() || requests.iter().any(draws) {
        let (runtime, camera) = Camera::open(&entry, options, size.unwrap_or(FrameInput::default().viewport))?;
        (runtime, Some(camera))
    } else {
        (load_headless(&entry, options)?, None)
    };
    for (tool, arguments) in requests {
        let response = answer(&mut runtime, camera.as_mut(), tool, arguments)?;
        // Some tools answer with indented JSON
        match serde_json::from_str::<Value>(&response.body) {
            Ok(body) => println!("{body}"),
            Err(_) => println!("{}", response.body),
        }
        if response.status >= 400 {
            bail!("{tool} failed");
        }
    }
    Ok(())
}

fn answer(
    runtime: &mut ArcaneRuntime, camera: Option<&mut Camera>, tool: &str, mut arguments: Value,
) -> Result<InspectorResponse> {
    let file = arguments["capture"].as_str().map(str::to_string);
    if let Some(file) = &file {
        if !file.ends_with(".png") {
            return Ok(InspectorResponse::bad_request("\"capture\" must be the name of a .png file"));
        }
        arguments["capture"] = true.into();
    }
    let request = match mcp::tool_request(tool, &arguments) {
        Ok(request) => request,
        Err(response) => return Ok(response),
    };
    match (request, camera) {
        (InspectorRequest::PlayFrames { params, capture }, Some(camera)) if capture.is_some() == file.is_some() => {
            if let Some(problem) = capture.as_ref().and_then(|options| camera.renderer.problem_with(options)) {
                return Ok(InspectorResponse::bad_request(&problem));
            }
            let start = Instant::now();
            let mut response = dispatch::handle_request(runtime, InspectorRequest::PlayFrames { params, capture: None });
            let took = start.elapsed().as_secs_f64() * 1000.0;
            if response.status < 400 {
                let mut body: Map<String, Value> = serde_json::from_str(&response.body)?;
                let frames = body["frames"].as_array().map_or(0, Vec::len);
                camera.script_ms = Some(took / frames.max(1) as f64);
                // Shaders can read the time. A played frame takes a 60th of a second
                camera.renderer.elapsed_time = body["frame"].as_f64().unwrap_or_default() as f32 / 60.0;
                // Also without a file: what a frame sets, such as a shader parameter, lasts
                let png = camera.draw(capture.unwrap_or_default())?;
                if let Some(file) = file {
                    write(Path::new(&file), &png).with_context(|| format!("Cannot write {file}"))?;
                    // The picture stands for the frames. A line for each of them would be 13 KB for one second
                    body.remove("frames");
                    body.insert("picture".into(), file.into());
                    response.body = Value::from(body).to_string();
                }
            }
            Ok(response)
        }
        (InspectorRequest::GetFrameStats, Some(camera)) => Ok(match camera.script_ms {
            Some(script_ms) => InspectorResponse::json(json!({
                "script_ms": (script_ms * 100.0).round() / 100.0, "draw_calls": camera.renderer.cost.draws,
                "render_passes": camera.renderer.cost.render_passes, "textures": camera.renderer.textures.count(),
            }).to_string()),
            None => InspectorResponse::bad_request("No frame was played yet. Put play_frames before get_frame_stats"),
        }),
        (request, _) => Ok(dispatch::handle_request(runtime, request)),
    }
}

fn write(file: &Path, content: &[u8]) -> std::io::Result<()> {
    std::fs::create_dir_all(file.parent().unwrap_or(Path::new("")))?;
    std::fs::write(file, content)
}

/// Draws what a game shows, without a window.
struct Camera {
    renderer: Renderer,
    /// Of each frame in the last `play_frames`, with what its answer says about the frame.
    script_ms: Option<f64>,
    bridge: Rc<RefCell<RenderBridgeState>>,
}

impl Camera {
    /// Load a game that can be pictured.
    fn open(entry: &str, options: &StartOptions, viewport: Viewport) -> Result<(ArcaneRuntime, Self)> {
        let pixels = |length: f32| (length * viewport.scale).round() as u32;
        let renderer = Renderer::without_window(pixels(viewport.width), pixels(viewport.height), viewport.scale)?;
        let mut bridge = None;
        let runtime = load(entry, options, |import_map, folder| {
            let mut state = RenderBridgeState::without_saves(folder);
            // The game may ask for it while it loads
            state.input.viewport = viewport;
            let bridge = bridge.insert(Rc::new(RefCell::new(state)));
            ArcaneRuntime::new_with_render_bridge_and_import_map(bridge.clone(), import_map)
        })?;
        Ok((runtime, Self { renderer, script_ms: None, bridge: bridge.context("The game was not loaded")? }))
    }

    /// Draw the last frame that was played.
    fn draw(&mut self, options: CaptureFrameOptions) -> Result<Vec<u8>> {
        let mut bridge = self.bridge.borrow_mut();
        for request in bridge.requests.drain(..) {
            self.renderer.handle(request);
        }
        self.renderer.take_arrived(); // The bridge knew before
        self.renderer.take_picture(&mut std::mem::take(&mut bridge.frame), options)
    }
}

/// Read `WIDTHxHEIGHT`, or `WIDTHxHEIGHT@SCALE` for a screen with more pixels.
pub fn parse_size(text: &str) -> Result<Viewport, String> {
    let (size, scale) = text.split_once('@').unwrap_or((text, "1"));
    let sides = size.split_once('x').and_then(|(width, height)| Some((width.parse::<u16>().ok()?, height.parse::<u16>().ok()?)));
    match (sides, scale.parse::<f32>()) {
        (Some((width, height)), Ok(scale)) if width > 0 && height > 0 && (1.0..=4.0).contains(&scale)
            && f32::from(width.max(height)) * scale <= 8192.0 => // What every device can draw
            Ok(Viewport { width: width.into(), height: height.into(), scale }),
        _ => Err("write WIDTHxHEIGHT, such as 390x844, or 390x844@2 for two pixels in each unit. At most 8192 pixels and @4".into()),
    }
}

/// For `arcane call --help`.
pub fn tools_help() -> String {
    format!("Tools, with their arguments. `?` marks those that can be left out:\n{}", mcp::describe_tools())
}

/// Pair each tool with the JSON object that follows it, if one does.
fn parse(requests: &[String]) -> Result<Vec<(&str, Value)>> {
    let mut parsed: Vec<(&str, Value)> = Vec::new();
    for word in requests {
        if !word.trim_start().starts_with(['{', '[']) {
            parsed.push((word, Value::Null));
            continue;
        }
        let arguments = match serde_json::from_str(word) {
            Ok(arguments) => arguments,
            Err(error) => bail!("Invalid JSON {word}: {error}"),
        };
        match parsed.last_mut() {
            Some((_, slot)) if slot.is_null() => *slot = arguments,
            _ => bail!("No tool before {word}. Write a tool name, then its arguments"),
        }
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::{parse, parse_size};
    use serde_json::json;

    fn words(words: &[&str]) -> Vec<String> {
        words.iter().map(|word| word.to_string()).collect()
    }

    #[test]
    fn arguments_belong_to_the_tool_before_them() {
        let requests = words(&["list_actions", "execute_action", r#"{"name":"hit"}"#, "observe"]);
        let expected = vec![("list_actions", json!(null)), ("execute_action", json!({"name": "hit"})), ("observe", json!(null))];
        assert_eq!(parse(&requests).unwrap(), expected);
    }

    #[test]
    fn a_size_has_two_sides_and_may_have_a_scale() {
        let size = |text| parse_size(text).map(|size| (size.width, size.height, size.scale));
        assert_eq!(size("390x844"), Ok((390.0, 844.0, 1.0)));
        assert_eq!(size("390x844@2"), Ok((390.0, 844.0, 2.0)));
        for bad in ["390", "390x", "0x10", "390x844@", "390x844@9", "9000x10", "5000x10@2", "-1x5", "390 x 844", "10x10@NaN"] {
            assert!(size(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn arguments_without_a_tool_or_that_are_not_json_are_errors() {
        for bad in [&["{}"][..], &["observe", "{}", "{}"], &["observe", "{"]] {
            assert!(parse(&words(bad)).is_err(), "{bad:?}");
        }
    }
}
