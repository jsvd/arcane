# A Game as a Program

`arcane build` makes a program that plays your game, for people who have no Arcane. **It is new**, and makes no installer and no signature.

| Built on | You get |
| --- | --- |
| macOS | An app, such as `The Museum Cat.app`. Everything is in it |
| Windows | A folder with an `.exe`, which has your icon and opens no console, and the folder `game/` |
| Linux | A folder with a program and the folder `game/` |

```sh
arcane build                                    # in a project: src/visual.ts into dist/desktop
arcane build demos/museum-cat/src/visual.ts --out dist/cat --name "The Museum Cat" --version 1.1 --fullscreen
```

| Option | |
| --- | --- |
| `--out <folder>` | Where to put it. An old build there is replaced. A folder with other files is refused |
| `--name <text>` | The title of the window, and the name of the program. Default: the name in `package.json`. **The saves are found by it, so keep it once people play** |
| `--version <text>` | The version of your game, for its log and for macOS. Default: the one in `package.json`, or 1.0.0 |
| `--icon <file.png>` | A square picture, best with 1024 by 1024 pixels. On macOS leave some space around it, as [that of The Museum Cat](../demos/museum-cat/assets/icon.png) does |
| `--id <com.example.cat>` | How macOS tells your app from others. Default: one made from the name. Choose your own before you publish a game, and keep it |
| `--fullscreen` | Start on the whole screen. Players can [switch](../templates/default/docs/input.md#the-whole-screen) either way |
| `--include <path>` | A file or folder that the game loads after its first two seconds, relative to the entry. Repeat it for more |

Give people the app, or the whole folder, as an archive. The program needs the folder `game/` beside it, and nothing else of yours. `licenses.txt` [has to stay with it](#licenses).

**Pack an app on a Mac**, with Finder or `ditto -c -k --keepParent "My Game.app" my-game.zip`. Other programs may lose that it can be started.

## What players see at first

The program is not signed, so systems warn people who downloaded it:

- **macOS** refuses to open the app. They open System Settings, then Privacy & Security, and choose Open Anyway near the end of the page. This is needed once
- **Windows** says that it protected the PC. They choose More info, and then Run anyway

Only a signature ends this. It needs an account with Apple, and a certificate for Windows, both in your name and both for money. Arcane does not help with it yet.

## What it does

1. It checks the types and plays the first 120 frames without a window and without keys. This finds the modules, and the images, sounds and texts that the game asks for. A file that does not exist stops the build.
2. It puts them into a folder `game`, in the places that they have in the project. The modules lose their types and comments. Players can still read the code, as on a web page.
3. It copies itself beside that folder, under the name of the game. A copy that finds a game only plays it. It has no commands, reads no arguments, reloads nothing and opens no port.

**It cannot see what comes later**, as in a [browser build](browser.md#what-it-does). A picture that is first loaded in the third level is missing unless `--include` names it. The program then prints which file it could not read.

A file outside of the project, which is the folder with `package.json` in it, cannot come along.

## Good to know

- **It is for the system that you build on**, and for the same kind of processor. For Windows, build on Windows, or [let GitHub do it](#built-on-github).
- **Size.** Nearly all of it is the engine: The Museum Cat has 88 MB on Windows, 101 MB on macOS and 117 MB on Linux, and about 40 MB as an archive. A debug build of Arcane makes a program five times as large, and says so.
- **Saves** are in the folder that the system has for them, in one with the name of the game: `~/Library/Application Support` on macOS, `%APPDATA%` on Windows, and `~/.local/share` or `$XDG_DATA_HOME` on Linux. They stay when the program is moved or replaced. In `arcane dev` they are in `.arcane/saves` beside the entry, so the two do not mix.
- **Linux** needs a Vulkan or OpenGL driver, `libasound` and `libudev`. Desktop systems have them.

## Built on GitHub

The workflow [Built games](../.github/workflows/games.yml) makes The Museum Cat for all three systems, and is a pattern for your own game. Start it on the page [Actions](https://github.com/jsvd/arcane/actions/workflows/games.yml), and find the archives below its run. Each computer unpacks its own archive in another place and starts the game as a person would, with `open` on macOS and `start` on Windows. The app is for Macs with an Apple processor.

## When something breaks

A game that cannot start or go on says so in a message, and then ends. It goes on after a frame that failed, and gives up when all of them failed for two seconds. A game that hangs is not noticed.

Everything that the game and the engine print goes into `log.txt`, beside the saves: the version, the system, the graphics device, `console.log()`, each error once, and files that are missing. Every start begins a new one. Ask players for this file.

Lines of an error count in the JavaScript of the build, in `game/`, and not in your TypeScript.

## Licenses

The engine is made from more than 400 other packages, and nearly all of their licenses ask that their text comes with every copy. `licenses.txt` has them. It says nothing about your game: name the licenses of your own pictures, sounds and fonts yourself, for example in a file that you add beside it.

Two kinds ask for a little more than the text, and this is no legal advice. Some packages for sound are under MPL-2.0, and V8 has a few files of glibc under LGPL-2.1. Both ask that people can get the source of these parts. The list names where it is.

`node scripts/licenses.mjs` writes the list for the versions in `Cargo.lock`. What V8 consists of was [collected by hand](../scripts/licenses/v8.txt) and may lack a part.

## What is checked

`node scripts/check-desktop.mjs` builds a game with physics that plays itself, deletes the project, and starts the program from another folder. After 600 ticks its table has the same hash as in Node and in `arcane dev`. It then moves the program to a folder with a strange name, and looks whether the saves are still there. Last it breaks the game in two ways and reads the message and the log. On Windows only the log is read, because nobody is there to close the message. macOS also checks the app, its signature and its icon, and on Windows the check looks for the icon and for no console.

**Tried by hand on Linux**, with a window manager: the whole screen, by the game and by both keys. And a computer without graphics, which gets a message too.
