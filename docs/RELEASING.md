# Releasing a new version

This is how I ship a release, and how auto-update keeps installed copies current. It's written so anyone with push access can do it.

## How the pieces fit

```mermaid
flowchart LR
    A["Bump version<br/>(4 files)"] --> B["Push to main"]
    B --> C["Push tag vX.Y.Z"]
    C --> D["GitHub Actions<br/>release.yml"]
    D --> E["Build on macOS,<br/>Windows, Linux"]
    E --> F["Sign update bundles<br/>with the private key"]
    F --> G["GitHub Release<br/>installers + latest.json"]
    G --> H["Installed apps find it<br/>on next launch"]
```

## One-time setup: the signing key

Auto-update only installs bundles signed with BuildBuddy's private key. The matching public key is already in `src-tauri/tauri.conf.json` under `plugins.updater.pubkey`.

The private key lives in `buildbuddy.key` in my local checkout. It's git-ignored and must never be committed. CI reads it from two repository secrets:

| Secret | Value |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | The full contents of `buildbuddy.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The key's password. The current key has none, so don't create this secret (GitHub won't store an empty value). |

Add them under **GitHub → Settings → Secrets and variables → Actions**. Without them the release build fails at the signing step instead of publishing unsigned updates, which is what we want.

If the key is ever lost or leaked: generate a new pair (`npx tauri signer generate -w buildbuddy.key`), put the new public key in `tauri.conf.json`, update both secrets, and release. Copies installed before that point can't verify the new key, so those users need to download the next version manually once.

## Cutting a release

First pick the number. Versions read `major.minor.fix`, counted from the last tag (`git tag`):

| What changed since the last release | Next version after 1.1.0 |
|---|---|
| Only bug fixes, nothing new to learn | 1.1.1 (then 1.1.2, ...) |
| Any new feature, screen, rule or export | 1.2.0 (the last number goes back to 0) |
| Saved projects or export formats stop working with the old version | 2.0.0 |

Don't skip numbers, and never reuse one that already has a tag. The changelog entry says which kind it is ("fix release", "feature release").

1. **Bump the version in all four places** (they must match):
   - `package.json`
   - `src-tauri/tauri.conf.json`
   - `src-tauri/Cargo.toml`
   - `crates/buildbuddy-core/Cargo.toml`

   Then run `cargo check` once so `Cargo.lock` picks up the new version.

2. **Update the notes**: `CHANGELOG.md`, `website/changelog.html`, and the version in the README download links.

3. **Run the checks** CI will run anyway:

   ```bash
   npx tsc --noEmit
   npm test
   npm run build
   cargo test --workspace --locked
   ```

4. **Commit, push and tag:**

   ```bash
   git commit -am "release: vX.Y.Z"
   git push origin main
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

The tag starts `.github/workflows/release.yml`. When it finishes, the release has the installers for each platform, `SHA256SUMS.txt`, and `latest.json`. That last file is what installed apps read.

## What users see

A few seconds after launch, the app fetches `releases/latest/download/latest.json`. If the version there is newer, a small panel offers **Install and restart**. It downloads, checks the signature, installs and relaunches. If the user is offline or dismisses it, nothing happens until the next launch.

The check is skipped in `npm run tauri dev`, so local development never prompts.

## If something goes wrong

- **Build fails at signing:** the secrets are missing or the password doesn't match the key.
- **Users don't get the update:** check that `latest.json` is attached to the release and that the release is not marked as a draft or pre-release. "Latest" only points at full releases.
- **"Signature mismatch" in the app:** the bundle was signed with a different key than the one in that user's installed `tauri.conf.json`.
