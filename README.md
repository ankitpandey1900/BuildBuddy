<p align="center">
  <img src="./website/assets/icon.png" width="120" alt="BuildBuddy Logo" />
</p>

<h1 align="center">BuildBuddy</h1>

<p align="center">
  <strong>Offline codebase mapping and static analysis for desktop</strong><br />
  Scan a local repository into files, symbols, call graphs, API routes, database tables, and static findings in a local SQLite database.
</p>

<p align="center">
  <a href="https://github.com/ankitpandey1900/BuildBuddy/releases/latest"><img src="https://img.shields.io/badge/release-v1.0.3-0f172a?style=flat-square&logo=github" alt="Latest Release" /></a>
  <a href="https://buildbuddy-website.vercel.app/"><img src="https://img.shields.io/badge/website-buildbuddy--website.vercel.app-4F46E5?style=flat-square&logo=googlechrome&logoColor=white" alt="Website" /></a>
  <img src="https://img.shields.io/badge/platforms-Windows_%7C_macOS_%7C_Linux-0284C7?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/built_with-Rust_2021_%2B_Tauri_2-DEA584?style=flat-square&logo=rust" alt="Rust and Tauri 2" />
  <img src="https://img.shields.io/badge/frontend-React_18_%2B_Vite-61DAFB?style=flat-square&logo=react" alt="React and Vite" />
  <img src="https://img.shields.io/badge/telemetry-zero_%2F_offline-10B981?style=flat-square" alt="Offline and Zero Telemetry" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-64748B?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="https://buildbuddy-website.vercel.app/"><strong>Download Page (All Platforms)</strong></a> &nbsp;·&nbsp;
  <a href="https://github.com/ankitpandey1900/BuildBuddy/releases/latest/download/BuildBuddy_1.0.3_x64-setup.exe"><strong>Windows (.exe)</strong></a> &nbsp;·&nbsp;
  <a href="https://github.com/ankitpandey1900/BuildBuddy/releases/latest/download/BuildBuddy_1.0.3_universal.dmg"><strong>macOS (.dmg)</strong></a> &nbsp;·&nbsp;
  <a href="https://github.com/ankitpandey1900/BuildBuddy/releases/latest/download/BuildBuddy_1.0.3_amd64.AppImage"><strong>Linux (.AppImage)</strong></a>
</p>

<p align="center">
  <sub>Windows <code>.msi</code>, Linux <code>.deb</code> / <code>.rpm</code> packages, and <code>SHA256SUMS.txt</code> are on the <a href="https://github.com/ankitpandey1900/BuildBuddy/releases/latest">releases page</a> and <a href="https://buildbuddy-website.vercel.app/">buildbuddy-website.vercel.app</a>.</sub>
</p>

---

<p align="center">
  <img src="./website/assets/screens/overview.webp" width="900" alt="BuildBuddy Overview Screen" />
</p>

---

## Why I Built This

Stepping into an unfamiliar codebase (or cleaning up generated code) usually leaves two slow options: read files one by one until a mental map sticks, or send source code to a remote tool that mixes inferred guesses with actual references.

BuildBuddy sits in between as a deterministic local index:

- **Tree-sitter + SQLite, no LLM:** Files are parsed offline and stored locally in SQLite (`buildbuddy.db`) with FTS5 full-text search. Running the same scan on unchanged code produces the same index.
- **Evidence and confidence on every result:** Edges, routes, and findings carry the source file, line number, and a confidence tag (`confirmed`, `static`, `inferred`, or `unknown`) so heuristic matches stay visibly distinct from direct syntax matches.
- **Incremental re-scans:** Subsequent scans hash files with BLAKE3 and only re-parse files whose contents changed.
- **Read-only by design:** BuildBuddy opens files read-only, never executes project scripts or package managers, and blocks exports from writing inside the repository being scanned.

Here's what happens when you open a folder:

```mermaid
flowchart LR
    A["Your project folder"] -->|"read-only"| B["Scan + hash<br/>(skip unchanged files)"]
    B --> C["Parse with Tree-sitter"]
    C --> D["Link imports, calls,<br/>routes, tables"]
    D --> E["Run checks<br/>security, dead code, dependencies"]
    E --> F[("Local SQLite index")]
    F --> G["Screens, diagrams,<br/>docs, exports"]
```

Nothing in that chain leaves your machine. The only network call the app makes is checking GitHub for a newer version of itself.

---

## Inside the App

### 1. Architecture & Mermaid Diagrams
Generates Mermaid views across `System Flow & Layers`, modules, file dependencies, classes, calls, and database tables. Diagrams support `TD`/`LR` switching, zooming, inspecting node evidence, and exporting to `.mmd`, `.svg`, or `.png`.

<p align="center">
  <img src="./website/assets/screens/architecture.webp" width="880" alt="BuildBuddy Architecture Mermaid View" />
</p>

---

### 2. Dependencies & Import Cycles
Resolves internal file imports (including `tsconfig.json` path aliases, Python dotted imports, and `go.mod` packages) alongside external manifest dependencies, flagging import cycles and declared packages that are never imported.


---

### 3. Explorer & File Inspector
Open any file to read it with an outline. The inspector explains it in plain words: what kind of file it is, what its own header comment says, what it defines (with doc comments), what it does (network, file and database calls, routes), who imports it and what it uses.

<p align="center">
  <img src="./website/assets/screens/explorer.webp" width="880" alt="BuildBuddy Explorer with the file inspector" />
</p>

---

### 4. Code Intelligence & Call Graph
Lists every extracted function, class, method, interface, type, and constant with line numbers, cyclomatic complexity, caller/callee counts, and quick filtering (`/` to search, `Ctrl+K` command palette). Double-clicking any row opens the file viewer at that line.

<p align="center">
  <img src="./website/assets/screens/intel.webp" width="880" alt="BuildBuddy Code Intelligence View" />
</p>

---

### 5. APIs & Database Schemas
Extracts server routes (`Express`, `Next.js` App & Pages Router, `FastAPI`, `Flask`), matches frontend `fetch`/`axios`/`useSWR` calls where possible, and parses tables and relations from `.sql` (`CREATE TABLE`) and `.prisma` schemas.

<p align="center">
  <img src="./website/assets/screens/apis.webp" width="880" alt="BuildBuddy API Routes View" />
</p>

---

### 6. Security, Code Health & Exports
Runs static checks for hardcoded credentials (21 provider token formats plus JWTs), `.env` files git would commit, SQL built from strings, shell commands built at runtime, unsafe deserialization, weak password hashing, predictable randomness for secrets, `eval`/`new Function`, unsafe HTML sinks and disabled TLS verification. Each finding carries its CWE id and fix advice for that exact rule.

Code health covers complex functions (cyclomatic and cognitive), import cycles, unused packages and exports, unreachable statements, and files no entry point reaches.

There's also an offline dependency vulnerability check: point Project settings at a folder of OSV advisories (extracted from osv.dev) and BuildBuddy matches your lockfiles against it. Findings can be dismissed per project or exported to CSV, SARIF (for GitHub code scanning), single-file HTML reports, and editable Markdown design docs.

<p align="center">
  <img src="./website/assets/screens/security.webp" width="880" alt="BuildBuddy Security and Code Health View" />
</p>

---

## Language Support

| Capability | TypeScript / JavaScript | Python | Go |
| :--- | :---: | :---: | :---: |
| Symbols, imports & exports | Yes | Yes | Yes |
| Dependency graph & import cycles | Yes | Yes | Yes |
| Unused package detection | `package.json` | `requirements.txt`, `pyproject.toml` | `go.mod` |
| Call graph & complexity (cyclomatic + cognitive) | Yes | Yes | Not yet |
| Lockfile vulnerability check | npm, Yarn | Poetry, uv, Pipfile, pinned requirements | `go.sum` |
| Framework detection | React, Next.js, Express, Vue | FastAPI, Flask, Django | Not yet |
| API route extraction | Express, Next.js | FastAPI, Flask | Not yet |

Other file extensions (`.rs`, `.java`, Markdown, JSON, YAML, `.sql`, `.prisma`, etc.) are counted and viewable in Explorer; database parsing reads `.sql` and `.prisma` files across any repository. Full parser and import rules are in [docs/LANGUAGE_SCOPE.md](docs/LANGUAGE_SCOPE.md).

---

## Privacy, Storage & Install Notes

1. **Read-only access:** Source files are opened read-only. Scripts, compilers, and package managers inside your project are never run.
2. **Symlink & export confinement:** Directory symlinks and symlinks pointing outside the scanned root are skipped; diagram, doc, HTML, and CSV exports cannot write inside the scanned directory.
3. **Local SQLite storage:** Indexes are saved in `%APPDATA%\BuildBuddy\buildbuddy.db` on Windows and `~/.local/share/BuildBuddy/buildbuddy.db` on macOS and Linux. Removing a project from the welcome list deletes its rows.
4. **Ignore rules:** Follows `.gitignore` and an optional `.buildbuddyignore` file, and skips `node_modules`, `.git`, `dist`, `build`, `target`, `.venv`, lock files, and files over 2 MB.
5. **Automatic updates:** Once installed, BuildBuddy checks GitHub Releases on launch and offers to update itself. Updates are signed and the app refuses any bundle that doesn't match its key, so you only need to download an installer once.
6. **Unsigned installers:** Release binaries are not code-signed or notarized yet. Verify downloads against `SHA256SUMS.txt` on the release page; on Windows choose **More info -> Run anyway**, and on macOS allow the app in **System Settings -> Privacy & Security -> Open Anyway** (`xattr -dr com.apple.quarantine /Applications/BuildBuddy.app` if flagged).

Details on path validation, CSP, and vulnerability reporting are in [SECURITY.md](SECURITY.md).

---

## Known Limitations

- Installers are unsigned / unnotarized.
- Linux CI builds target `x86_64` only (build from source on ARM64).
- Monorepos resolve path aliases from the root `tsconfig.json` and Go imports from the root `go.mod`.
- Go analysis covers files, symbols, imports, cycles, and `go.mod` packages; call graphs, complexity, frameworks, routes, and database detection are not implemented for Go yet.

---

## Tech Stack

- **Desktop Shell:** [Tauri 2](https://v2.tauri.app/) (Rust backend, strict local CSP, native dialogs)
- **Analysis Engine (`buildbuddy-core`):** Rust 2021, `tree-sitter` (TypeScript/TSX, Python, Go), `rusqlite` + FTS5, `blake3`, `rayon`, `ignore`, `walkdir`
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Radix UI, TanStack Table/Virtual, CodeMirror 6, Mermaid
- **Testing:** Vitest, React Testing Library, `cargo test --workspace --locked`

---

## Getting Started (Developers)

### Prerequisites

1. **Node.js 22+** and **npm**
2. **Stable Rust & Cargo** via [rustup.rs](https://rustup.rs/)
3. **Tauri v2 system prerequisites** for your OS ([Tauri guide](https://v2.tauri.app/start/prerequisites/)):
   - **Windows:** Visual Studio C++ Build Tools + WebView2
   - **macOS:** `xcode-select --install`
   - **Ubuntu / Debian:**
     ```bash
     sudo apt-get update && sudo apt-get install -y \
       libwebkit2gtk-4.1-dev build-essential curl wget file \
       libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
     ```

### Local Development & Checks

```bash
git clone https://github.com/ankitpandey1900/BuildBuddy.git
cd BuildBuddy

npm ci
npm run tauri dev
```

Verification and release bundle build:

```bash
npx tsc --noEmit
npm test
npm run build
cargo test --workspace --locked
npm run tauri build
```

`npm run build` must run before `cargo test --workspace --locked` so `dist/` exists for `tauri::generate_context!()`. Built installers are placed in `target/release/bundle/`.

---

## Documentation & Repository Layout

```text
crates/buildbuddy-core/   Offline Rust analysis library (scanner, tree-sitter, graphs, SQLite, docs)
src-tauri/                Tauri 2 desktop backend, file watcher, IPC commands
src/                      React 18 + TypeScript + Tailwind frontend views and hooks
fixtures/                 Small sample repos used by integration tests
docs/                     Internal specifications and design notes
website/                  Static website pages and screenshots
```

- [How BuildBuddy is put together](docs/ARCHITECTURE.md)
- [Releasing and auto-update](docs/RELEASING.md)
- [Changelog](CHANGELOG.md)
- [Data Model](docs/DATA_MODEL.md)
- [Language Scope](docs/LANGUAGE_SCOPE.md)
- [Design Tokens](docs/DESIGN_TOKENS.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Security Details](SECURITY.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)

---

## Author

**Ankit Pandey**

[BuildBuddy Website](https://buildbuddy-website.vercel.app/) · [GitHub Profile](https://github.com/ankitpandey1900) · [Portfolio](https://ankitpandey19.vercel.app/) · [ankit1pandey11@gmail.com](mailto:ankit1pandey11@gmail.com)

---

## License

MIT License. Copyright (c) 2026 Ankit Pandey. See [LICENSE](LICENSE).
