//! What a player sees when a game cannot go on, and where it writes down why. A player has no terminal.

use std::fs::File;
use std::path::Path;

/// From now on everything that the game and the engine print goes into this file, instead of a terminal.
pub fn print_into(path: &Path) -> std::io::Result<()> {
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder)?;
    }
    redirect(File::create(path)?)
}

#[cfg(unix)]
fn redirect(file: File) -> std::io::Result<()> {
    use std::os::fd::AsRawFd;
    for stream in [libc::STDOUT_FILENO, libc::STDERR_FILENO] {
        // SAFETY: both are open files of this process, and dup2 closes the old one itself
        if unsafe { libc::dup2(file.as_raw_fd(), stream) } == -1 {
            return Err(std::io::Error::last_os_error());
        }
    }
    Ok(())
}

#[cfg(windows)]
fn redirect(file: File) -> std::io::Result<()> {
    use std::os::windows::io::IntoRawHandle;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetStdHandle(which: u32, handle: *mut std::ffi::c_void) -> i32;
    }
    const OUTPUT_AND_ERROR: [u32; 2] = [-11i32 as u32, -12i32 as u32];
    // It stays open until the program ends
    let handle = file.into_raw_handle();
    for stream in OUTPUT_AND_ERROR {
        // SAFETY: the handle is open and is never closed. Rust asks for the handle again whenever it prints
        if unsafe { SetStdHandle(stream, handle.cast()) } == 0 {
            return Err(std::io::Error::last_os_error());
        }
    }
    Ok(())
}

/// Show a message, wait until the player has closed it, and end the program.
pub fn stop(title: &str, message: &str) -> ! {
    eprintln!("[stopped] {message}");
    show(title, message);
    std::process::exit(1)
}

#[cfg(target_os = "macos")]
fn show(title: &str, message: &str) {
    // As arguments, so that no text can be a part of the script
    let script = ["-e", "on run argv", "-e", "display alert (item 1 of argv) message (item 2 of argv) as critical", "-e", "end run"];
    let _ = std::process::Command::new("osascript").args(script).args([title, message]).status();
}

#[cfg(windows)]
fn show(title: &str, message: &str) {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn MessageBoxW(window: *mut std::ffi::c_void, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }
    const ERROR_IN_FRONT: u32 = 0x10 | 0x1_0000;
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (title, message) = (wide(title), wide(message));
    // SAFETY: both texts end with a zero and live until the call returns
    unsafe { MessageBoxW(std::ptr::null_mut(), message.as_ptr(), title.as_ptr(), ERROR_IN_FRONT) };
}

/// Linux has no message of its own. One of these is there on nearly every desktop.
#[cfg(not(any(windows, target_os = "macos")))]
fn show(title: &str, message: &str) {
    let ways: [(&str, Vec<&str>); 3] = [
        ("zenity", vec!["--error", "--no-markup", "--title", title, "--text", message]),
        ("kdialog", vec!["--title", title, "--error", message]),
        ("xmessage", vec!["-center", "-title", title, message]),
    ];
    for (program, args) in ways {
        // A program that is not there cannot be started. One that has no screen says so in the log
        if std::process::Command::new(program).args(args).status().is_ok() {
            return;
        }
    }
}
