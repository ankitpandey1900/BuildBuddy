<img src="website/assets/icon.png" alt="BuildBuddy logo" width="64" height="64">

# BuildBuddy

Local desktop tool for reading and mapping a codebase before you change it. Open a project folder and it parses source files with Tree-sitter, resolves imports and call edges, extracts routes and database schemas, and stores the index in a local SQLite database.

Everything stays on your machine. Analysis makes no network calls, never runs project scripts or package managers, and never writes into the repository you open.

[Downloads](https://github.com/ankitpandey1900/BuildBuddy/releases/latest) | [Contributing](CONTRIBUTING.md) | [Security](SECURITY.md) | [Code of Conduct](CODE_OF_CONDUCT.md) | [License](LICENSE)

![BuildBuddy overview screen showing language metrics for a TypeScript project](website/assets/screens/overview.png)

## What it does

- **Language & structural index:** Counts and classifies files, extracts symbols and docstrings, and computes cyclomatic complexity and caller/callee lists.
- **Dependency graph:** Resolves relative imports, `tsconfig.json` path aliases, Python modules, and `go.mod` packages; flags import cycles and unused dependencies.
- **Architecture & diagrams:** Builds interactive Mermaid diagrams (system tiers, modules, file dependencies, classes, call graphs, database relations) with `.mmd`, `.svg`, and `.png` export.
- **API & database views:** Extracts backend routes (Express, Next.js App/Pages Router, FastAPI, Flask), matches client fetch/axios calls where possible, and reads `.sql` (`CREATE TABLE`) and `.prisma` schemas.
- **Static checks:** Flags hardcoded secrets/key prefixes, `eval`/`new Function`, unsafe HTML sinks, disabled TLS verification, complex functions, unused exports, and unreachable statements. Findings can be dismissed per project.
- **Docs & reports:** Generates editable Markdown design/summary documents with local revision history, plus CSV and single-file HTML exports.
- **Diff between scans:** Tracks added/resolved findings, changed files, and dependency changes across scans.

Every graph edge and finding carries its source file, line range, and a confidence label (`confirmed`, `static`, `inferred`, or `unknown`) so heuristic matches stay visibly separate from direct syntax facts.

<details>
<summary>Language support matrix</summary>

| Capability | TypeScript / JavaScript | Python | Go |
| --- | --- | --- | --- |
| Symbols, imports, exports | Yes | Yes | Yes |
| Dependency graph & cycles | Yes | Yes | Yes |
| Unused package detection | `package.json` | `requirements.txt`, `pyproject.toml` | `go.mod` |
| Call graph & complexity | Yes | Yes | Not yet |
| Framework detection | React, Next.js, Express, Vue | FastAPI, Flask, Django | Not yet |
| API route extraction | Express, Next.js | FastAPI, Flask | Not yet |

Other file types (`.rs`, `.java`, Markdown, JSON, YAML, etc.) are counted and viewable in the explorer, not parsed for graphs. See [docs/LANGUAGE_SCOPE.md](docs/LANGUAGE_SCOPE.md) for parser and import-resolution rules.

</details>

## Privacy & local storage

- **Read-only:** Project files are opened read-only and never edited, moved, or executed.
- **Exports stay external:** Saved reports, docs, and diagrams are blocked from writing inside the scanned project folder.
- **Incremental SQLite store:** Re-scans hash files with BLAKE3 and re-parse only changes. Results are stored locally in:
  - Windows: `%APPDATA%\BuildBuddy\buildbuddy.db`
  - macOS / Linux: `~/.local/share/BuildBuddy/buildbuddy.db`
- **Ignored paths:** Respects `.gitignore` and an optional `.buildbuddyignore` file, and skips `node_modules`, `.git`, `dist`, `build`, `target`, `.venv`, lock files, and files over 2 MB.

## Installing

Prebuilt installers and `SHA256SUMS.txt` are published on [GitHub Releases](https://github.com/ankitpandey1900/BuildBuddy/releases):

- **macOS (11+, Apple Silicon & Intel):** `.dmg`
- **Windows (10/11, 64-bit):** `.exe` (NSIS) or `.msi`
- **Linux (x86_64, requires WebKitGTK 4.1):** `.AppImage`, `.deb`, or `.rpm`

Installers are not code-signed or notarized yet. On Windows, SmartScreen requires choosing **More info** -> **Run anyway**; on macOS, allow the app in **System Settings -> Privacy & Security -> Open Anyway** (or clear quarantine with `xattr -dr com.apple.quarantine /Applications/BuildBuddy.app`).

## Building from source

Requires **Node.js 22+**, a **stable Rust toolchain**, and the [Tauri v2 system prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

On Ubuntu/Debian:

```bash
sudo apt-get update && sudo apt-get install -y \
  libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

Run in development:

```bash
git clone https://github.com/ankitpandey1900/BuildBuddy.git
cd BuildBuddy
npm ci
npm run tauri dev
```

Build installers or run the full check suite:

```bash
npx tsc --noEmit
npm test
npm run build
cargo test --workspace --locked
npm run tauri build
```

`npm run build` must run before `cargo test --workspace --locked` because `tauri::generate_context!()` checks that `dist/` exists at compile time. Release bundles are written under `target/release/bundle/`.

## Known limitations

- Installers are unsigned / unnotarized.
- Linux CI builds target `x86_64` only (build from source on ARM64).
- Monorepos resolve path aliases from the root `tsconfig.json` and Go packages from the root `go.mod`.
- Go analysis covers files, symbols, imports, cycles, and `go.mod` dependencies; call graphs, complexity, frameworks, routes, and database detection are not implemented for Go yet.

## Repository layout

```text
crates/buildbuddy-core/   Rust static analysis engine (scanner, tree-sitter, graphs, SQLite, docs)
src-tauri/                Tauri 2 desktop backend, file watcher, IPC commands
src/                      React 18 + TypeScript + Tailwind + CodeMirror/Mermaid UI
fixtures/                 Small sample repos used by integration tests
docs/                     Architecture, schema, design token, and language-scope specs
website/                  Static site HTML/CSS/JS and release screenshots
```

Built with Tauri 2, Rust (`rusqlite` + FTS5, `tree-sitter`), React 18, TypeScript, Tailwind CSS, Radix UI, TanStack Table/Virtual, CodeMirror 6, and Mermaid.

## Contributing

Bug reports with a small reproduction snippet are welcome, especially missed imports, wrong call edges, or noisy static findings. See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup and test commands, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

For security reports, see [SECURITY.md](SECURITY.md) rather than opening a public issue.

## License

MIT. Copyright (c) 2026 Ankit Pandey. See [LICENSE](LICENSE).
