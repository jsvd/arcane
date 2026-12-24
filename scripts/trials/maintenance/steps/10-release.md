# Release 1.0.0

- `src/play.ts` also exports `version`, the text `"1.0.0"`. It is the same as in `package.json`, and the page shows it.
- `CHANGELOG.md` has a heading for 1.0.0, and says for players what changed since the first version.
- `sh build.sh` makes the page for a web server in `dist/`, with `dist/index.html`. It works from a clean checkout after the packages are installed.
- All tests pass, the types are right, and nothing in the project is left over from development that a player should not see.
