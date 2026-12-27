---
name: api
description: Look up Arcane API declarations by module or function name. Usage: /api rendering drawSprite, /api physics, /api createGame
allowed-tools: Bash(arcane api:*), Bash(arcane docs:*)
---

Look up functions and types of the Arcane engine. The `arcane` program prints them, so they are always those of the installed version.

| Argument | Run |
| --- | --- |
| None | `arcane api` lists the modules |
| A module, such as `physics` | `arcane api physics` names all that is in it, with one sentence each |
| Names, such as `createGame` | `arcane api createGame` prints declarations with their comments. Several names at once work too |
| A module and a name | `arcane api rendering drawSprite` looks only in that module |

The last line of an answer names the types in it. Print those that the user needs too, in one call.

A wrong name ends with an error that names similar ones. If none of them fits, `arcane docs hitstop` finds the guides that have a word.

## Output Format

Always show:
1. The module to import from
2. The comment, if there is one
3. The full signature, or the full type
