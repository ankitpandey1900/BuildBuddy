# Contributing

Issues and pull requests are welcome.

## Local setup

Requires Node.js 22+, a stable Rust toolchain, and the [Tauri v2 system prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.

```bash
npm ci
npm run tauri dev
```

## Checks before opening a PR

Run the same checks configured in [CI](.github/workflows/ci.yml):

```bash
npx tsc --noEmit
npm test
npm run build
cargo test --workspace --locked
```

`npm run build` must run before `cargo test --workspace --locked` so `dist/` is present for `tauri::generate_context!()`.

## Repository boundaries

- `crates/buildbuddy-core/`: offline scanner, Tree-sitter parsers, import/call graphs, static checks, SQLite storage, and document/diagram generators. Keep core analysis decoupled from UI state and offline (no network calls, no executing analyzed files).
- `src-tauri/`: Tauri IPC commands, filesystem watcher, and window/CSP configuration.
- `src/`: React UI views, state hooks under `src/stores/`, and TypeScript IPC types.

## Reporting issues

For bugs or noisy static findings, include:

- OS and BuildBuddy version
- The smallest file snippet or directory structure that triggers the issue
- Whether an edge or finding is labeled `confirmed`, `static`, `inferred`, or `unknown`

Do not open public issues for security vulnerabilities; see [SECURITY.md](SECURITY.md). Participation follows [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
