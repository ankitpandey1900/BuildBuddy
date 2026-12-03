# Contributing

BuildBuddy is open source and I'd love help: bug reports, noisy findings, new language support, UI fixes, all of it. This page gets you from clone to pull request.

## Set up

You need Node.js 22+, stable Rust, and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.

```bash
git clone https://github.com/ankitpandey1900/BuildBuddy.git
cd BuildBuddy
npm ci
npm run tauri dev
```

The first run compiles the Rust side, so give it a few minutes.

## Where to change what

```mermaid
flowchart TD
    Q{"What are you changing?"}
    Q -->|"How code is read or analysed"| Core["crates/buildbuddy-core/<br/>scanner, parser, graph, health, vuln, ..."]
    Q -->|"A new command the UI needs"| Cmd["src-tauri/src/commands/<br/>+ src/lib/tauri.ts + src/types/ipc.ts"]
    Q -->|"What a screen shows"| UI["src/components/&lt;screen&gt;/"]
    Q -->|"Colors, type, spacing"| Tokens["src/index.css + tailwind.config.ts<br/>(see docs/DESIGN_TOKENS.md)"]
    Q -->|"Generated documents"| Docs["crates/buildbuddy-core/src/docs/"]
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) walks through the whole pipeline with diagrams. Read it before a big change.

## The rules

These are non-negotiable, and reviews check them (the full list is in [AGENTS.md](AGENTS.md)):

- **Analysis works offline and without AI.** No network calls in `buildbuddy-core`.
- **Never run or modify the analysed project.** Read files, nothing else. No spawning `git`, `npm` or anything.
- **Every result has a source.** New symbols, edges, routes or findings store the file, line range and a confidence label. If you can't point at the line, label it `inferred` and say why.
- **No made-up text.** Generated docs and UI copy describe what the index contains, nothing more.
- **New logic ships with a test.** Small fixture files under `fixtures/` are welcome.

## Before you open a PR

Run what CI runs:

```bash
npx tsc --noEmit
npm test
npm run build
cargo test --workspace --locked
```

`npm run build` has to come before `cargo test`, because the desktop crate embeds `dist/` at compile time.

For UI changes, add a before/after screenshot in both light and dark mode.

## Reporting a problem

The bug template asks for this, but the most useful things are:

- your OS and BuildBuddy version (bottom right of the status bar)
- the smallest file or folder that shows the problem
- for a wrong finding or edge: its confidence label and the file and line it points at

Security issues go through [SECURITY.md](SECURITY.md), not public issues. Everyone here follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Releases

Only maintainers tag releases. The steps, and how auto-update is signed, are in [docs/RELEASING.md](docs/RELEASING.md).
