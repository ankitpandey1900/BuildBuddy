# How BuildBuddy is put together

This is the map I wish I had when I started. It covers what runs where, what happens when you press **Analyze**, and the rules I don't break. If something here disagrees with the code, the code wins, and please open an issue so I can fix the doc.

AGENTS.md has the short list of hard rules. This file explains them.

---

## The big picture

BuildBuddy is three pieces in one desktop app:

- **`buildbuddy-core`** (Rust library): all the analysis. It knows nothing about windows or buttons, which is why every part of it can be tested on its own.
- **`src-tauri`** (Rust, Tauri 2): the desktop shell. It owns the database connection, runs scans on background threads, watches files for changes, and exposes typed commands to the UI.
- **`src/`** (React + TypeScript): the screens. It only talks to the shell through those commands.

```mermaid
flowchart LR
    subgraph UI["src/ (React)"]
        Screens["Screens<br/>Overview, Explorer, Architecture, ..."]
        Stores["stores/<br/>project + UI state"]
        IPC["lib/tauri.ts<br/>typed invoke wrappers"]
        Screens --> Stores --> IPC
    end

    subgraph Shell["src-tauri/ (desktop shell)"]
        Commands["commands/*<br/>IPC handlers"]
        Watcher["file watcher"]
        Updater["updater plugin"]
    end

    subgraph Core["crates/buildbuddy-core/"]
        Pipeline["pipeline"]
        Store[("SQLite<br/>buildbuddy.db")]
        Pipeline --> Store
    end

    IPC <-->|"invoke / events"| Commands
    Commands --> Pipeline
    Commands --> Store
    Watcher -->|"files changed"| Commands
    Updater -.->|"checks GitHub Releases"| Internet(("GitHub"))
```

The dotted line is the only network traffic in the app: the updater asking GitHub whether a newer version exists. Analysis never touches the network.

---

## What happens when you press Analyze

Everything below lives in `crates/buildbuddy-core/src/pipeline/mod.rs`. A run is incremental: files whose BLAKE3 hash didn't change since the last run are not parsed again.

```mermaid
flowchart TD
    A["Walk the folder<br/>scanner/walker.rs"] --> B["Skip ignored paths<br/>.gitignore, .buildbuddyignore, defaults"]
    B --> C["Hash files, plan the run<br/>scanner/incremental.rs"]
    C --> D["Parse changed files in parallel<br/>parser/ (tree-sitter)"]
    D --> E["Save symbols, imports, calls<br/>store/"]
    E --> F["Read manifests<br/>package.json, requirements, pyproject, go.mod"]
    F --> G["Resolve imports to files<br/>graph/resolver*.rs"]
    G --> H["Resolve calls across files<br/>graph/call_resolver.rs"]
    H --> I["Cycles + unused packages<br/>graph/topology.rs, graph/unused.rs"]
    I --> J["Frameworks, entry points, modules<br/>arch/"]
    J --> K["HTTP routes + DB tables<br/>api/, database/"]
    K --> L["Findings<br/>complexity, health/, unused exports,<br/>unreachable files, vuln/"]
    L --> M["Mark docs out of date<br/>docs/store.rs"]
    M --> N["Snapshot for 'what changed'<br/>store/changes.rs"]
```

A few things worth knowing:

- **Parsing** runs on a worker pool (`parser/worker_pool.rs`) with per-file limits, so one huge generated file can't stall a scan.
- **Findings are rebuilt every run.** Each detector clears its own category first, then inserts what it finds now. Dismissals survive because they're stored as keys in the project settings, not on the finding row.
- **Cancel works at every stage boundary.** The pipeline checks a cancel flag between steps and marks the run as cancelled.

---

## The core crate, module by module

```mermaid
flowchart LR
    scanner --> parser --> symbols
    parser --> store
    manifest --> graph
    symbols --> graph
    graph --> arch
    graph --> store
    arch --> docs
    api --> store
    database --> store
    health --> store
    vuln --> store
    store --> docs
    store --> diagram
    explain --> store
    pipeline -.->|"drives all of them"| scanner
```

| Module | What it does |
|---|---|
| `scanner/` | Walks the project read-only, applies ignore rules, classifies languages, hashes files, plans incremental runs. |
| `parser/` | Tree-sitter adapters for TypeScript/JavaScript, Python and Go. Also computes cyclomatic and cognitive complexity, side effects, and JSDoc/docstrings. |
| `symbols/` | The plain data types the parsers produce (functions, classes, imports, call sites). |
| `manifest/` | Reads `package.json`, `requirements.txt`, `pyproject.toml` and `go.mod`. |
| `graph/` | Turns import strings into file links (with tsconfig aliases, Python packages, Go modules), resolves calls, finds cycles, unused packages, unused exports and files no entry point reaches. |
| `arch/` | Detects frameworks, entry points and groups files into modules and layers. |
| `api/` | Finds HTTP routes (Express, Next.js, FastAPI, Flask) and the client code that calls them. |
| `database/` | Reads tables and relations from `.sql` and `.prisma` files. |
| `health/` | Static security checks: secrets, risky calls, injection patterns, weak crypto, `.env` files git would commit. Each rule maps to a CWE id. |
| `vuln/` | Offline dependency check: reads lockfiles and matches versions against an OSV advisory folder you choose. |
| `explain.rs` | Builds the plain-language file description the inspector shows. Every sentence comes from data, never from guessing at file names. |
| `docs/` | Generates the design documents. They only state what the index contains; the tests check for invented details. |
| `diagram/` | Builds Mermaid diagrams, trimmed to the most connected nodes so they stay readable. |
| `store/` | SQLite schema, migrations and every query. |
| `vcs/` | Reads the current git branch and commit from `.git` files. It never runs `git`. |

---

## How the UI talks to the shell

Every command is a function in `src-tauri/src/commands/` with a matching wrapper in `src/lib/tauri.ts` and types in `src/types/ipc.ts`. There's a test (`src/lib/ipcContract.test.ts`) that fails if they drift apart.

```mermaid
sequenceDiagram
    participant Screen as React screen
    participant Lib as lib/tauri.ts
    participant Cmd as src-tauri command
    participant Core as buildbuddy-core
    participant DB as SQLite

    Screen->>Lib: getFindings(projectId)
    Lib->>Cmd: invoke("get_findings", { projectId })
    Cmd->>Core: GraphStore::get_findings(conn, id)
    Core->>DB: SELECT ... FROM findings
    DB-->>Core: rows
    Core-->>Cmd: Vec<StoredFinding>
    Cmd-->>Lib: JSON
    Lib-->>Screen: Finding[]
```

Long jobs don't block. `start_scan` returns straight away and the shell sends `scan:progress` and `scan:complete` events (and `project:changed` from the file watcher) while the pipeline runs on a background thread.

Current commands, grouped by file:

| File | Commands |
|---|---|
| `project.rs` | `select_and_open_project`, `open_project_by_path`, `get_recent_projects`, `remove_project`, `set_project_settings` |
| `scanner.rs` | `start_scan`, `cancel_scan` |
| `watcher.rs` | `watch_project`, `unwatch_project` |
| `explorer.rs` | `get_files`, `read_file_content`, `get_file_symbols`, `list_symbols`, `get_symbol_detail`, `get_class_detail` |
| `graph.rs` | `get_findings`, `get_import_edges`, `get_circular_dependencies`, `get_dependencies_overview`, `get_package_inventory`, `get_file_intelligence`, `get_scan_changes`, `get_git_status`, `get_vulnerability_scan_status` |
| `arch.rs` | `get_overview_data` |
| `api.rs` / `database.rs` | `get_api_endpoints`, `get_database_tables` |
| `diagram.rs` | `get_diagram`, `export_diagram_file` |
| `docs.rs` | `get_document`, `generate_document`, `save_document_section`, `list_document_revisions`, `export_document` |

---

## Where the data lives

One SQLite file per machine (`%APPDATA%\BuildBuddy\buildbuddy.db` on Windows, `~/.local/share/BuildBuddy/buildbuddy.db` elsewhere). Every project's rows hang off `projects.id`, so removing a project deletes everything it owned. The full schema is in [DATA_MODEL.md](DATA_MODEL.md).

The one rule that shapes the schema: **nothing is stored without a source.** Symbols, edges, routes, tables and findings all point at a `source_evidence` row with the file, line range and a confidence label (`confirmed`, `static`, `inferred`, `unknown`). If I can't point at the line, it doesn't go in.

---

## The rules I don't break

1. **Never run the project's code.** No `npm install`, no scripts, no compilers, no `git`. Everything is read from the files.
2. **Read-only.** Project files are only ever opened for reading. Exports refuse to write inside the analyzed folder.
3. **Stay inside the folder.** Symlinks that leave the project root are skipped.
4. **No secrets on screen or in the database.** Secret findings store "Sensitive value redacted", never the value. The `.env` check looks at file names only.
5. **No network in analysis.** The vulnerability check reads a local folder; the only network call in the whole app is the update check.
6. **Works without AI.** All analysis is deterministic. Same files in, same index out.

---

## How updates reach users

Installed copies check GitHub Releases a few seconds after launch. Releases are signed in CI, and the app refuses any update whose signature doesn't match the public key baked into `tauri.conf.json`. The full release process is in [RELEASING.md](RELEASING.md).

```mermaid
sequenceDiagram
    participant App as Installed BuildBuddy
    participant GH as GitHub Releases
    App->>GH: GET latest.json
    GH-->>App: version, notes, signed bundle URLs
    alt newer version
        App->>App: show "BuildBuddy x.y.z is available"
        App->>GH: download bundle
        App->>App: verify signature, install, restart
    else up to date or offline
        App->>App: do nothing, try again next launch
    end
```
