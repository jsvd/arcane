# Does a picture fit its game?

For [#241](https://github.com/jsvd/arcane/issues/241), 26 December 2026. `style.json` says how the pictures of a game look, and a check names those that do not fit. The question was how often it is wrong.

## Measured

Ten pictures from five places: the knight, the character of the sprite demo, four sheets of the Museum Cat, the three sheets of the garden from the [trial for sculpting](sculpting-trial.md), and the mole of its guide. Each was checked against the style of each place, written down from its script, or from its colors for the two that are pixel art.

| Pictures against styles | Checked | Named |
| --- | ---: | ---: |
| In its own game | 10 | 2 |
| Pixel art in a painted game, or the other way | 22 | 22 |
| Pixel art of another game | 2 | 2 |
| Painted, in another painted game | 16 | 2 |

- **Both warnings about a picture in its own game are about the outline.** The floor tiles of the garden have none, which is an exception to write down. The character of the sprite demo has lines in several colors, so its style must not name one.
- **Pixel art among painted pictures was always named, and the other way too.**
- **It does not tell painted games apart.** Cat, garden and mole have the same painter and nearly the same outline, and fit each other. Only the floor tiles are named again. That is right for what is measured, and says nothing about whether they would look good together.
- A normal map or a glow map is no picture, and is left out.

## A new thing in the look of the others

![Three things of a garden and a knight. Beside them a mole and a pot, first without a style and then with it](style/side.png)

The same script three times, in the middle without `style.json`, on the right with that of the garden above and that of the knight below. Nothing in the script changed.

## Not measured

- **Scale.** Pixels for each unit cannot be read from a picture without knowing how large the thing is meant to be. The `view` of a sculpture says it, and a file from outside says nothing.
- **Direction of the light**, which is one lamp for all sculptures.
- **A pack of the catalog**, because its site gives none to programs. The character of the sprite demo stands for it. One picture is little.
- Five styles are few, and three of them come from one tool.
