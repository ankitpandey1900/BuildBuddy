# Changelog

Every release, newest first. The same notes are on the [website changelog](https://buildbuddy-website.vercel.app/changelog.html).

Each release raises the last number by one (1.0.1, 1.0.2, 1.0.3, 1.0.4). The label on each entry says whether it only fixes things or adds features. 2.0.0 is kept for a change that breaks saved projects or exports.

## 1.0.4, fix release (4 December 2026)

- The macOS app, installer and Dock now show the BuildBuddy icon. Earlier Mac builds used an old placeholder icon.

## 1.0.3, feature release (3 December 2026)

A redesign of every screen, a much deeper security pass, and automatic updates.

**Updates**
- BuildBuddy now updates itself. A few seconds after launch it checks GitHub Releases and offers **Install and restart** when a new version is out. Updates are signed; the app refuses anything that isn't.

**Redesign**
- New look across the app: one accent color, plainer type, fewer boxes. Light and dark themes.
- Rebuilt Overview: languages, frameworks, entry points, structure and recent changes on one calm page.
- The file inspector now explains a file in plain words: what kind of file it is, its own header comment, what it defines (with doc comments), what it does, who uses it and what it uses.
- Architecture diagrams are capped to the most connected nodes so they stay readable. System Flow is four boxes instead of twenty.
- App zoom: Ctrl/Cmd `+`, `-`, `0`, or the control in the status bar.

**Security and code health**
- Offline dependency vulnerability check: lockfiles (npm, Yarn, Cargo, Poetry, uv, Pipfile, Go, pinned requirements) are matched against an OSV advisory folder you choose in Project settings.
- Recognises 21 provider token formats (OpenAI, Anthropic, Google, GitLab, npm and more) and hardcoded JWTs.
- Flags `.env` files that git would commit (file names only, contents are never read).
- New rules: SQL built from strings, shell commands built at runtime, unsafe deserialization, fast hashes for passwords, non-cryptographic randomness for secrets, Go and Rust TLS verification turned off.
- Every finding carries its CWE id. Fix advice is now specific to each rule.
- Export findings as SARIF 2.1.0 for GitHub code scanning.
- Files that no entry point or route reaches are reported (as inferred).

**Accuracy fixes**
- The unreachable-code rule no longer flags every Python function that ends in `return`.
- "Missing error handling" is no longer counted as dead code.
- Code Intel uses your project's complexity threshold everywhere, adds a cognitive complexity score, and no longer counts `obj.run()` as a call to your own `run()`.
- Generated design documents no longer contain invented details (ports, OAuth, ORMs, request lifecycles). Every diagram is built from detected data.
- Document sections are marked out of date when a file they cite changes.
- JSDoc comments are now read for TypeScript and JavaScript.

## 1.0.2, fix release (1 December 2026)

- Faster removal of large scanned projects; no more lock timeouts.
- Cancellation checks across cross-file call resolution.
- Welcome screen: no overlapping clicks while a project is being removed; sample repository shortcuts removed.

## 1.0.1, fix release (1 December 2026)

- Fixed "database is locked" when removing a recent project.
- Cancelling a scan or closing a project now stops parsing, saving and folder watching before data is removed.
- Download buttons point straight at the published release files.

## 1.0.0, first release (29 November 2026)

The first public release: offline parsing of TypeScript, JavaScript, Python and Go with Tree-sitter, import and call graphs, framework and route detection, database schemas, static security checks, generated design documents, and exports. Every result carries its file, line and confidence label.
