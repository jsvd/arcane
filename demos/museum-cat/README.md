# The Museum Cat

You are a cat in a museum at night. Push the vases from their stands, and be asleep on your cushion before the guard has seen you for long enough. Five rooms of one to three minutes, each with one new idea.

This is the complete game among the demos: title, options, best times, saves, sounds, a waltz, and controls for keys, gamepad and phone. It was made in a project of its own with `arcane new`, in [#180](https://github.com/jsvd/arcane/issues/180), and came here so that every change of the engine is tested against a finished game. All of it is made by code, also the pictures, the sounds and the music.

## Play

```sh
cargo run -- dev demos/museum-cat/src/visual.ts                                                  # a window
node runtime/browser/build.mjs demos/museum-cat/src/visual.ts --out dist/museum-cat --title "The Museum Cat"   # a page
```

| | Keys | Gamepad | Phone |
| --- | --- | --- | --- |
| Walk | Arrows or WASD | Left stick | Left thumb |
| Sneak, slow and silent | Hold Shift | Push the stick gently, or hold B | Push gently |
| Jump to where the paw is shown | Space | A | Jump |
| Pat a vase until it falls, or a lamp | E | X | Paw |
| Meow, so that he comes to look | M | Y | Meow |
| Pause | Escape or P | Start | The corner |

- The light is exactly what a guard sees, on the floor and on top of things. He needs a moment to be sure: watch the ring over his head.
- He sees less far up. On a high shelf he finds nobody. In a dark room he sees two tiles far, and comes to switch the lamp on again.
- A ring on the floor is a noise. Who stands in it goes to look. Of two guards the nearer one goes.
- Before a jump you see where it ends. An eye there means that a guard would see you, orange that he would hear you.
- Nobody suspects a sleeping cat. The dog wants only to play, but it is loud.

A window saves into `src/.arcane/saves/`, which Git leaves out. Remove that folder to begin as a new player.

## Check

```sh
node --test demos/museum-cat/src/*.test.ts demos/museum-cat/src/levels/*.test.ts   # part of every test run, also in embedded V8
node --test demos/museum-cat/src/*.long.ts          # not part of it: the whole night with keys, and more games of scripted players
node demos/museum-cat/tools/night.ts                # the whole night in Chromium with two thumbs, tick by tick as the rules say
node demos/museum-cat/tools/look.ts .arcane/look robTheShelves shelves 60,285,560   # pictures along a way of pilot.ts, without a window
node demos/museum-cat/tools/measure.ts shelves 40   # how hard is a room? Scripted players find out. Without arguments all rooms
node demos/museum-cat/tools/cost.ts                 # what a frame of each room costs
node demos/museum-cat/tools/listen.ts robTheShelves shelves   # what one would hear on that way, as a file, and how loud it is
```

**What a change of the engine has to keep:**

- **The rules play the same.** [levels.test.ts](src/levels.test.ts) has the ticks and a number made of every state for six ways through the rooms, from the engine with which the game was finished. They hold in Node and in embedded V8. If one differs, a player's room goes another way than before.
- **Old saves load:** [old-saves.ts](src/old-saves.ts) has one of every version, written by the game of its time.
- **A frame stays cheap:** at most 8 masks, because each is a pass of its own for a graphics card.
- **The look.** No test sees it. Compare pictures of `look.ts` from before and after.

## Files

| File in `src/` | Holds |
| --- | --- |
| `config.ts` | All numbers of the rules, and how space is drawn |
| `levels/` | Rooms as plain data. [Its README](src/levels/README.md) is the guide for a new one |
| `level.ts`, `state.ts`, `game.ts` | A room made ready to play, what changes in it, and which rule runs when. `game.ts` also says what must always hold |
| `cat.ts`, `jump.ts`, `guard.ts`, `dog.ts`, `sight.ts`, `walking.ts`, `footing.ts` | The rules |
| `visual.ts` | The frame loop. `commit` is the only place where the world changes |
| `menu.ts`, `layout.ts`, `screens.ts`, `hud.ts` | What each page offers, where it is on glass of any size, and how it is drawn |
| `controls.ts`, `touch.ts`, `device.ts` | Keys, gamepad and fingers as actions, and what the player holds |
| `progress.ts`, `saves.ts`, `old-saves.ts` | Best times and options, the room that is played, and how both are written |
| `render.ts` and what it imports | The room: lamps that light the painted floor (`relight.ts`), shadows, dust, figures, signs |
| `sounds.ts`, `music.ts`, `tune.ts` | What is heard for which event, and the waltz, note by note |
| `pilot.ts`, `keys.ts`, `thumbs.ts` | Ways through the rooms, played with keys or fingers |
| `players.ts`, `routes.ts`, `measure.ts` | Scripted players that do not know the way |
| `frames.ts`, `letters.ts` | Made by the tools. Do not edit |

## Pictures and sounds

`assets/` is about 13 MB, and Git keeps every version for ever. So make only what changed, and commit it once, when it is right. All of it was made again on 25 December 2026: every pixel and every sound was the same, but PNG files can come out some percent larger. Do not commit such a file if nothing in it changed.

```sh
node demos/museum-cat/tools/bake.ts room-shelves   # one room, after a change of its level. Also: room, cat, dog, guard, things
node demos/museum-cat/tools/page.ts .arcane/cat.png   # everything that is painted on one page, to look at
node demos/museum-cat/tools/font.ts                # letters and discs
node demos/museum-cat/tools/icon.ts                # the icon of the game as an app
node demos/museum-cat/tools/sounds.ts              # sounds, from the formulas in tools/recipes.ts
```

`tools/models.ts` has all figures and things as solids, and `tools/room.ts` the rooms with their moonlight. The solids and the painter are those of the engine, see [Sculpting](../../templates/default/docs/sculpting.md). Only the packing is of this game, `tools/sheet.ts`: its 900 pictures are cut to their size, and a built sheet has frames of one size. Run one `bake.ts` at a time, because each writes `src/frames.ts`.

## Decided on purpose

- **The light on the floor is the truth.** The cat is seen exactly when its middle is in the light, also on top of things. Keep the tests in `sight.test.ts` when you touch either.
- **A jump is aimed, not free.** The rule finds the landing, the picture shows it, and the jump goes there. The cat never falls by accident.
- **What is seen and heard never reaches the rules.** The camera, light, music and paws on wood or stone change nothing for a guard.
- **It matters whether the cat is in the dark,** not the guard. `levelOf(state)` returns the room as it is lit now, so rules, light and tests always mean the same.
- **The ears are on the cat, left and right are on the screen.** `playSoundAt()` has one place for both, so `sounds.ts` works out volume and side itself.
- **`footing.ts` answers two questions of the engine faster,** because the preview of a jump asks them some hundred times in a frame. A test holds it against `surfaceBelow()` and `occupants()`.
- **Believe a person before all scripted players.** The first one who played found the guards too hard, when a program with quick reactions had said that all was well. Of the four players in `players.ts`, look at `newcomer` first, who sees everything half a second late.

**Saves:** a changed `Progress` needs a higher `PROGRESS_VERSION`, a migration and a save of the old version in `old-saves.ts`. A changed `State`, or a rule that makes an old state wrong, needs a higher `VISIT_VERSION`, and then the room starts again. After a change of a room it does so by itself.

## Limits

- One person has played it by hand, on an iPhone, and after that the guards were made kinder. Nobody has said how it sounds.
- Everything else was played by scripts: keys in a window, thumbs in Chromium. Not tried: a real gamepad, Safari on a computer, Firefox, Android.
