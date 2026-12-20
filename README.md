[![Test](https://img.shields.io/github/actions/workflow/status/FlowMCP/flowmcp-core/test-on-release.yml)]() ![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)

# FlowMCP Core

**Version:** 4.0.0

A comprehensive framework for adapting existing web APIs into a standardized Model Context Protocol (MCP) interface, enabling structured, testable, and semantically consistent access for AI systems. FlowMCP Core transforms any REST API into MCP-compatible tools with built-in validation, testing, and error handling.

## Features

- **v4 Pipeline**: 16-step orchestrated load with security scan, legacy adapter, validators, library loader, selections, handlers, skills, placeholder resolution, resource DB, and prompts
- **Selections (5th Primitive)**: First-class operator-curated tool subsets via `SelectionLoader` and `SelectionValidator`
- **Grade Report**: Automated A–F schema quality grading via `GradeReporter` (eval prompts + deterministic scoring)
- **Placeholder Resolution**: 12 placeholder types resolved against a typed catalog (tools, resources, prompts, skills, sharedLists, inputs, prefill)
- **Capture Flow**: Live response capture with `OutputSchemaGenerator` to auto-derive output schemas from real API responses
- **One-Shot Skills**: `SkillContentGenerator` renders self-contained skill content from schema + sharedLists
- **Meta-Block per Tool**: Every v4 tool declares `isReadOnly`, `isConcurrencySafe`, `isDestructive`, `searchHint`, `aliases`, `alwaysLoad` — generated/validated via `MetaGenerator`
- **Skills-only special path**: Schemas with `tools: {}` are recognised after validation and short-circuit the pipeline (steps 7–9, 11–15 skipped)
- **Library Loading**: `LibraryLoader` injects packages only from the resolution bases the host passes (the allowed-libraries folder) and Node built-ins only from a fixed core list (`zlib`, `crypto`, …); every other built-in is rejected (SEC020), and a missing base fails loud (LIB-003)
- **Handler Environment**: Handlers receive an `environmentManager`; one call validates their config and returns frozen managers for error texts, libraries, shared lists, resource files and settings
- **Resource Database Manager**: SQLite-backed resource initialisation via `ResourceDatabaseManager`
- **Security Scanner**: Static scan for forbidden patterns (eval, imports, process, fs …) before `import()` on every load path — schemas, skills, prompts, selections and shared lists (stricter list scan, SEC200–SEC204); template expressions are scanned as code
- **v4-only (4.0.0)**: The v1/v2/legacy trees were removed — the root export and every module are v4. See [Breaking change: v4-only (4.0.0)](#breaking-change-v4-only-400)

## Table of Contents

- [FlowMCP Core](#flowmcp-core)
  - [Features](#features)
  - [Table of Contents](#table-of-contents)
  - [Quick Start (v4)](#quick-start-v4)
  - [v4 Public API](#v4-public-api)
  - [v4 Schema Structure](#v4-schema-structure)
  - [Handler Environment](#handler-environment)
  - [Breaking change: v4-only (4.0.0)](#breaking-change-v4-only-400)
  - [Error Handling](#error-handling)
  - [Testing & Validation](#testing--validation)
  - [Performance & Optimization](#performance--optimization)
  - [Documentation](#documentation)

## Quick Start (v4)

```js
import * as v4 from 'flowmcp-core/v4'

const { Pipeline } = v4
const allowedLibrariesFolder = './allowed-libraries'   // packages a schema may receive

// v4 Pipeline — loads, validates, and returns a result object
const result = await Pipeline
    .load( {
        filePath: './schemas/etherscan-io/etherscan.mjs',
        listsDir: './schemas/shared/lists',
        resolveBases: [ allowedLibrariesFolder ],
        selectionFiles: [],
        prefillTimeout: 1000,
        fetchFn: null,
        userParams: {}
    } )

if( !result.status ) {
    console.error( 'Pipeline failed:', result.messages )
    return
}

// Result object contains all primitives:
//   main, handlerMap, resourceHandlerMap, sharedLists, libraries,
//   skills, selections, prompts, contentMap, prefillResults, warnings
console.log( 'Tools available:', Object.keys( result.main.tools ) )
console.log( 'Skills loaded:', Object.keys( result.skills ) )
console.log( 'Warnings:', result.warnings )
```

### Grade Report

```js
import * as v4 from 'flowmcp-core/v4'

const { GradeReporter } = v4

const { prompts } = GradeReporter
    .buildEvalPrompts( { schema: result.main, skill: null } )

const { grade, scoreSummary } = GradeReporter
    .grade( {
        schemaId: 'etherscan/4.0.0',
        deterministicResult: { passed: true },
        scores: { coverage: 90, accuracy: 85, clarity: 80 },
        validatorVersion: '4.0.0'
    } )

console.log( 'Grade:', grade )         // 'A' | 'B' | 'C' | 'D' | 'F'
console.log( 'Summary:', scoreSummary )
```

## v4 Public API

The v4 API is exported via `flowmcp-core/v4`. Each module is a focused, static class with a small public surface (1–3 methods per module). Internal helpers stay private.

| Module | Public Methods |
|--------|----------------|
| `Pipeline` | `load({ filePath, listsDir, resolveBases, allowlist, selectionFiles, prefillTimeout, fetchFn, userParams, resourcesFolder })` |
| `MainValidator` | `validate({ main })` |
| `SelectionLoader` | `load({ filePath })` |
| `SelectionValidator` | `validate({ selection })` |
| `PlaceholderResolver` | `resolve({ content, catalog, sharedLists, inputs, prefillResults })` |
| `PrefillExecutor` | `execute({ skill, userParams, fetchFn, timeout })` |
| `MetaGenerator` | `generate({ tool })`, `generateForSchema({ tools })` |
| `GradeReporter` | `buildEvalPrompts({ schema, skill })`, `grade({ schemaId, deterministicResult, scores, validatorVersion })` |
| `OutputSchemaGenerator` | `generateFromResponse({ response, mimeType, schemaId })` |
| `SkillContentGenerator` | `generate({ schemas, sharedLists })` |
| `SkillValidator` | `validate({ skills, tools, resources })` |
| `AgentManifestValidator` | `validate({ manifest })` |
| `IdResolver` | `resolve({ reference, catalog })` |
| `LibraryLoader` | `load({ requiredLibraries, resolveBases, allowlist })`, `resolveExternal({ requiredLibraries, resolveBases })`, `probe({ requiredLibraries, resolveBases })`, `getDefaultAllowlist()`, `mergeAllowlist({ extraAllowlist })` |
| `ScannedImport` | `load({ filePath, profile })` — scans (`schema` or the stricter `list` profile), then `import()`; throws with `scanMessages` |
| `ResourceDatabaseManager` | `initialize({ resources, schemaRef, schemaDir })` |

### Pipeline.load() Return Shape

```js
{
    status: true,                // Boolean — overall success
    messages: [],                // Error messages when status === false
    main,                        // The validated v4 `main` object
    handlerMap: {},              // Per-tool handler functions
    resourceHandlerMap: {},      // Per-resource handler functions
    sharedLists: {},             // Resolved shared lists
    libraries: {},               // Injected libraries (bases + core built-in list)
    skills: {},                  // Skills with resolved content
    selections: {},              // Loaded selection files
    prompts: {},                 // Loaded prompts
    contentMap: null,            // Map produced by SkillContentGenerator
    prefillResults: null,        // Map produced by PrefillExecutor
    warnings: []                 // Non-fatal warnings
}
```

### Skills-only special path

When `Object.keys( main.tools ).length === 0` the pipeline takes a special path after step 6: HandlerFactory, SelectionLoader, PrefillExecutor, PlaceholderResolver, ResourceValidator, and PromptLoader are all skipped. `handlerMap` and `resourceHandlerMap` return `{}`. Note: `main.skills` is forbidden in v4 — use the top-level `skills` export instead. The special path therefore returns `skills: {}` for v4 schemas.

## v4 Schema Structure

A v4 schema declares `export const main` with `version: '4.0.0'` and (optionally) `export const handlers` as a factory. Every entry under `tools` must carry a complete `meta` block.

### Required Fields

| Key | Type | Description |
|-----|------|-------------|
| `namespace` | string | Unique namespace, regex `^[a-z][a-z0-9-]*$` |
| `name` | string | Human-readable display name |
| `description` | string | Short summary of the API |
| `version` | string | Must equal `'4.0.0'` |
| `root` | string | Base URL for the API |
| `tools` | object | Map of tool definitions (may be empty for Skills-only schemas) |

### Required `meta` Fields per Tool

| Field | Type | Notes |
|-------|------|-------|
| `isReadOnly` | boolean | True for GET / read-only access |
| `isConcurrencySafe` | boolean | Defaults to `isReadOnly` |
| `isDestructive` | boolean | Defaults to `!isReadOnly` |
| `searchHint` | string | Short hint for tool search |
| `aliases` | string[] | Alternative tool names |
| `alwaysLoad` | boolean | Force-load even when filtered |

Use `MetaGenerator.generateForSchema({ tools })` to derive an initial `meta` block via heuristics.

### Example v4 Schema

```js
export const main = {
    namespace: 'etherscan',
    name: 'Etherscan',
    description: 'Etherscan REST API.',
    version: '4.0.0',
    docs: [ 'https://docs.etherscan.io' ],
    tags: [ 'evm', 'blockchain' ],
    root: 'https://api.etherscan.io',
    requiredServerParams: [ 'API_KEY' ],
    tools: {
        getBalance: {
            method: 'GET',
            path: '/api?module=account&action=balance',
            description: 'Return the balance for an address.',
            parameters: [],
            meta: {
                isReadOnly: true,
                isConcurrencySafe: true,
                isDestructive: false,
                searchHint: 'fetch ETH balance for an address',
                aliases: [],
                alwaysLoad: false
            },
            tests: [
                { _description: 'happy path' }
            ]
        }
    }
}

export const handlers = ( { sharedLists, libraries } ) => ( {
    getBalance: {
        postRequest: async ( { response } ) => {
            return { response: { balance: response[ 'result' ] } }
        }
    }
} )

// Skills, resources, and prompts are top-level exports — never nested in main
export const skills = {
    'lookup-balance': {
        version: 'flowmcp/4.0.0',
        type: 'namespace',
        whenToUse: 'When the user wants to lookup an ETH balance.',
        content: 'Use {{tool:etherscan/getBalance}} with the parameter address.'
    }
}
```

## Handler Environment

Core calls a schema's `handlers` factory **once** when the schema is loaded and passes `{ sharedLists, libraries, environmentManager }`. The functions the factory returns (for example `executeRequest`) run on **every** call. `main` is deep-frozen before the factory runs.

Inside the factory, call `environmentManager.createManagers( { config } )` once. The config has exactly three keys; everything is checked before the first call, and all findings are thrown together as one error with `ENVM-NNN` codes.

```js
export const handlers = ( { environmentManager } ) => {
    const config = {
        errorCodes: {
            'GEO-001': { severity: 'ERROR', message: 'lat and lon are required numbers' },
            'GEO-002': { severity: 'ERROR', message: 'database could not be opened', detail: ': {file}' }
        },
        resources: { stationsDb: 'stations.db' },   // name -> file inside the resources folder
        settings: { maxResults: 50 }
    }

    const { errorManager, librariesManager, resourcesManager, settingsManager } = environmentManager
        .createManagers( { config } )
    const { stationsDb } = resourcesManager.import()     // absolute path inside the resources folder
    const { maxResults } = settingsManager.import()

    return {
        nearby: {
            executeRequest: async ( { struct, payload } ) => {
                const { lat, lon } = payload[ 'userParams' ]
                if( typeof lat !== 'number' || typeof lon !== 'number' ) {
                    return errorManager.raise( { struct, code: 'GEO-001' } )
                }
                // ...
                return { struct }
            }
        }
    }
}
```

| Manager | `import()` returns |
|---------|--------------------|
| `errorManager` | — (methods `text`, `raise`, `assign`; fills `{placeholders}` and replaces the resources folder with `<resources>` and the home directory with `~`) |
| `librariesManager` | the libraries named in `main.requiredLibraries` |
| `sharedListsManager` | the shared lists named in `main.sharedLists` |
| `resourcesManager` | resource name -> absolute file path inside the resources folder |
| `settingsManager` | the `settings` object |

Every answer that leaves core through `FlowMCP.fetch` or `FlowMCP.executeResource` shows the home directory as `~`, so no tool answer hands the user name to a model.

### Messages in both states

`errorManager.raise` writes every message into `struct.messages`; only severity `ERROR` sets `status` to `false`. An `INFO` or `WARNING` raised during a successful call stays in the answer next to `data`. Whoever passes an answer on must pass `messages` on too, on success as well. An MCP server builds its tool result with `FlowMCP.formatToolResult`:

```js
const { toolName, description, zod, func } = FlowMCP
    .prepareServerTool( { main, handlerMap, serverParams, routeName, timeout: 60000 } )

server.registerTool( toolName, { description, inputSchema: zod }, async ( args ) => {
    const { content, isError } = FlowMCP.formatToolResult( await func( args ) )

    return { content, isError }
} )
```

`content` holds the data as the first text block and, when there are any, the messages as a second text block (`{"messages":[...]}`); on failure it holds only the messages, and `isError` is `true`.

### Time limit per tool call

`FlowMCP.fetch( { …, timeout } )` and `FlowMCP.prepareServerTool( { …, timeout } )` require `timeout`, a positive whole number of milliseconds. There is no default: the host decides how long a tool may take. A missing or invalid value throws at once.

- A standard request gets an abort signal and is cancelled when the time is up.
- A handler with `executeRequest` finds the same signal as `payload.signal`; pass it on (`fetch( url, { signal: payload.signal } )`) so its own requests are cancelled too.
- When the time is up, the call answers `status: false` with the message `Timeout: no answer within <timeout> ms`, even if a handler ignores the signal.

Every `import()` returns a frozen, strict view: reading a name that does not exist throws `ENVM-060` instead of returning `undefined`. Test optional keys with `in`. The resources folder is chosen by the loader (`Pipeline.load( { resourcesFolder } )` or `FlowMCP.createHandlers( { resourcesFolder } )`), never by the schema. Factories that ignore `environmentManager` keep working unchanged.

## Breaking change: v4-only (4.0.0)

**4.0.0 removes the v1, v2, and legacy trees.** The package is now v4-only:

- The `exports` map carries just two entries — `.` (the v4 surface, incl. the `FlowMCP` facade) and `./v4` (an alias kept for **one** release, then removed). The `./v1`, `./v2`, and `./legacy` subpaths no longer exist.
- Removed v1/v2 methods such as `.activateServerTools`, `.filterArrayOfSchemas`, `.getArgvParameters`, and `.prepareActivations` are gone from the public surface. Build MCP servers with `FlowMCP.loadSchema()` + `FlowMCP.prepareServerTool()` instead (see [Quick Start](#quick-start-v4) and the [Server Integration guide](https://flowmcp.github.io/guides/server-integration/)).
- **SHA-pinned installs keep working.** Consumers that pin by commit hash (`github:FlowMCP/flowmcp-core#<sha>`) are unaffected — the old commits stay reachable in the Git history. Breakage only occurs on a pin bump, for docs readers, or for unpinned installs. Pin bumps must migrate to the v4 API.
- Convert v1/v2/v3 schema files to v4 with the explicit `flowmcp migrate` converter. The v1 method-by-method reference is preserved in the Git history.

See the [CHANGELOG](./CHANGELOG.md) for the full 4.0.0 breaking notice.

> **MCP SDK removed.** The unused `@modelcontextprotocol/sdk` dependency was dropped from `flowmcp-core`. Core builds MCP tools in-process via `FlowMCP.loadSchema()` + `FlowMCP.prepareServerTool()` (no SDK needed to prepare tools — the consumer wires them into its own `McpServer`). For a ready-made MCP server, use [`mcp-agent-server`](https://github.com/FlowMCP/mcp-agent-server).


## Error Handling

The v4 Pipeline collects all errors and warnings in the result object — it never throws on validation failure. Inspect `status`, `messages`, and `warnings` to react.

```js
const result = await Pipeline.load( { filePath: './schemas/etherscan.mjs' } )

if( !result.status ) {
    result.messages
        .forEach( ( msg ) => { console.error( '- ' + msg ) } )
    return
}

result.warnings
    .forEach( ( w ) => { console.warn( '! ' + w ) } )
```

### Error categories

1. **SEC*** — SecurityScanner findings (forbidden patterns, imports, eval)
2. **VAL*** — MainValidator (schema shape, meta-block, version)
3. **SEL*** — SelectionLoader / SelectionValidator
4. **SKILL*** — SkillLoader / SkillValidator (incl. missing tool references)
5. **PIPE-WARN / PIPE-INFO** — non-fatal pipeline notices

## Testing & Validation

Run the v4 test suite from the repository root:

```bash
npm test
npm run test:coverage:src
```

Schema authors should pair each tool with a `tests` array carrying at least one `_description` entry. The v4 pipeline keeps test definitions in `main.tools[name].tests` — they are not removed during validation.

## Performance & Optimization

- The pipeline is async and runs independent steps concurrently where possible (selections, prefill, library loading).
- `SecurityScanner` and `SchemaLoader` use static analysis and dynamic import — no eval, no spawned processes.
- Heuristic helpers (`MetaGenerator.generateForSchema`, `OutputSchemaGenerator.generateFromResponse`) avoid recomputation by caching per-tool / per-response.
- The Skills-only special path short-circuits the pipeline, keeping load times minimal for browser-automation schemas.

## Documentation

For additional documentation and examples:

- **[FlowMCP Specification v4.0.0](https://github.com/FlowMCP/flowmcp-spec)** — Complete specification (current)
- **[MIGRATION.md](./MIGRATION.md)** — Historical v1 → v2 upgrade guide (both trees removed in 4.0.0; kept for reference). Migrate schema files to v4 with `flowmcp migrate`.
- **tests/unit/v4/** — Reference test suite for the v4 pipeline and modules

## License & Terms of Services

FlowMCP Core is **MIT-licensed**. The MIT license covers the schema validation, agent manifest loading, and tool execution code in this repository.

**Schemas loaded via FlowMCP** access third-party APIs, each with their own Terms of Services. Schemas may include an optional `meta.termsOfService` field with the provider's ToS URL and the date we last verified the link. **We do not classify or interpret these Terms of Services.** Users are solely responsible for reviewing each API provider's terms before use.

FlowMCP makes no representation about ToS compliance, data licensing, or fitness for any purpose. See [DISCLAIMER.md](./DISCLAIMER.md) for details.

## License

MIT