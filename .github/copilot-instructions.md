# Copilot instructions

Full rules: `CLAUDE.md` and `docs/SESSION-PROTOCOL.md`. These are the ones that matter most for agent PRs.

- **Fixing a red PR or CI run:** check `origin/main` and the PR branch for a newer fix first. Work on that PR's branch,
  merged with latest main. Never branch from the failing commit. If another PR already targets the failure, stop.
- **e2e fixes:** never fix a failing Playwright test only by adding a wait or raising a timeout. Show that the element
  renders on that path (read the component's render condition) before waiting for it.
- **Import paths:** poe.ninja import is blocked (`NINJA_IMPORT_BLOCKED`); `?import=` does not produce a PoB code.
  Tests that need a character use the userscript hand-off (`character/#handoff`, localStorage `poe2-ninja-handoff`) or a
  PoB code (`#pob=`).
- **No weaker tests:** never lower a threshold, raise a budget, skip or quarantine a test to get green.
- **Generated and vendored files:** never edit `vendor/pob2/` or `packages/data/generated/`.
- **PR body:** describe this PR's diff. Never copy another PR's body. Fill in `.github/pull_request_template.md`.
- **Privacy:** no session URLs or personal details in commits, PRs, comments or code.
- Run `npm run gate` before opening a PR.
