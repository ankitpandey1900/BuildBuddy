**What this changes and why**

**How I checked it**
- [ ] `npx tsc --noEmit`
- [ ] `npm test`
- [ ] `npm run build` then `cargo test --workspace --locked`
- [ ] Looked at the change in the app (for UI changes, a screenshot below)

**Rules this respects** (see AGENTS.md)
- [ ] Analysis still works offline and doesn't run the project's code
- [ ] New results store their file, line and confidence
- [ ] New logic has a test

Closes #
