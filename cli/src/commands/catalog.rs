use anyhow::Result;
use arcane_core::agent::local_http;
use include_dir::{include_dir, Dir};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::Command;

static CATALOG_DIR: Dir<'static> = include_dir!("$OUT_DIR/catalog");

// ---------------------------------------------------------------------------
// Data types
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct Catalog {
    packs: Vec<CatalogPack>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct CatalogPack {
    id: String,
    name: String,
    source: String,
    #[serde(default)]
    tile_size: Option<u32>,
    #[serde(default)]
    spacing: Option<u32>,
    #[serde(default)]
    grid_offset: Option<GridOffset>,
    #[serde(default)]
    tags: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct GridOffset {
    x: i32,
    y: i32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PackView {
    id: String,
    name: String,
    source: String,
    tile_size: Option<u32>,
    spacing: Option<u32>,
    grid_offset: Option<GridOffset>,
    tags: Vec<String>,
    downloaded: bool,
    #[serde(skip_serializing_if = "String::is_empty")]
    thumbnail_data: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PackMeta {
    id: String,
    name: String,
    source: String,
    tile_size: Option<u32>,
    spacing: Option<u32>,
    grid_offset: Option<GridOffset>,
    sheet_path: String,
    cache_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SpriteEntry {
    name: String,
    relative_path: String,
}

// ---------------------------------------------------------------------------
// Embedded data helpers
// ---------------------------------------------------------------------------

fn find_catalog_dir() -> Option<PathBuf> {
    // Walk up from executable looking for catalog/ directory (repo dev mode)
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|p| p.to_path_buf());
        while let Some(d) = dir {
            let candidate = d.join("catalog");
            if candidate.exists() && candidate.join("catalog.json").exists() {
                return Some(candidate);
            }
            dir = d.parent().map(|p| p.to_path_buf());
        }
    }

    // Try CWD parents
    if let Ok(cwd) = std::env::current_dir() {
        let mut dir = Some(cwd);
        while let Some(d) = dir {
            let candidate = d.join("catalog");
            if candidate.exists() && candidate.join("catalog.json").exists() {
                return Some(candidate);
            }
            dir = d.parent().map(|p| p.to_path_buf());
        }
    }

    None
}

fn load_catalog_json() -> String {
    if let Some(dir) = find_catalog_dir() {
        if let Ok(content) = fs::read_to_string(dir.join("catalog.json")) {
            return content;
        }
    }
    // Fall back to embedded
    CATALOG_DIR
        .get_file("catalog.json")
        .and_then(|f| f.contents_utf8())
        .unwrap_or("{\"packs\":[]}")
        .to_string()
}

fn load_html_template(name: &str) -> String {
    if let Some(dir) = find_catalog_dir() {
        let path = dir.join("html").join(name);
        if let Ok(content) = fs::read_to_string(&path) {
            return content;
        }
    }
    // Fall back to embedded
    let path = format!("html/{}", name);
    CATALOG_DIR
        .get_file(&path)
        .and_then(|f| f.contents_utf8())
        .unwrap_or("<html><body>Template not found</body></html>")
        .to_string()
}

fn load_sound_pack_json(filename: &str) -> Option<String> {
    if let Some(dir) = find_catalog_dir() {
        let path = dir.join("sounds").join("kenney").join(filename);
        if let Ok(content) = fs::read_to_string(&path) {
            return Some(content);
        }
    }
    let path = format!("sounds/kenney/{}", filename);
    CATALOG_DIR
        .get_file(&path)
        .and_then(|f| f.contents_utf8())
        .map(|s| s.to_string())
}

// ---------------------------------------------------------------------------
// Cache directory
// ---------------------------------------------------------------------------

fn cache_dir() -> PathBuf {
    dirs_cache().join("arcane").join("packs")
}

fn dirs_cache() -> PathBuf {
    // Not $HOME, which Windows does not have
    std::env::home_dir().map_or_else(std::env::temp_dir, |home| home.join(".cache"))
}

fn is_pack_downloaded(pack_id: &str) -> bool {
    let dir = cache_dir().join(pack_id);
    dir.exists() && dir.is_dir()
}

// ---------------------------------------------------------------------------
// Image / thumbnail helpers
// ---------------------------------------------------------------------------

fn find_pack_image(pack_id: &str) -> Option<PathBuf> {
    let pack_dir = cache_dir().join(pack_id);
    if !pack_dir.exists() {
        return None;
    }

    let possible = [
        "Preview.png",
        "preview.png",
        "Sample.png",
        "sample.png",
        "Tilemap/tilemap_packed.png",
        "Tilemap/tilemap.png",
        "Spritesheet/sheet.png",
        "Tilesheet/tilesheet.png",
        "Tilesheet/monochrome_packed.png",
    ];

    for p in &possible {
        let full = pack_dir.join(p);
        if full.exists() {
            return Some(full);
        }
    }

    // Recursive PNG search (depth <= 2)
    find_png_recursive(&pack_dir, 0)
}

fn find_png_recursive(dir: &Path, depth: u32) -> Option<PathBuf> {
    if depth > 2 {
        return None;
    }
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return None,
    };

    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            if name.starts_with('.') {
                continue;
            }
            if path.is_file() && name.ends_with(".png") {
                return Some(path);
            }
            if path.is_dir() {
                subdirs.push(path);
            }
        }
    }

    for sub in subdirs {
        if let Some(found) = find_png_recursive(&sub, depth + 1) {
            return Some(found);
        }
    }

    None
}

fn image_to_base64(path: &Path) -> String {
    match fs::read(path) {
        Ok(data) => {
            use base64::Engine;
            let b64 = base64::engine::general_purpose::STANDARD.encode(&data);
            format!("data:image/png;base64,{}", b64)
        }
        Err(_) => String::new(),
    }
}


fn get_sheet_path(pack_id: &str) -> String {
    let pack_dir = cache_dir().join(pack_id);
    if let Some(img) = find_pack_image(pack_id) {
        if let Ok(rel) = img.strip_prefix(&pack_dir) {
            return rel.to_string_lossy().to_string();
        }
    }
    String::new()
}

fn scan_individual_sprites(pack_id: &str) -> Vec<SpriteEntry> {
    let pack_dir = cache_dir().join(pack_id);
    if !pack_dir.exists() {
        return Vec::new();
    }

    let skip_files: std::collections::HashSet<&str> = [
        "Preview.png",
        "preview.png",
        "Sample.png",
        "sample.png",
        "License.txt",
    ]
    .into_iter()
    .collect();
    let skip_dirs: std::collections::HashSet<&str> = ["Models", ".DS_Store"].into_iter().collect();

    let mut sprites = Vec::new();
    scan_sprites_recursive(&pack_dir, &pack_dir, &skip_files, &skip_dirs, &mut sprites);
    sprites.sort_by(|a, b| a.name.cmp(&b.name));
    sprites
}

fn scan_sprites_recursive(
    root: &Path,
    dir: &Path,
    skip_files: &std::collections::HashSet<&str>,
    skip_dirs: &std::collections::HashSet<&str>,
    sprites: &mut Vec<SpriteEntry>,
) {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let name = match path.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => continue,
        };

        if name.starts_with('.') || skip_files.contains(name.as_str()) || skip_dirs.contains(name.as_str()) {
            continue;
        }

        if path.is_dir() {
            scan_sprites_recursive(root, &path, skip_files, skip_dirs, sprites);
        } else if name.ends_with(".png") {
            let relative = path.strip_prefix(root).unwrap_or(&path);
            let sprite_name = name.strip_suffix(".png").unwrap_or(&name).to_string();
            sprites.push(SpriteEntry {
                name: sprite_name,
                relative_path: relative.to_string_lossy().to_string(),
            });
        }
    }
}

fn list_pack_pngs(packs: &Path, pack_id: &str) -> Vec<String> {
    let Some(pack_dir) = pack_dir(packs, pack_id) else { return Vec::new() };
    let mut files = Vec::new();
    collect_pngs_recursive(&pack_dir, &pack_dir, &mut files);
    files.sort();
    files
}

fn collect_pngs_recursive(root: &Path, dir: &Path, out: &mut Vec<String>) {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = match path.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => continue,
        };
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            collect_pngs_recursive(root, &path, out);
        } else if name.ends_with(".png") {
            if let Ok(rel) = path.strip_prefix(root) {
                // They become parts of URLs, which have no backslashes
                let parts: Vec<_> = rel.iter().map(|part| part.to_string_lossy()).collect();
                out.push(parts.join("/"));
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Adding a pack
// ---------------------------------------------------------------------------

/// The site gives packs only to browsers, so a person downloads one and drops the file onto the page.
const LARGEST_ZIP: u64 = 1 << 30;

/// Unpack a zip file into the folder of a pack, which appears only when all of it is there.
fn add_pack(packs: &Path, pack_id: &str, file: &mut dyn Read) -> Result<(), String> {
    fs::create_dir_all(packs).map_err(|e| format!("Cannot create {}: {e}", packs.display()))?;
    let work = tempfile::Builder::new().prefix(".adding-").tempdir_in(packs).map_err(|e| format!("Cannot write to {}: {e}", packs.display()))?;
    let (zip, unpacked, pack) = (work.path().join("pack.zip"), work.path().join("pack"), packs.join(pack_id));
    let mut out = fs::File::create(&zip).map_err(|e| format!("Cannot write the file: {e}"))?;
    let bytes = std::io::copy(&mut file.take(LARGEST_ZIP + 1), &mut out).map_err(|e| format!("Cannot write the file: {e}"))?;
    drop(out);
    if bytes > LARGEST_ZIP {
        return Err("The file is larger than 1 GB".into());
    }
    let mut start = [0; 4];
    let read = fs::File::open(&zip).and_then(|mut file| file.read(&mut start)).unwrap_or(0);
    if read < 4 || start != *b"PK\x03\x04" {
        return Err("This is not a zip file. Take the one that the Download button of the site gives you".into());
    }
    // The tar of Windows unpacks what there is of half a file, and says that all went well
    if !is_whole(&zip, bytes).unwrap_or(false) {
        return Err("The file ends too early. Wait until your browser has all of it, or download it again".into());
    }
    fs::create_dir(&unpacked).map_err(|e| format!("Cannot create a folder: {e}"))?;
    extract(&zip, &unpacked)?;
    if pack.exists() {
        fs::remove_dir_all(&pack).map_err(|e| format!("Cannot replace {}: {e}", pack.display()))?;
    }
    fs::rename(&unpacked, &pack).map_err(|e| format!("Cannot create {}: {e}", pack.display()))
}

/// Whether a zip file has its last part, the record that says where the list of its files is. A comment of up to 64 KB may follow.
fn is_whole(zip: &Path, bytes: u64) -> std::io::Result<bool> {
    let mut file = fs::File::open(zip)?;
    file.seek(SeekFrom::Start(bytes.saturating_sub(22 + 0xffff)))?;
    let mut end = Vec::new();
    file.read_to_end(&mut end)?;
    Ok(end.windows(4).any(|four| four == b"PK\x05\x06"))
}

/// Id and name of each sound pack.
fn sound_pack_names() -> Vec<(String, String)> {
    let index = load_sound_pack_json("_index.json").and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
    let text = |pack: &serde_json::Value, key: &str| pack.get(key).and_then(|v| v.as_str()).map(str::to_string);
    index.as_ref().and_then(|index| index.get("packs")?.as_array()).into_iter().flatten()
        .filter_map(|pack| Some((text(pack, "id")?, text(pack, "name")?))).collect()
}

/// The name of a pack that the catalog knows, and whether it has sounds.
fn known_pack(id: &str, packs: &[CatalogPack]) -> Option<(String, bool)> {
    let sounds = sound_pack_names().into_iter().find(|(sound, _)| sound == id).map(|(_, name)| (name, true));
    sounds.or_else(|| packs.iter().find(|pack| pack.id == id).map(|pack| (pack.name.clone(), false)))
}

fn render_add(id: &str, name: &str, sounds: bool) -> String {
    let (next, back) = if sounds { (format!("/sounds?pack={id}"), "/sounds") } else { (format!("/pack/{id}"), "/") };
    let pack = serde_json::json!({ "id": id, "name": name, "page": format!("https://kenney.nl/assets/{id}"), "next": next, "back": back });
    load_html_template("add.html").replace("{{PACK_JSON}}", &pack.to_string())
}

fn extract(zip: &Path, folder: &Path) -> Result<(), String> {
    // Windows has no unzip, but its tar reads zip files
    let status = if cfg!(windows) {
        Command::new("tar").arg("-xf").arg(zip).arg("-C").arg(folder).status()
    } else {
        Command::new("unzip").args(["-q", "-o"]).arg(zip).arg("-d").arg(folder).status()
    };
    match status {
        Ok(status) if status.success() => Ok(()),
        Ok(_) => Err("The pack could not be extracted".into()),
        Err(e) => Err(format!("Cannot extract the pack: {e}")),
    }
}

// ---------------------------------------------------------------------------
// HTTP response helpers
// ---------------------------------------------------------------------------

fn respond_html(html: &str) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    build_response(200, "text/html; charset=utf-8", html.as_bytes())
}

fn respond_json(json: &str) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    build_response(200, "application/json", json.as_bytes())
}

fn respond_404(msg: &str) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    build_response(404, "text/plain", msg.as_bytes())
}

fn respond_file(path: &Path) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    match fs::read(path) {
        Ok(data) => {
            let content_type = match path.extension().and_then(|e| e.to_str()) {
                Some("png") => "image/png",
                Some("jpg" | "jpeg") => "image/jpeg",
                Some("ogg") => "audio/ogg",
                Some("wav") => "audio/wav",
                Some("mp3") => "audio/mpeg",
                _ => "application/octet-stream",
            };
            build_response(200, content_type, &data)
        }
        Err(_) => respond_404("File not found"),
    }
}

fn build_response(
    status: u16,
    content_type: &str,
    data: &[u8],
) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    let data = data.to_vec();
    let data_len = data.len();

    let status = tiny_http::StatusCode(status);
    let ct = tiny_http::Header::from_bytes(&b"Content-Type"[..], content_type.as_bytes()).unwrap();

    tiny_http::Response::new(
        status,
        vec![ct],
        std::io::Cursor::new(data),
        Some(data_len),
        None,
    )
}

// ---------------------------------------------------------------------------
// Sound data loading
// ---------------------------------------------------------------------------

fn load_sound_packs() -> String {
    let index_json = match load_sound_pack_json("_index.json") {
        Some(j) => j,
        None => return "[]".to_string(),
    };

    let index: serde_json::Value = match serde_json::from_str(&index_json) {
        Ok(v) => v,
        Err(_) => return "[]".to_string(),
    };

    let mut sound_packs = Vec::new();

    if let Some(packs) = index.get("packs").and_then(|p| p.as_array()) {
        for pack_entry in packs {
            let id = pack_entry.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let filename = format!("{}.json", id);

            if let Some(pack_json) = load_sound_pack_json(&filename) {
                if let Ok(mut pack_data) = serde_json::from_str::<serde_json::Value>(&pack_json) {
                    // Check if the sound pack is downloaded
                    let downloaded = is_pack_downloaded(id);
                    pack_data
                        .as_object_mut()
                        .map(|o| o.insert("downloaded".to_string(), serde_json::Value::Bool(downloaded)));

                    sound_packs.push(pack_data);
                }
            }
        }
    }

    serde_json::to_string(&sound_packs).unwrap_or_else(|_| "[]".to_string())
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

pub fn run(pack_id: Option<String>, sounds: bool, browser: Option<String>) -> Result<()> {
    let catalog_json = load_catalog_json();
    let catalog: Catalog = serde_json::from_str(&catalog_json)
        .map_err(|e| anyhow::anyhow!("Failed to parse catalog.json: {}", e))?;

    let cache = cache_dir();
    fs::create_dir_all(&cache)?;

    if let Some(id) = &pack_id {
        if known_pack(id, &catalog.packs).is_none() {
            anyhow::bail!("Pack '{}' not found in catalog", id);
        }
    }

    // Start server on auto-assigned port
    let (server, port) = local_http::bind(0)
        .map_err(|e| anyhow::anyhow!("Failed to start server: {}", e))?;

    // Determine initial URL
    let missing = pack_id.as_ref().filter(|id| !is_pack_downloaded(id));
    let url = if let Some(id) = missing {
        eprintln!("[catalog] '{id}' is not on this computer yet. The page says how to get it");
        format!("http://127.0.0.1:{port}/add/{id}")
    } else if sounds {
        if let Some(ref id) = pack_id {
            format!("http://127.0.0.1:{}/sounds?pack={}", port, id)
        } else {
            format!("http://127.0.0.1:{}/sounds", port)
        }
    } else if let Some(ref id) = pack_id {
        format!("http://127.0.0.1:{}/pack/{}", port, id)
    } else {
        format!("http://127.0.0.1:{}", port)
    };

    eprintln!("[catalog] Listening on {}", url);

    // Open browser
    open_browser(&url, browser.as_deref());

    // Request loop
    for mut request in local_http::requests(&server) {
        let url_str = request.url().to_string();
        let method = request.method().as_str().to_uppercase();

        // Read body for POST
        let body = if method == "POST" && url_str == "/done" {
            let mut buf = String::new();
            let _ = request.as_reader().read_to_string(&mut buf);
            buf
        } else {
            String::new()
        };

        let path = url_str.split('?').next().unwrap_or(&url_str);

        let resp = match (method.as_str(), path) {
            ("GET", "/") => {
                let html = render_browse(&catalog.packs);
                respond_html(&html)
            }

            ("GET", "/sounds") => {
                let html = render_sounds();
                respond_html(&html)
            }

            ("GET", p) if p.starts_with("/pack/") => {
                let id = p.strip_prefix("/pack/").unwrap_or("");
                if is_pack_downloaded(id) {
                    // Always use unified view - supports both sheets and individual sprites
                    let html = render_unified(id, &catalog.packs);
                    respond_html(&html)
                } else {
                    respond_404("Pack not found or not downloaded")
                }
            }

            ("GET", p) if p.starts_with("/pack-files/") => {
                let id = p.strip_prefix("/pack-files/").unwrap_or("");
                let files = list_pack_pngs(&cache_dir(), id);
                let json = serde_json::to_string(&files).unwrap_or_else(|_| "[]".to_string());
                respond_json(&json)
            }

            ("GET", p) if p.starts_with("/sprite/") => {
                let rest = p.strip_prefix("/sprite/").unwrap_or("");
                serve_pack_file(rest)
            }

            ("GET", p) if p.starts_with("/audio/") => {
                let rest = p.strip_prefix("/audio/").unwrap_or("");
                serve_pack_file(rest)
            }

            ("GET", p) if p.starts_with("/add/") => {
                let id = p.strip_prefix("/add/").unwrap_or("");
                match known_pack(id, &catalog.packs) {
                    Some((name, sounds)) => respond_html(&render_add(id, &name, sounds)),
                    None => respond_404("Pack not found"),
                }
            }

            ("POST", p) if p.starts_with("/add/") => {
                let id = p.strip_prefix("/add/").unwrap_or("");
                let added = match known_pack(id, &catalog.packs) {
                    Some(_) => add_pack(&cache_dir(), id, request.as_reader()),
                    None => Err("The catalog does not know this pack".into()),
                };
                match added {
                    Ok(()) => respond_json("{\"success\":true}"),
                    Err(e) => respond_json(&serde_json::json!({"success": false, "error": e}).to_string()),
                }
            }

            ("POST", "/done") => {
                // Print the selection JSON to stdout
                println!("{}", body);
                let resp = respond_json("{\"ok\":true}");
                let _ = request.respond(resp);
                // Exit after a brief delay to let the response flush
                std::thread::sleep(std::time::Duration::from_millis(200));
                std::process::exit(0);
            }

            _ => respond_404("Not found"),
        };

        let _ = request.respond(resp);
    }

    Ok(())
}

// ---------------------------------------------------------------------------
// Template rendering
// ---------------------------------------------------------------------------

fn render_browse(packs: &[CatalogPack]) -> String {
    let pack_views: Vec<PackView> = packs
        .iter()
        .map(|p| {
            let downloaded = is_pack_downloaded(&p.id);
            let thumbnail_data = if downloaded {
                find_pack_image(&p.id)
                    .map(|path| image_to_base64(&path))
                    .unwrap_or_default()
            } else {
                String::new()
            };

            PackView {
                id: p.id.clone(),
                name: p.name.clone(),
                source: p.source.clone(),
                tile_size: p.tile_size,
                spacing: p.spacing,
                grid_offset: p.grid_offset.clone(),
                tags: p.tags.clone(),
                downloaded,
                thumbnail_data,
            }
        })
        .collect();

    let packs_json = serde_json::to_string(&pack_views).unwrap_or_else(|_| "[]".to_string());

    let template = load_html_template("browse.html");
    template.replace("{{PACKS_JSON}}", &packs_json)
}

fn render_unified(pack_id: &str, packs: &[CatalogPack]) -> String {
    let pack = match packs.iter().find(|p| p.id == pack_id) {
        Some(p) => p,
        None => return "Pack not found".to_string(),
    };

    let sheet_path = get_sheet_path(pack_id);
    let cache_path = cache_dir().join(pack_id);
    let image_path = cache_path.join(&sheet_path);
    let image_data = if image_path.exists() {
        image_to_base64(&image_path)
    } else {
        String::new()
    };

    // Get individual sprites
    let sprites = scan_individual_sprites(pack_id);
    let sprites_json = serde_json::to_string(&sprites).unwrap_or_else(|_| "[]".to_string());

    // Pack metadata
    let meta = PackMeta {
        id: pack.id.clone(),
        name: pack.name.clone(),
        source: pack.source.clone(),
        tile_size: pack.tile_size,
        spacing: pack.spacing,
        grid_offset: pack.grid_offset.clone(),
        sheet_path,
        cache_path: cache_path.to_string_lossy().to_string(),
    };

    let meta_json = serde_json::to_string(&meta).unwrap_or_else(|_| "{}".to_string());

    // Use sheet.html template with sprites data injected
    let template = load_html_template("sheet.html");
    template
        .replace("{{PACK_META_JSON}}", &meta_json)
        .replace("{{IMAGE_DATA}}", &image_data)
        .replace("{{SPRITES_JSON}}", &sprites_json)
}



fn render_sounds() -> String {
    let sound_packs_json = load_sound_packs();

    let template = load_html_template("sounds.html");
    template.replace("{{SOUND_PACKS_JSON}}", &sound_packs_json)
}

// ---------------------------------------------------------------------------
// File serving
// ---------------------------------------------------------------------------

/// The folder of a downloaded pack, or None if `id` leads anywhere else.
fn pack_dir(packs: &Path, id: &str) -> Option<PathBuf> {
    let packs = packs.canonicalize().ok()?;
    let dir = packs.join(id).canonicalize().ok()?;
    (dir.parent() == Some(packs.as_path())).then_some(dir)
}

/// The file for "{pack id}/{encoded path}", or None if it does not exist or is outside the pack.
/// Compares resolved paths, so `..`, absolute paths and symbolic links cannot get around it.
fn pack_file(packs: &Path, path: &str) -> Option<PathBuf> {
    let (id, relative) = path.split_once('/')?;
    let dir = pack_dir(packs, id)?;
    let file = dir.join(urlencoding_decode(relative)).canonicalize().ok()?;
    file.starts_with(&dir).then_some(file)
}

fn serve_pack_file(path: &str) -> tiny_http::Response<std::io::Cursor<Vec<u8>>> {
    match pack_file(&cache_dir(), path) {
        Some(file) => respond_file(&file),
        None => respond_404("File not found"),
    }
}

/// Simple percent-decoding for URL paths
fn urlencoding_decode(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    let mut chars = s.bytes();

    while let Some(b) = chars.next() {
        if b == b'%' {
            let h = chars.next().unwrap_or(b'0');
            let l = chars.next().unwrap_or(b'0');
            let byte = hex_val(h) * 16 + hex_val(l);
            result.push(byte as char);
        } else if b == b'+' {
            result.push(' ');
        } else {
            result.push(b as char);
        }
    }

    result
}

fn hex_val(b: u8) -> u8 {
    match b {
        b'0'..=b'9' => b - b'0',
        b'a'..=b'f' => b - b'a' + 10,
        b'A'..=b'F' => b - b'A' + 10,
        _ => 0,
    }
}

// ---------------------------------------------------------------------------
// Browser opening
// ---------------------------------------------------------------------------

fn open_browser(url: &str, browser: Option<&str>) {
    let result = match browser {
        Some(app) if cfg!(target_os = "macos") => {
            Command::new("open").args(["-a", app, url]).status()
        }
        Some(app) => Command::new(app).arg(url).status(),
        None if cfg!(target_os = "macos") => Command::new("open").arg(url).status(),
        None if cfg!(target_os = "windows") => {
            Command::new("cmd").args(["/C", "start", url]).status()
        }
        None => Command::new("xdg-open").arg(url).status(),
    };

    if let Err(e) = result {
        eprintln!("[catalog] Could not open browser: {}. Open {} manually.", e, url);
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urlencoding_decode_basic() {
        assert_eq!(urlencoding_decode("hello%20world"), "hello world");
        assert_eq!(urlencoding_decode("foo/bar"), "foo/bar");
        assert_eq!(urlencoding_decode("a%2Fb"), "a/b");
    }

    #[test]
    fn hex_val_works() {
        assert_eq!(hex_val(b'0'), 0);
        assert_eq!(hex_val(b'9'), 9);
        assert_eq!(hex_val(b'a'), 10);
        assert_eq!(hex_val(b'f'), 15);
        assert_eq!(hex_val(b'A'), 10);
        assert_eq!(hex_val(b'F'), 15);
    }

    /// `My Tiles/hero.txt`, compressed.
    const ZIP: &str = "UEsDBBQAAAAIAAAAmV2RhASQCQAAABMAAAARAAAATXkgVGlsZXMvaGVyby50eHTLSC3KV8hAIQBQSwECFAMUAAAACAAAAJldkYQEkAkAAAATAAAAEQAAAAAAAAAAAAAAgAEAAAAATXkgVGlsZXMvaGVyby50eHRQSwUGAAAAAAEAAQA/AAAAOAAAAAAA";

    /// `packs/tiles` with a file, and a secret file at each place that a bad path could reach.
    fn packs_with_secrets(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("arcane-catalog-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let packs = root.join("packs");
        fs::create_dir_all(packs.join("tiles/My Sprites")).unwrap();
        fs::create_dir_all(packs.join("other")).unwrap();
        for file in ["packs/tiles/My Sprites/hero.png", "packs/tiles/a..b.png", "packs/other/secret.png", "packs/secret.png", "secret.png"] {
            fs::write(root.join(file), file).unwrap();
        }
        packs
    }

    #[test]
    fn pack_files_are_found_by_encoded_path() {
        let packs = packs_with_secrets("found");
        for path in ["tiles/My%20Sprites/hero.png", "tiles/My%20Sprites%2Fhero.png", "tiles/a..b.png", "tiles/%61%2e%2eb.png"] {
            assert!(pack_file(&packs, path).is_some(), "{path}");
        }
        assert_eq!(list_pack_pngs(&packs, "tiles"), ["My Sprites/hero.png", "a..b.png"]);
        fs::remove_dir_all(packs.parent().unwrap()).unwrap();
    }

    #[test]
    fn nothing_outside_a_pack_is_served() {
        let packs = packs_with_secrets("outside");
        let absolute = packs.join("secret.png").display().to_string();
        let encoded = absolute.replace('/', "%2F");
        for path in [
            "tiles/../secret.png",
            "tiles/../../secret.png",
            "tiles/../other/secret.png",
            "tiles/%2e%2e/secret.png",
            "tiles/%2E%2E%2Fsecret.png",
            "tiles/.%2e/%2e./secret.png",
            "tiles/My%20Sprites/..%2f..%2f..%2fsecret.png",
            "../secret.png",
            "../packs/secret.png",
            "./secret.png",
            "/secret.png",
            "tiles",
            &format!("tiles/{absolute}"),
            &format!("tiles/{encoded}"),
        ] {
            assert_eq!(pack_file(&packs, path), None, "{path}");
        }
        for id in ["..", ".", "", "../..", "tiles/..", &absolute] {
            assert!(list_pack_pngs(&packs, id).is_empty(), "{id}");
        }
        fs::remove_dir_all(packs.parent().unwrap()).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn links_out_of_a_pack_are_not_followed() {
        let packs = packs_with_secrets("links");
        std::os::unix::fs::symlink(packs.join("secret.png"), packs.join("tiles/link.png")).unwrap();
        std::os::unix::fs::symlink(&packs, packs.join("tiles/up")).unwrap();
        for path in ["tiles/link.png", "tiles/up/secret.png"] {
            assert_eq!(pack_file(&packs, path), None, "{path}");
        }
        fs::remove_dir_all(packs.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_pack_is_extracted() {
        let folder = tempfile::tempdir().unwrap();
        let zip = folder.path().join("my pack.zip");
        fs::write(&zip, base64::Engine::decode(&base64::engine::general_purpose::STANDARD, ZIP).unwrap()).unwrap();
        extract(&zip, folder.path()).unwrap();
        assert_eq!(fs::read_to_string(folder.path().join("My Tiles/hero.txt")).unwrap(), "hero hero hero hero");
    }

    fn zip() -> Vec<u8> {
        base64::Engine::decode(&base64::engine::general_purpose::STANDARD, ZIP).unwrap()
    }

    #[test]
    fn a_dropped_file_becomes_a_pack() {
        let folder = tempfile::tempdir().unwrap();
        let packs = folder.path().join("packs");
        let inside = |path: &str| fs::read_to_string(packs.join(path)).ok();
        add_pack(&packs, "tiles", &mut zip().as_slice()).unwrap();
        assert_eq!(inside("tiles/My Tiles/hero.txt").as_deref(), Some("hero hero hero hero"));
        // A second time replaces it, and nothing old stays
        fs::write(packs.join("tiles/old.txt"), "old").unwrap();
        add_pack(&packs, "tiles", &mut zip().as_slice()).unwrap();
        assert_eq!((inside("tiles/old.txt"), inside("tiles/My Tiles/hero.txt").is_some()), (None, true));
        assert_eq!(fs::read_dir(&packs).unwrap().count(), 1, "nothing is left beside the pack");
    }

    #[test]
    fn a_wrong_file_changes_nothing() {
        let folder = tempfile::tempdir().unwrap();
        let packs = folder.path();
        add_pack(packs, "tiles", &mut zip().as_slice()).unwrap();
        // What the site answers to a program
        let page = add_pack(packs, "tiles", &mut "<!DOCTYPE HTML><title>403 Forbidden</title>".as_bytes()).unwrap_err();
        assert!(page.contains("not a zip file"), "{page}");
        let half = add_pack(packs, "tiles", &mut &zip()[..60]).unwrap_err();
        assert!(half.contains("ends too early"), "{half}");
        assert!(add_pack(packs, "empty", &mut "".as_bytes()).is_err());
        assert!(packs.join("tiles/My Tiles/hero.txt").exists());
        assert_eq!(fs::read_dir(packs).unwrap().count(), 1);
    }

    #[test]
    fn only_packs_of_the_catalog_can_be_added() {
        let catalog: Catalog = serde_json::from_str(&load_catalog_json()).unwrap();
        assert_eq!(known_pack("tiny-town", &catalog.packs), Some(("Tiny Town".into(), false)));
        assert_eq!(known_pack("digital-audio", &catalog.packs), Some(("Digital Audio".into(), true)));
        for id in ["", ".", "..", "../secret", "nothing"] {
            assert_eq!(known_pack(id, &catalog.packs), None, "{id}");
        }
        let page = render_add("tiny-town", "Tiny Town", false);
        assert!(page.contains("https://kenney.nl/assets/tiny-town") && !page.contains("{{"));
    }

    #[test]
    fn cache_dir_is_valid() {
        let dir = cache_dir();
        assert!(dir.to_string_lossy().contains("arcane"));
        assert!(dir.to_string_lossy().contains("packs"));
    }
}
