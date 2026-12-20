# Changelog

All notable changes to flowmcp-core are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed (BREAKING) — every tool call has a time limit
- `FlowMCP.fetch` and `FlowMCP.prepareServerTool` require `timeout` (positive whole milliseconds, no default). A missing or invalid value throws. Before, a request or a handler that never answered kept the call open forever; a grading run stood still for more than ten minutes on one namespace.
- A standard request is cancelled through an abort signal. `executeRequest` handlers receive the signal as `payload.signal`. When the time is up the call answers `status: false` with `Timeout: no answer within <timeout> ms`, also when a handler ignores the signal.

### Changed (BREAKING) — core never decides a place on disk
- The host sets the resource places once: `ResourceDatabaseManager.setPlaces( { home, cwd } )`, both absolute. Core no longer reads `process.cwd()` or `os.homedir()` for resources. Without places, `project` and `global` resources, a relative `database` path and `~/` fail with `RES046` instead of resolving against the folder the process was started in or the real home. An `inline` resource needs an absolute `schemaDir`; an unknown `origin` is `RES026` (no more fallback path). The same rule holds for DuckDB (`~/`).
- A SQLite database is never created by core. Opening a missing file (also in `file-based` mode) answers `RES033` and leaves the disk unchanged; `new Database( path )` used to create an empty file plus `-wal`/`-shm` silently. Core no longer switches a database to `journal_mode = WAL` on open.
- The write-time backup is never overwritten: `<db>.backup-<NNN>-<UTC time>`, copied with `COPYFILE_EXCL`, instead of one `<db>.bak` replaced on every process start. If the backup cannot be made, the write does not happen (`RES047`). The backup now also runs for writes through a connection opened by `initialize`, not only for transient connections.

### Fixed
- `MainValidator` accepts `main.prompts` (#107). Provider prompts live there as the spec describes, and selections reference them as `<namespace>/prompt/<name>`; before, every schema with prompts failed `Pipeline.load` with `VAL003 main.prompts` before `PromptValidator` ran. Unknown main keys still fail with `VAL003`.
- Stored resource queries (SQLite and DuckDB) fill a parameter the caller left out with the default its query declares (`default(N)` in `z.options`), read through `ZodBuilder` exactly as for tools. Before, the value stayed undefined and SQLite received `LIMIT NULL` ("datatype mismatch"). Given values are untouched; parameters without a declared default stay missing.
- Answers that leave core through `FlowMCP.fetch` and `FlowMCP.executeResource` show the home directory as `~` (messages, `dataAsString` and strings inside `data`). Tool answers are read by a model; a path such as `/Users/<name>/...` must not carry the user name there, whichever schema or add-on produced it. New `HomeRedaction`; the `errorManager` uses the same rule.

### Added
- `FlowMCP.formatToolResult( { status, messages, dataAsString } )` builds the MCP tool result from a tool answer: the data as the first text block, the messages as a second text block when there are any, `isError` from `status`. Messages of a successful call (`INFO`, `WARNING`) reach the caller instead of being dropped by each integration on its own. Tests cover the whole path from `errorManager.raise` through `FlowMCP.fetch` and `prepareServerTool` to the tool result.
- `EnvironmentManager` for schema handlers. Core creates it once per schema, outside the handler, and passes it to the handler factory as `environmentManager`. Inside the factory the handler calls `environmentManager.createManagers( { config } )` once; it validates the config (`errorCodes`, `resources`, `settings`), throws all findings together, and returns five managers: `errorManager`, `librariesManager`, `sharedListsManager`, `resourcesManager`, `settingsManager`.
- Each manager's `import()` returns a frozen, strict view: reading a name that does not exist throws `ENVM-060` instead of returning `undefined`. Test optional keys with `in`.
- `resourcesManager` resolves resource names to files inside the resources folder the loader hands in; the `errorManager` fills error texts and replaces the resources folder with `<resources>` and the home directory with `~`, so no full path reaches the model.
- Error codes `ENVM-001` to `ENVM-060` for every config and usage failure of the manager.
- `DeepFreeze` helper.

### Changed
- `SchemaLoader` and `HandlerFactory` deep-freeze `main`; a handler can no longer change the schema it belongs to.
- `HandlerFactory.create`, `FlowMCP.createHandlers` and `Pipeline` take `main` and `resourcesFolder` and pass them to the environment manager. Handler factories that ignore `environmentManager` keep working unchanged.

## [4.0.0] — 2026

**BREAKING: flowmcp-core is now v4-only.** The v1, v2, and legacy trees were removed.

### Removed
- The `./v1`, `./v2`, and `./legacy` export subpaths. The `exports` map now carries only `.` (the v4 surface, incl. the `FlowMCP` facade) and `./v4`.
- v1/v2 public methods including `activateServerTools`, `activateServerTool`, `filterArrayOfSchemas`, `prepareActivations`, and `getArgvParameters`. The v1 method-by-method reference remains available in the Git history.

### Changed
- The root export (`.`, i.e. `import { FlowMCP } from 'flowmcp-core'`) now resolves to the v4 surface. Build MCP servers with `FlowMCP.loadSchema()` + `FlowMCP.prepareServerTool()`.
- `./v4` is kept as an alias for **one** release, then removed — pin bumps should import from the bare root.

### Migration
- **SHA-pinned installs keep working**: consumers pinning `github:FlowMCP/flowmcp-core#<sha>` are unaffected because the old commits stay reachable in the Git history. Breakage only happens on a pin bump, for documentation readers, or for unpinned installs.
- Convert v1/v2/v3 schema files to the v4 format with the explicit `flowmcp migrate` converter (no implicit legacy adapter — validation is fail-loud).

## [3.0.0] — 2026

### Added
- v4 entry point (`flowmcp-core/v4`) — routes/tools, prompts, resources primitives.
- v2 entry point (`flowmcp-core/v2`) — MainValidator, Pipeline.

### Changed
- Multi-version export surface: `.`, `./legacy`, `./v1`, `./v2`, `./v4`.

### Notes
- Retrospective entry — pre-3.0 history captured via git log only.
