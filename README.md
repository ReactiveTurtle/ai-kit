# Skill Lib

Curated, reusable agent skills with a small installer for OpenCode.

The library contains portable `SKILL.md` directories and optional core instructions. The CLI installs selected skills into OpenCode's global skills directory (`~/.config/opencode/skills`), where OpenCode discovers them for all projects. Installing skills also enables the library's core session-scope instruction in global `opencode.json`; disable or re-enable it with `skill-lib core disable` and `skill-lib core enable`. A small discovery note remains in global `AGENTS.md` when the core instruction is disabled.

## Use from a checkout

Requires Node.js 20 or newer. From this directory:

```sh
npm link
node bin/skill-lib.js list
node bin/skill-lib.js install agent-self-reflection agent-self-improvement
node bin/skill-lib.js installed
node bin/skill-lib.js update
node bin/skill-lib.js remove agent-self-reflection
node bin/skill-lib.js core status
node bin/skill-lib.js core disable
```

`npm link` exposes the `skill-lib` command globally from this checkout; after that, use `skill-lib list`, `skill-lib install ...`, and the other commands from any directory.

`install --all` installs the full catalog and enables core instructions. `update` with no IDs updates all skills managed by this library; provide IDs to update selected ones.

## Safety

- Existing global skills not installed by this library are never overwritten or removed. An empty placeholder directory can be populated.
- Before updating or removing a managed skill, the CLI checks for local edits and refuses to overwrite/delete them. `--force` is available only as an explicit override.
- Installation ownership and content hashes are recorded in `~/.config/opencode/skill-lib/state.json`.
- Core instructions are stored under `~/.config/opencode/skill-lib/core/` and referenced from the global `opencode.json` `instructions` array. Disabling removes only that reference; the file and discovery pointer remain for re-enabling. The CLI preserves unrelated JSON configuration values and refuses to modify invalid JSON or a non-array `instructions` setting.
- The CLI installs files locally; it does not execute skill scripts.

For isolated testing or a nonstandard OpenCode config directory, set `SKILL_LIB_OPENCODE_CONFIG` to the desired OpenCode config directory.

## Catalog

The catalog and versions are in `catalog.json`. Each entry points to a directory under `skills/` containing `SKILL.md` and optional supporting files. Core instructions live in `core/` and are applied globally through OpenCode's global `AGENTS.md`. Skill names and IDs follow the OpenCode skill format. Project-specific skills can stay in their project and link to a global skill for shared guidance.

Run the CLI checks with:

```sh
npm test
```
