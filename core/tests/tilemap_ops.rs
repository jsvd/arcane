//! Which tiles `op_draw_tilemap` submits, and where it sends them.

#![cfg(feature = "renderer")]

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;

use arcane_core::renderer::SpriteCommand;
use arcane_core::scripting::ArcaneRuntime;
use arcane_core::scripting::render_ops::RenderBridgeState;
use arcane_core::scripting::target_ops::TargetState;

/// Run a script with a 100 by 100 map of 16-pixel tiles called `map`, in a window
/// of 1000 by 700. Returns the sprites for the window and those for render targets.
fn draw(script: &str) -> (Vec<SpriteCommand>, Vec<SpriteCommand>) {
    let bridge = Rc::new(RefCell::new(RenderBridgeState::new(PathBuf::from("."))));
    bridge.borrow_mut().viewport_width = 1000.0;
    bridge.borrow_mut().viewport_height = 700.0;
    let mut runtime = ArcaneRuntime::new_with_render_bridge(bridge.clone());
    runtime
        .execute_script_string(
            "<test>",
            format!(
                "const ops = Deno.core.ops;
                const map = ops.op_create_tilemap(1, 100, 100, 16, 1, 1);
                for (let i = 0; i < 10000; i++) ops.op_set_tile(map, i % 100, Math.floor(i / 100), 1);
                {script}"
            ),
        )
        .unwrap();
    let state = runtime.inner().op_state();
    let targets = state.borrow().borrow::<Rc<RefCell<TargetState>>>().clone();
    let in_targets = targets.borrow_mut().target_sprite_queues.drain().flat_map(|(_, q)| q).collect();
    let in_window = std::mem::take(&mut bridge.borrow_mut().sprite_commands);
    (in_window, in_targets)
}

/// First and last column and row, and the number of tiles.
fn extent(tiles: &[SpriteCommand]) -> (u32, u32, u32, u32, usize) {
    let columns = tiles.iter().map(|t| (t.x / 16.0) as u32);
    let rows = tiles.iter().map(|t| (t.y / 16.0) as u32);
    (
        columns.clone().min().unwrap(), columns.max().unwrap(),
        rows.clone().min().unwrap(), rows.max().unwrap(), tiles.len(),
    )
}

#[test]
fn the_whole_window_gets_tiles_and_no_more() {
    // 1000 / 16 = 62.5 and 700 / 16 = 43.75
    let (window, _) = draw("ops.op_draw_tilemap(map, 0, 0, 0);");
    assert_eq!(extent(&window), (0, 62, 0, 43, 63 * 44));

    // Shows x 160 to 660 and y 80 to 430.
    let (window, _) = draw("ops.op_set_camera(160, 80, 2); ops.op_draw_tilemap(map, 0, 0, 0);");
    assert_eq!(extent(&window), (10, 41, 5, 26, 32 * 22));
}

#[test]
fn camera_bounds_move_the_visible_tiles() {
    // The renderer moves this camera to (600, 0), so x 600 to 1600 shows.
    let (window, _) = draw(
        "ops.op_set_camera_bounds(0, 0, 1600, 1600);
        ops.op_set_camera(1500, -300, 1);
        ops.op_draw_tilemap(map, 0, 0, 0);",
    );
    assert_eq!(extent(&window), (37, 99, 0, 43, 63 * 44));
}

#[test]
fn an_active_render_target_receives_the_tiles_it_can_show() {
    let (window, target) = draw(
        "const target = ops.op_create_render_target(64, 40);
        ops.op_set_camera(800, 800, 1);
        ops.op_begin_render_target(target);
        ops.op_draw_tilemap(map, 0, 0, 0);
        ops.op_end_render_target();",
    );
    assert!(window.is_empty());
    assert_eq!(extent(&target), (0, 3, 0, 2, 4 * 3));
}
