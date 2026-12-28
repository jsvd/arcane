mod commands;

use clap::{Parser, Subcommand};
use serde_json::json;

#[derive(Parser)]
#[command(name = "arcane", version, about = "Arcane 2D game engine CLI")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Discover and run *.test.ts files in embedded V8
    Test {
        /// A folder or one *.test.ts file (defaults to current directory)
        path: Option<String>,
        /// Only the tests with this text in their name or that of their `describe`
        #[arg(short = 't', long)]
        name: Option<String>,
    },
    /// Open a window and run a game with hot-reload
    Dev {
        /// Path to the TypeScript entry file (defaults to src/visual.ts)
        entry: Option<String>,
        /// Enable HTTP inspector on the given port (e.g. --inspector 4321)
        #[arg(long)]
        inspector: Option<u16>,
        /// MCP server port (default: auto-assign a free port, use --no-mcp to disable)
        #[arg(long, default_value = "0")]
        mcp_port: u16,
        /// Disable the MCP server
        #[arg(long)]
        no_mcp: bool,
        /// With what the game starts, such as level=3. For what it asks with `startOptions()`. Can be repeated
        #[arg(long, value_name = "NAME=VALUE", value_parser = commands::start::parse)]
        set: Vec<(String, String)>,
    },
    /// Stdio bridge for MCP (JSON-RPC over stdin/stdout)
    Mcp {
        /// Path to the TypeScript entry file (defaults to src/visual.ts)
        entry: Option<String>,
        /// MCP HTTP server port to connect to (default: auto-discover via .arcane/mcp-port)
        #[arg(long)]
        port: Option<u16>,
    },
    /// Print a text description of game state (headless)
    Describe {
        /// Path to the TypeScript entry file
        entry: String,
        /// Verbosity: minimal, normal, or detailed
        #[arg(long)]
        verbosity: Option<String>,
        /// With what the game starts, such as level=3. For what it asks with `startOptions()`. Can be repeated
        #[arg(long, value_name = "NAME=VALUE", value_parser = commands::start::parse)]
        set: Vec<(String, String)>,
    },
    /// Inspect game state at a specific path (headless)
    Inspect {
        /// Path to the TypeScript entry file
        entry: String,
        /// Dot-separated state path (e.g. "player.hp")
        path: String,
        /// With what the game starts, such as level=3. For what it asks with `startOptions()`. Can be repeated
        #[arg(long, value_name = "NAME=VALUE", value_parser = commands::start::parse)]
        set: Vec<(String, String)>,
    },
    /// Send requests to a game without a window, with the tools of the MCP server
    ///
    /// Example: arcane call game.ts execute_action '{"name":"hit"}' execute_action '{"name":"rest"}' get_state
    ///
    /// Each action prints its events and what it changed. The whole state is only needed once, at the end.
    ///
    /// A picture after a second with a key held, on a computer without a display too:
    /// arcane call game.ts play_frames '{"steps":[{"keys":["ArrowRight"],"frames":60}],"capture":"walk.png"}'
    #[command(after_long_help = commands::call::tools_help())]
    Call {
        /// Path to the TypeScript entry file
        entry: String,
        /// Tool names, each followed by its arguments as a JSON object if it needs any
        #[arg(required = true)]
        requests: Vec<String>,
        /// With what the game starts, such as level=3. For what it asks with `startOptions()`. Can be repeated
        #[arg(long, value_name = "NAME=VALUE", value_parser = commands::start::parse)]
        set: Vec<(String, String)>,
        /// Size of the screen in units of the game, such as 390x844 for a phone, or 390x844@2 with two pixels in
        /// each unit. Needs a graphics device, as pictures do. Default: 800x600
        #[arg(long, value_name = "WIDTHxHEIGHT", value_parser = commands::call::parse_size)]
        size: Option<arcane_core::scripting::frame_ops::Viewport>,
    },
    /// Outline a game: actions, systems, events, invariants and who uses each field, with source lines
    ///
    /// Only what the game registers and what its recorded runs show. The rest is listed as unknown.
    Understand {
        #[command(flatten)]
        options: commands::ask::AskOptions,
    },
    /// Say which rules changed a field in a tick, and why
    ///
    /// Example: arcane explain player.hp --writers
    Explain {
        /// Path of one field (e.g. "player.hp" or "enemies.goblin.hp")
        field: String,
        /// List the rules that were seen to write the field, instead of one change
        #[arg(long)]
        writers: bool,
        /// Name of a recorded run of the game. Without a window there is no live game to explain
        #[arg(long)]
        run: Option<String>,
        /// Default: the latest tick that changed the field
        #[arg(long)]
        tick: Option<u64>,
        #[command(flatten)]
        options: commands::ask::AskOptions,
    },
    /// Say what a change of a field, rule or event can reach, and which tests to run first
    ///
    /// Example: arcane impact event:damage
    Impact {
        /// A field, or a rule or event (e.g. "player.armor", "system:enemies", "event:damage")
        target: String,
        #[command(flatten)]
        options: commands::ask::AskOptions,
    },
    /// Make an app or a program that plays the game, for people without Arcane
    Build {
        /// Path to the TypeScript entry file (defaults to src/visual.ts)
        entry: Option<String>,
        /// Where to put it. An old build there is replaced
        #[arg(long, default_value = "dist/desktop")]
        out: std::path::PathBuf,
        /// What players read. Also where their saves are, so keep it. Default: the name in package.json
        #[arg(long)]
        name: Option<String>,
        /// The version of the game, for its log. Default: the version in package.json
        #[arg(long)]
        version: Option<String>,
        /// How macOS tells apps apart, such as com.example.cat. Default: one made from the name
        #[arg(long)]
        id: Option<String>,
        /// A square PNG, best with 1024 by 1024 pixels
        #[arg(long)]
        icon: Option<std::path::PathBuf>,
        /// Start on the whole screen. Players can switch with F11 or Alt+Enter either way
        #[arg(long)]
        fullscreen: bool,
        /// A file or folder that the game loads after its first two seconds, relative to the entry. Can be repeated
        #[arg(long)]
        include: Vec<String>,
    },
    /// Make a page that plays the game in a browser. Needs Node 24
    Web {
        /// Path to the TypeScript entry file (defaults to src/visual.ts)
        entry: Option<String>,
        /// Where to put it. An old build there is replaced
        #[arg(long, default_value = "dist/web")]
        out: String,
        /// The title of the page
        #[arg(long)]
        title: Option<String>,
        /// A PNG for the home screen of a phone
        #[arg(long)]
        icon: Option<String>,
        /// A file or folder that the game loads after its first two seconds, relative to the entry. Can be repeated
        #[arg(long)]
        include: Vec<String>,
        /// Build although browsers cannot show this feature. The build names it. Can be repeated
        #[arg(long)]
        allow: Vec<String>,
        /// Keep what agents and tests use
        #[arg(long)]
        debug: bool,
        /// Join all modules into main.js, and give every build the same file names, for hosts that take few files
        #[arg(long)]
        one_script: bool,
    },
    /// Pack the drawings of a large figure, one PNG for each frame, into a frame sheet. Needs Node 24
    Frames {
        /// The folder with drawings such as walk-00.png, and maybe frames.json
        folder: String,
        /// Folder and name of the sheet, such as src/assets/hero/hero
        #[arg(long)]
        out: String,
        /// Make the frames smaller, such as 0.5
        #[arg(long)]
        scale: Option<String>,
        /// Write nothing, and fail if the sheet is out of date
        #[arg(long)]
        check: bool,
    },
    /// Cut a painting into layers that bones bend, for a figure that moves in every frame. Needs Node 24
    Cut {
        /// The JSON file with bones and outlines, next to the painting
        settings: String,
        /// Folder and name of the result, such as src/assets/fox
        #[arg(long)]
        out: Option<String>,
        /// Draw the bones and outlines over the painting into this PNG, to see whether they fit
        #[arg(long)]
        look: Option<String>,
        /// Write nothing, and fail if the result is out of date
        #[arg(long)]
        check: bool,
    },
    /// Build sprite sheets from *.assets.json files, and check that sheets and sounds are up to date. Needs Node 24
    Assets {
        /// Folders or files (defaults to the current directory)
        paths: Vec<String>,
        /// Write nothing, and fail if something is out of date
        #[arg(long)]
        check: bool,
        /// Also draw all sprites into this PNG, to look at them
        #[arg(long)]
        page: Option<String>,
        /// Make this source of one manifest again, with a program outside of the engine
        #[arg(long, requires = "adapter")]
        generate: Option<String>,
        /// The script that runs that program
        #[arg(long)]
        adapter: Option<String>,
    },
    /// Make one page with every picture, animation and sound of a game, and say what is wrong with them. Needs Node 24
    Gallery {
        /// The folder of the game (defaults to the current directory)
        folder: Option<String>,
        /// The entry that is played to see what it loads (defaults to src/visual.ts)
        #[arg(long)]
        play: Option<String>,
        /// Where to put the page. Default: .arcane/assets.html
        #[arg(long)]
        out: Option<String>,
        /// Put pictures and sounds into the page, to send it to a phone
        #[arg(long)]
        one_file: bool,
        /// Write no page, and fail if something is missing or does not fit style.json
        #[arg(long)]
        check: bool,
    },
    /// Run a script in Node that can import "@arcane/runtime/…" and the game. Needs Node 24
    ///
    /// Example: arcane run tools/measure.ts
    ///
    /// Scripts of the engine too: arcane run @arcane/runtime/browser/play.mjs dist/web '["title"]'
    Run {
        /// The script, or an option of Node such as --test
        #[arg(allow_hyphen_values = true)]
        script: String,
        /// What the script gets
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        args: Vec<String>,
    },
    /// Move the game in this folder to the version of this program
    ///
    /// Replaces and removes only files that are as Arcane made them, and lists the others.
    Upgrade,
    /// On trial: a page to play a turn-based game, point at things and try what an agent changes. Needs Node 24
    Studio {
        /// Default: 4330, or the next one that is free
        #[arg(long)]
        port: Option<u16>,
    },
    /// Create a new Arcane project from template
    New {
        /// Project name
        name: String,
        /// Start from a small turn-based game with actions, rules and tests
        #[arg(long)]
        structured: bool,
    },
    /// Initialize an Arcane project in the current directory
    Init {
        /// Start from a small turn-based game with actions, rules and tests
        #[arg(long)]
        structured: bool,
    },
    /// Check types, and that the images and sounds of the game exist (fast, no tests). Use after every edit.
    Check {
        /// Optional directory or entry file
        path: Option<String>,
    },
    /// Print a guide, or list all guides. They are those of this version
    ///
    /// A link in a guide works too: arcane docs saves.md#test-it
    Docs {
        /// Name of the guide, with #section for a part of it. Any other word finds the sections that have it
        page: Option<String>,
    },
    /// Print functions and types with their comments, outline a module, or list the modules
    ///
    /// Example: arcane api drawSprite SpriteOptions
    Api {
        /// Names of functions, types or modules. A module before a name looks only there
        names: Vec<String>,
    },
    /// Browse and select CC0 game assets (sprites & sounds)
    Catalog {
        /// Open a specific pack directly (e.g. "tiny-dungeon" or "digital-audio")
        pack_id: Option<String>,
        /// Browse sound packs instead of sprites
        #[arg(long)]
        sounds: bool,
        /// Browser application to use (e.g. "safari", "firefox")
        #[arg(long)]
        browser: Option<String>,
    },
    /// Capture a screenshot from the running game window. For one after certain keys, see `arcane call --help`
    Screenshot {
        /// Output file path (e.g. "screenshot.png")
        output: String,
    },
}

/// `arcane call … | head` closes the pipe while there is more to print. That ends the command, like other
/// tools, and is no reason to panic.
fn exit_on_closed_pipe() {
    let report = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let message = info.payload().downcast_ref::<String>().map_or("", String::as_str);
        let closed = if cfg!(windows) { "(os error 232)" } else { "(os error 32)" };
        if message.starts_with("failed printing to std") && message.contains(closed) {
            std::process::exit(141); // What a shell reports for SIGPIPE
        }
        report(info);
    }));
}

fn main() -> anyhow::Result<()> {
    // A copy of this program that lies beside a game is that game
    if let Some(game) = commands::play::game_beside_program() {
        commands::play::run(&game);
    }
    exit_on_closed_pipe();
    let cli = Cli::parse();

    match cli.command {
        Commands::Test { path, name } => commands::test::run(path, name),
        Commands::Dev { entry, inspector, mcp_port, no_mcp, set } => {
            let entry = entry.unwrap_or_else(|| "src/visual.ts".to_string());
            let mcp = if no_mcp { None } else { Some(mcp_port) };
            commands::dev::run(entry, set, inspector, mcp)
        },
        Commands::Mcp { entry, port } => {
            let entry = entry.unwrap_or_else(|| "src/visual.ts".to_string());
            commands::mcp_bridge::run(entry, port)
        },
        Commands::Describe { entry, verbosity, set } => commands::describe::run(entry, &set, verbosity),
        Commands::Inspect { entry, path, set } => commands::inspect::run(entry, &set, path),
        Commands::Call { entry, requests, set, size } => commands::call::run(entry, &set, size, requests),
        Commands::Understand { options } => commands::ask::run("understand", json!({}), options),
        Commands::Explain { field, writers, run, tick, options } => {
            let writers = writers.then_some(true);
            commands::ask::run("explain", json!({ "field": field, "writers": writers, "run": run, "tick": tick }), options)
        },
        Commands::Impact { target, options } => commands::ask::run("impact", json!({ "target": target }), options),
        Commands::Build { entry, out, name, version, id, icon, fullscreen, include } => {
            let entry = entry.unwrap_or_else(|| "src/visual.ts".to_string());
            commands::build::run(commands::build::Options { entry, out, name, version, id, icon, fullscreen, include })
        },
        Commands::Web { entry, out, title, icon, include, allow, debug, one_script } => {
            let entry = entry.unwrap_or_else(|| "src/visual.ts".to_string());
            commands::node::web(commands::node::Web { entry, out, title, icon, include, allow, debug, one_script })
        },
        Commands::Frames { folder, out, scale, check } => commands::node::frames(folder, out, scale, check),
        Commands::Cut { settings, out, look, check } => commands::node::cut(settings, out, look, check),
        Commands::Assets { paths, check, page, generate, adapter } => commands::node::assets(paths, check, page, generate, adapter),
        Commands::Gallery { folder, play, out, one_file, check } => commands::node::gallery(folder, play, out, one_file, check),
        Commands::Run { script, args } => commands::node::run(script, args),
        Commands::Upgrade => commands::upgrade::run(),
        Commands::Studio { port } => commands::studio::run(port),
        Commands::New { name, structured } => commands::new::run(&name, structured),
        Commands::Init { structured } => commands::init::run(structured),
        Commands::Check { path } => commands::check::run(path),
        Commands::Docs { page } => commands::docs::run(page),
        Commands::Api { names } => commands::api::run(names),
        Commands::Catalog { pack_id, sounds, browser } => commands::catalog::run(pack_id, sounds, browser),
        Commands::Screenshot { output } => commands::screenshot::run(output),
    }
}
