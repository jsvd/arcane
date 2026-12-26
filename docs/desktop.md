# A Game as a Program

`arcane build` makes a folder with a program that plays your game, for people who have no Arcane. **It is new.** It makes a folder and no app yet: no icon, no installer and no signature. [What comes next](https://github.com/jsvd/arcane/issues/270) is on the roadmap.

```sh
arcane build                                    # in a project: src/visual.ts into dist/desktop
arcane build demos/museum-cat/src/visual.ts --out dist/cat --name "The Museum Cat"
```

| Option | |
| --- | --- |
| `--out <folder>` | Where to put it. An old build there is replaced. A folder with other files is refused |
| `--name <text>` | The title of the window, and the name of the program. Default: the name in `package.json`. **The saves are found by it, so keep it once people play** |
| `--include <path>` | A file or folder that the game loads after its first two seconds, relative to the entry. Repeat it for more |

Give people the whole folder, for example as a zip file. They start the program in it. It needs the folder `game/` beside it, and nothing else of yours.

## What it does

1. It checks the types and plays the first 120 frames without a window and without keys. This finds the modules, and the images, sounds and texts that the game asks for. A file that does not exist stops the build.
2. It puts them into `game/`, in the places that they have in the project. The modules lose their types and comments. Players can still read the code, as on a web page.
3. It copies itself beside that folder, under the name of the game. A copy that finds a game beside it only plays it. It has no commands, reads no arguments, reloads nothing and opens no port.

**It cannot see what comes later**, as in a [browser build](browser.md#what-it-does). A picture that is first loaded in the third level is missing unless `--include` names it. The program then prints which file it could not read.

A file outside of the project, which is the folder with `runtime/` in it, cannot come along.

## Good to know

- **It is for the system that you build on.** For Windows, build on Windows.
- **Size.** Nearly all of it is the engine: about 120 MB for a release of Arcane on Linux, and 36 MB as a zip file. A debug build of Arcane makes a program five times as large, and says so.
- **Saves** are in the folder that the system has for them, in one with the name of the game: `~/Library/Application Support` on macOS, `%APPDATA%` on Windows, and `~/.local/share` or `$XDG_DATA_HOME` on Linux. They stay when the program is moved or replaced. In `arcane dev` they are in `.arcane/saves` beside the entry, so the two do not mix.
- **Warnings.** The program is not signed, so macOS and Windows may warn people who downloaded it.
- **Linux** needs a Vulkan or OpenGL driver, `libasound` and `libudev`. Desktop systems have them.
- **It prints to a terminal** what goes wrong, and shows nothing in a window. On Windows a console opens beside the game.

## What is checked

`node scripts/check-desktop.mjs` builds a game with physics that plays itself, deletes the project, and starts the program from another folder. After 600 ticks its table has the same hash as in Node and in `arcane dev`. It then moves the program to a folder with a strange name, and looks whether the saves are still there.
