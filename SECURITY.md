# BuildBuddy Security Details

BuildBuddy is an offline desktop app for inspecting local repositories. It is built so opening an untrusted repository does not run project code or modify files inside that repository.

## Security guarantees

- **No code execution:** Analysis runs through Tree-sitter parsers and static AST/pattern rules. It never executes package managers, build scripts, interpreters, or test runners in the opened repository.
- **Read-only access & symlink confinement:** File reads in [`explorer.rs`](src-tauri/src/commands/explorer.rs) canonicalize paths, enforce containment within the project root, open files read-only, and cap reads at 10 MB. Directory traversal in [`walker.rs`](crates/buildbuddy-core/src/scanner/walker.rs) ignores directory symlinks and symlinks pointing outside the canonical root or to ignored paths.
- **Export path validation:** [`export.rs`](crates/buildbuddy-core/src/diagram/export.rs) resolves ancestor symlinks and `..` segments, rejects target symlinks, and blocks diagram and document exports inside the analyzed project root.
- **Window CSP & minimal Tauri capabilities:** [tauri.conf.json](src-tauri/tauri.conf.json) restricts scripts, objects, and connections to `'self'` and local Tauri IPC. [default.json](src-tauri/capabilities/default.json) grants only `core:default`, `dialog:default`, and `dialog:allow-open`.
- **Credential redaction:** When [`secrets.rs`](crates/buildbuddy-core/src/health/secrets.rs) flags a secret or key pattern, the matched literal is replaced with `"Sensitive value redacted"` instead of storing raw secrets in SQLite.
- **Offline persistence:** Results stay in a local SQLite database (`%APPDATA%\BuildBuddy\buildbuddy.db` on Windows, `~/.local/share/BuildBuddy/buildbuddy.db` on macOS and Linux). Analysis sends no network traffic or telemetry.

## Release binaries & verification

Prebuilt installers are currently unsigned and unnotarized. Verify downloaded archives against `SHA256SUMS.txt` attached to each [GitHub Release](https://github.com/ankitpandey1900/BuildBuddy/releases) before running them.

## Supported versions

| Version | Supported |
| --- | --- |
| `1.0.x` | Yes |
| `< 1.0` | No |

## Reporting a vulnerability

Do not post security vulnerabilities, path-traversal bypasses, or XSS/injection issues in public GitHub issues.

- Preferred: open a private report via [GitHub Security Advisories](https://github.com/ankitpandey1900/BuildBuddy/security/advisories/new).
- Alternative: email `ankit1pandey11@gmail.com` with your OS, BuildBuddy version, and reproduction steps.
