# BuildBuddy Security Details

How BuildBuddy isolates opened repositories and handles local data.

---

## Content Security Policy & Capabilities

The desktop window runs under the CSP configured in [`src-tauri/tauri.conf.json`](src-tauri/tauri.conf.json):

```text
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self' data:;
connect-src 'self' ipc: http://ipc.localhost;
object-src 'none';
base-uri 'self'
```

- **No remote scripts or CDNs:** All frontend code runs from the local bundle in `dist/`.
- **Minimal Tauri permissions:** [`src-tauri/capabilities/default.json`](src-tauri/capabilities/default.json) enables only `core:default`, `dialog:default`, and `dialog:allow-open`.
- **No child-process execution of project code:** Analysis never executes package managers, compilers, test runners, or scripts inside the opened repository.

---

## Filesystem & Export Boundaries

### 1. Read-Only Traversal (`walker.rs`)
During directory scanning ([`crates/buildbuddy-core/src/scanner/walker.rs`](crates/buildbuddy-core/src/scanner/walker.rs)), BuildBuddy uses `WalkDir::new(root_path).follow_links(false)` and validates any symlink entry before recording it:

- Symlinks resolving outside `canonical_root` are skipped.
- Directory symlinks are not traversed.
- Symlinks pointing to ignored paths or failing canonicalization are skipped.

### 2. Canonical Root Confinement (`explorer.rs`)
When viewing file contents ([`src-tauri/src/commands/explorer.rs`](src-tauri/src/commands/explorer.rs)), the backend canonicalizes both the project root and requested path before opening the file read-only (capped at 10 MB):

```rust
if !canonical_target.starts_with(&canonical_root) {
    return Err("Security violation: path traversal outside project root is forbidden".to_string());
}
```

### 3. Export Confinement (`export.rs`)
Diagram and document exports ([`crates/buildbuddy-core/src/diagram/export.rs`](crates/buildbuddy-core/src/diagram/export.rs)) normalize lexical `..` segments, reject target symlinks (including dangling symlinks), canonicalize the deepest existing parent directory, and refuse to write inside the analyzed project root.

---

## Local Data & Credential Redaction

- **Credential redaction:** When [`crates/buildbuddy-core/src/health/secrets.rs`](crates/buildbuddy-core/src/health/secrets.rs) detects secret prefixes or credential assignments, the matched literal is replaced with `"Sensitive value redacted"` instead of storing raw secrets in SQLite.
- **Offline SQLite persistence:** Indexes and project settings are saved locally in `%APPDATA%\BuildBuddy\buildbuddy.db` (Windows) or `~/.local/share/BuildBuddy/buildbuddy.db` (macOS and Linux). Analysis sends no outbound requests or telemetry.

---

## Release Verification

Prebuilt installers are currently unsigned and unnotarized. Verify downloaded installers against `SHA256SUMS.txt` on the matching [GitHub Release](https://github.com/ankitpandey1900/BuildBuddy/releases).

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `1.0.x` | Yes |
| `< 1.0` | No |

## Responsible Disclosure

Do not report path-traversal bypasses, XSS/injection bugs, or security issues in public GitHub issues.

- Preferred: submit a private report via [GitHub Security Advisories](https://github.com/ankitpandey1900/BuildBuddy/security/advisories/new).
- Direct email: `ankit1pandey11@gmail.com` with your OS, BuildBuddy version, and reproduction steps.
