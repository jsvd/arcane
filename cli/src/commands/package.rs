//! The shape that each system expects of a game: an app on macOS, a program with an icon and without a console on Windows,
//! and a folder on Linux.

use std::fs::OpenOptions;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use arcane_core::platform::window::scaled_icon;

use super::play::{self, FOLDER};

/// Comes with every copy of the engine.
pub const LICENSES: &str = "licenses.txt";
/// Where the game lies in an app, seen from its folder.
const RESOURCES: &str = "Contents/Resources";
const APP: &str = "app";

pub struct Program<'a> {
    /// What the player reads.
    pub name: &'a str,
    /// The same as the name of a file.
    pub file: &'a str,
    pub version: &'a str,
    /// How macOS tells apps apart, such as `com.example.cat`.
    pub id: &'a str,
    /// A square PNG.
    pub icon: Option<&'a [u8]>,
}

impl Program<'_> {
    /// What people start, seen from the folder of the build.
    pub fn starts(&self) -> String {
        if cfg!(target_os = "macos") { format!("{}.{APP}", self.file) } else { format!("{}{}", self.file, std::env::consts::EXE_SUFFIX) }
    }

    /// Where the files that come with the program belong: beside it, or in the app.
    pub fn resources(&self, out: &Path) -> PathBuf {
        if cfg!(target_os = "macos") { out.join(self.starts()).join(RESOURCES) } else { out.to_path_buf() }
    }

    /// Add the engine, after everything else is in its place. Returns its size.
    pub fn finish(&self, out: &Path) -> Result<u64> {
        std::fs::write(self.resources(out).join(LICENSES), include_str!("../../licenses.txt"))?;
        let engine = std::env::current_exe()?;
        let to = out.join(self.starts());
        if !cfg!(target_os = "macos") {
            let bytes = std::fs::copy(engine, &to).context("Cannot copy the engine")?;
            if cfg!(windows) {
                if let Some(icon) = self.icon {
                    windows::set_icon(&to, icon).context("Cannot give the program its icon")?;
                }
                hide_console(&mut OpenOptions::new().read(true).write(true).open(&to)?)?;
            }
            return Ok(bytes);
        }
        let programs = to.join("Contents/MacOS");
        std::fs::create_dir_all(&programs)?;
        std::fs::write(to.join("Contents/Info.plist"), self.info())?;
        if let Some(icon) = self.icon {
            std::fs::write(to.join(RESOURCES).join("icon.icns"), icns(icon)?)?;
        }
        let bytes = std::fs::copy(engine, programs.join(self.in_app())).context("Cannot copy the engine")?;
        seal(&to)?;
        Ok(bytes)
    }

    /// The program inside of an app, which players hardly ever see. macOS spells é in the name of a file in two ways, and
    /// codesign then takes the program for a file that only lies there. So such a game has the end of its identifier.
    fn in_app(&self) -> &str {
        if self.file.is_ascii() { self.file } else { self.id.rsplit('.').next().unwrap_or(self.id) }
    }

    /// Info.plist: what macOS wants to know about an app.
    fn info(&self) -> String {
        // It compares this one as numbers. What the player reads may have more in it
        let number: String = self.version.chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect();
        let number = number.trim_matches('.');
        let icon = if self.icon.is_some() { "icon" } else { "" };
        let texts = [
            ("CFBundleDisplayName", self.name),
            ("CFBundleExecutable", self.in_app()),
            ("CFBundleIconFile", icon),
            ("CFBundleIdentifier", self.id),
            ("CFBundleInfoDictionaryVersion", "6.0"),
            ("CFBundleName", self.name),
            ("CFBundlePackageType", "APPL"),
            ("CFBundleShortVersionString", self.version),
            ("CFBundleVersion", if number.is_empty() { "1" } else { number }),
            ("LSApplicationCategoryType", "public.app-category.games"),
            ("LSMinimumSystemVersion", "11.0"),
        ];
        let entries: String = texts.iter().filter(|(_, text)| !text.is_empty())
            .map(|(key, text)| format!("  <key>{key}</key>\n  <string>{}</string>\n", escaped(text))).collect();
        format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
            <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
            <plist version=\"1.0\">\n<dict>\n{entries}  <key>NSHighResolutionCapable</key>\n  <true/>\n</dict>\n</plist>\n"
        )
    }
}

fn escaped(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// The identifier of a game whose author has none: its name in the letters that are allowed.
pub fn id_of(name: &str) -> String {
    let words: Vec<String> = name.to_lowercase().split(|c: char| !c.is_ascii_alphanumeric()).filter(|word| !word.is_empty()).map(str::to_string).collect();
    // A name without any of them still needs one of its own
    let word = if words.is_empty() { name.bytes().map(|byte| format!("{byte:02x}")).collect() } else { words.join("-") };
    format!("game.arcane.{word}")
}

pub fn check_id(id: &str) -> Result<()> {
    let parts: Vec<&str> = id.split('.').collect();
    let good = |part: &&str| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if parts.len() < 2 || !parts.iter().all(good) {
        bail!("--id {id:?} is not like com.example.cat: letters, digits and -, in parts with a dot between them");
    }
    Ok(())
}

/// Whether a folder has nothing but an old build in it: a game with its program and the licenses, or an app.
pub fn is_build(out: &Path) -> bool {
    let Ok(files) = std::fs::read_dir(out) else { return false };
    // Finder leaves one in each folder that somebody opened
    let files: Vec<PathBuf> = files.flatten().map(|file| file.path()).filter(|path| !path.ends_with(".DS_Store")).collect();
    let is_app = |path: &PathBuf| path.extension().is_some_and(|extension| extension == APP) && play::is_game(&path.join(RESOURCES).join(FOLDER));
    let rest: Vec<&PathBuf> = files.iter().filter(|path| !path.ends_with(FOLDER) && !path.ends_with(LICENSES)).collect();
    match rest[..] {
        [app] if is_app(app) => files.len() == 1,
        [] => play::is_game(&out.join(FOLDER)),
        [program] => play::is_game(&out.join(FOLDER)) && program.is_file(),
        _ => false,
    }
}

/// The folder of the game that belongs to a program.
pub fn game_of(program: &Path) -> Option<PathBuf> {
    let folder = program.parent()?;
    [folder.join(FOLDER), folder.parent()?.parent()?.join(RESOURCES).join(FOLDER)].into_iter().find(|folder| play::is_game(folder))
}

/// An icon for macOS: the same picture in all sizes that Finder and the Dock ask for.
fn icns(png: &[u8]) -> Result<Vec<u8>> {
    // The names stand for a size, some of them on screens with two pixels for a point
    let sizes = [(b"ic11", 32), (b"ic12", 64), (b"ic07", 128), (b"ic13", 256), (b"ic08", 256), (b"ic14", 512), (b"ic09", 512), (b"ic10", 1024)];
    let mut pictures = Vec::new();
    for (name, size) in sizes {
        let picture = scaled_icon(png, size)?;
        pictures.extend_from_slice(name);
        pictures.extend_from_slice(&u32::try_from(picture.len() + 8)?.to_be_bytes());
        pictures.extend_from_slice(&picture);
    }
    let mut file = b"icns".to_vec();
    file.extend_from_slice(&u32::try_from(pictures.len() + 8)?.to_be_bytes());
    file.extend_from_slice(&pictures);
    Ok(file)
}

/// Sign the app for nobody. Without it the signature of the engine, which knows nothing of the files around it, makes macOS
/// call a downloaded app damaged, and people cannot even choose to open it.
fn seal(app: &Path) -> Result<()> {
    let done = std::process::Command::new("codesign").args(["--force", "--sign", "-"]).arg(app).output().context("Cannot start codesign")?;
    if !done.status.success() {
        bail!("codesign: {}", String::from_utf8_lossy(&done.stderr).trim());
    }
    Ok(())
}

/// Tell Windows that a program has windows of its own, so that it opens no console for it.
fn hide_console(program: &mut (impl Read + Write + Seek)) -> Result<()> {
    const WITH_CONSOLE: u16 = 3;
    const WITH_WINDOWS: u16 = 2;
    let mut read = |at: u64, bytes: &mut [u8]| -> std::io::Result<()> {
        program.seek(SeekFrom::Start(at))?;
        program.read_exact(bytes)
    };
    let (mut start, mut signature, mut kind) = ([0; 4], [0; 4], [0; 2]);
    read(0x3c, &mut start)?;
    let header = u64::from(u32::from_le_bytes(start));
    read(header, &mut signature)?;
    // After the signature and the header of 20 bytes. It is at the same place for 32 and 64 bits
    let place = header + 4 + 20 + 68;
    read(place, &mut kind)?;
    if &signature != b"PE\0\0" || u16::from_le_bytes(kind) != WITH_CONSOLE {
        bail!("The engine does not look like a program for Windows with a console");
    }
    program.seek(SeekFrom::Start(place))?;
    program.write_all(&WITH_WINDOWS.to_le_bytes())?;
    Ok(())
}

/// The sizes of an icon in a program for Windows.
#[cfg(any(windows, test))]
const ICON_SIZES: [u32; 5] = [16, 32, 48, 64, 256];

/// The list of the icons in a program. Icon number 1 is the first.
#[cfg(any(windows, test))]
fn icon_group(pictures: &[Vec<u8>]) -> Result<Vec<u8>> {
    let mut group = Vec::new();
    for number in [0, 1, u16::try_from(pictures.len())?] {
        group.extend_from_slice(&number.to_le_bytes());
    }
    for (i, picture) in pictures.iter().enumerate() {
        // One byte for each side, where 0 means 256. Then no palette, 1 plane and 32 bits for a pixel
        let side = u8::try_from(ICON_SIZES[i]).unwrap_or(0);
        group.extend_from_slice(&[side, side, 0, 0, 1, 0, 32, 0]);
        group.extend_from_slice(&u32::try_from(picture.len())?.to_le_bytes());
        group.extend_from_slice(&u16::try_from(i + 1)?.to_le_bytes());
    }
    Ok(group)
}

#[cfg(windows)]
mod windows {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    use anyhow::{Context, Result};
    use arcane_core::platform::window::scaled_icon;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn BeginUpdateResourceW(file: *const u16, delete_others: i32) -> *mut c_void;
        fn UpdateResourceW(update: *mut c_void, kind: *const u16, name: *const u16, language: u16, data: *const c_void, size: u32) -> i32;
        fn EndUpdateResourceW(update: *mut c_void, discard: i32) -> i32;
    }

    const ICON: usize = 3;
    const ICON_GROUP: usize = 14;

    /// Put an icon into a program, where Explorer looks for it.
    pub fn set_icon(program: &Path, png: &[u8]) -> Result<()> {
        let pictures = super::ICON_SIZES.iter().map(|size| scaled_icon(png, *size)).collect::<Result<Vec<_>>>()?;
        let group = super::icon_group(&pictures)?;
        let entries = pictures.iter().enumerate().map(|(i, picture)| (ICON, i + 1, picture)).chain([(ICON_GROUP, 1, &group)]);
        let path: Vec<u16> = program.as_os_str().encode_wide().chain([0]).collect();
        let failed = |what: &str| format!("{what}: {}", std::io::Error::last_os_error());

        // SAFETY: the path ends with a zero. Windows takes numbers below 65536 in the place of names, and copies the data
        unsafe {
            let update = BeginUpdateResourceW(path.as_ptr(), 0);
            if update.is_null() {
                anyhow::bail!(failed("Cannot open the program"));
            }
            for (kind, name, data) in entries {
                let size = u32::try_from(data.len()).context("The icon is too large")?;
                if UpdateResourceW(update, kind as *const u16, name as *const u16, 0, data.as_ptr().cast(), size) == 0 {
                    let error = failed("Cannot add a picture");
                    EndUpdateResourceW(update, 1);
                    anyhow::bail!(error);
                }
            }
            if EndUpdateResourceW(update, 0) == 0 {
                anyhow::bail!(failed("Cannot write the program"));
            }
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod windows {
    /// Only Windows can write into its programs, and a build is always for the system that it runs on.
    pub fn set_icon(_program: &std::path::Path, _png: &[u8]) -> anyhow::Result<()> {
        unreachable!("this is no Windows")
    }
}

#[cfg(test)]
mod tests {
    use std::io::Cursor;

    use super::*;

    const DISK: &[u8] = include_bytes!("../../tests/icon.png");

    fn program<'a>(name: &'a str, version: &'a str) -> Program<'a> {
        Program { name, file: "Cat", version, id: "com.example.cat", icon: None }
    }

    #[test]
    fn macos_reads_the_name_as_it_is_and_the_version_as_numbers() {
        let info = program("Cats & <Dogs>", "1.2-beta").info();
        for entry in [
            "<key>CFBundleName</key>\n  <string>Cats &amp; &lt;Dogs&gt;</string>",
            "<key>CFBundleShortVersionString</key>\n  <string>1.2-beta</string>",
            "<key>CFBundleVersion</key>\n  <string>1.2</string>",
        ] {
            assert!(info.contains(entry), "{info}");
        }
        assert!(!info.contains("CFBundleIconFile"));
        assert!(info.contains("<key>CFBundleExecutable</key>\n  <string>Cat</string>"));
        let other = Program { file: "Maré", id: "com.example.mare", ..program("Maré", "1") };
        assert!(other.info().contains("<key>CFBundleExecutable</key>\n  <string>mare</string>"));
        assert!(program("Cat", "beta").info().contains("<key>CFBundleVersion</key>\n  <string>1</string>"));
    }

    #[test]
    fn each_game_has_an_identifier() {
        assert_eq!(id_of("The Museum Cat!"), "game.arcane.the-museum-cat");
        assert_eq!(id_of("Maré"), "game.arcane.mar");
        assert_eq!(id_of("猫"), "game.arcane.e78cab");
        for id in ["com.example.cat", "a.b-2", &id_of("猫")] {
            check_id(id).unwrap();
        }
        for id in ["cat", "com..cat", "com.example.my cat", "", "com.maré.cat"] {
            assert!(check_id(id).is_err(), "{id}");
        }
    }

    #[test]
    fn an_icon_for_macos_has_all_sizes_one_after_the_other() {
        let file = icns(DISK).unwrap();
        assert_eq!((&file[..4], u32::from_be_bytes(file[4..8].try_into().unwrap()) as usize), (&b"icns"[..], file.len()));
        let (mut at, mut names) = (8, Vec::new());
        while at < file.len() {
            names.push(std::str::from_utf8(&file[at..at + 4]).unwrap());
            assert_eq!(&file[at + 8..at + 12], b"\x89PNG");
            at += u32::from_be_bytes(file[at + 4..at + 8].try_into().unwrap()) as usize;
        }
        assert_eq!(names, ["ic11", "ic12", "ic07", "ic13", "ic08", "ic14", "ic09", "ic10"]);
    }

    #[test]
    fn an_icon_for_windows_lists_its_sizes() {
        let group = icon_group(&[vec![0; 10], vec![0; 20], vec![0; 30], vec![0; 40], vec![0; 300]]).unwrap();
        assert_eq!(group.len(), 6 + 5 * 14);
        assert_eq!(group[..6], [0, 0, 1, 0, 5, 0]);
        assert_eq!(group[6..20], [16, 16, 0, 0, 1, 0, 32, 0, 10, 0, 0, 0, 1, 0]);
        // 256 pixels are written as 0, and 300 bytes as 44 + 256
        assert_eq!(group[62..], [0, 0, 0, 0, 1, 0, 32, 0, 44, 1, 0, 0, 5, 0]);
    }

    #[test]
    fn a_program_loses_its_console_and_nothing_else() {
        let mut bytes = vec![7u8; 400];
        bytes[0x3c..0x40].copy_from_slice(&128u32.to_le_bytes());
        bytes[128..132].copy_from_slice(b"PE\0\0");
        bytes[220..222].copy_from_slice(&3u16.to_le_bytes());
        let mut file = Cursor::new(bytes.clone());
        hide_console(&mut file).unwrap();
        bytes[220] = 2;
        assert_eq!(file.into_inner(), bytes);
        // It has none any more, and this is no program
        assert!(hide_console(&mut Cursor::new(bytes)).is_err());
        assert!(hide_console(&mut Cursor::new(vec![0; 400])).is_err());
    }

    #[test]
    fn a_program_finds_its_game_beside_it_and_in_an_app() {
        let folder = tempfile::tempdir().unwrap();
        let label = || play::Label { name: "a".into(), entry: "a.ts".into(), version: "1".into(), fullscreen: false };
        for (game, program) in [("one/game", "one/Cat"), ("Cat.app/Contents/Resources/game", "Cat.app/Contents/MacOS/Cat")] {
            let (game, program) = (folder.path().join(game), folder.path().join(program));
            assert_eq!(game_of(&program), None);
            std::fs::create_dir_all(&game).unwrap();
            label().write(&game).unwrap();
            assert_eq!(game_of(&program), Some(game));
        }
    }
}
