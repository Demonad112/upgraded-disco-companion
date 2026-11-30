# CLAUDE.md

npm workspaces (`packages/*`, `apps/*`), Node >=22, TS strict. `packages/core` is pure (no I/O, `fetch` injected). `packages/data/generated/` is generated (`npm run build:<name> -w @poe2/data`, `packages/data/PROVENANCE.md`). `services/ninja-proxy` is not a workspace (own `package.json`, tested separately). Never edit `vendor/pob2/`; `tools/pob2/`: skill `pob2-oracle`.

## Commands

- `npm run gate` before a PR (runs only the checks the changed paths need). `npm run check:all` = every CI suite except build, e2e, Lighthouse.
- `npm run typecheck` builds `@poe2/core` first; the web app resolves core to built `dist/`, so build core before `tsc` in an app on a fresh checkout.
- Core coverage: `npm run test:coverage -w @poe2/core` (90% statements / 75% branches). e2e: `npm run e2e -w @poe2/web` against `apps/web/out` (build first), or `E2E_BASE_URL=<preview>`.
- Core goldens (`packages/core/test/golden/`): review the diff, `npx vitest run -u` in `packages/core`, commit the `*.expected.json` with the cause (the "golden diff", HG1-1).
- Screenshots (UI work or when asked): `node scripts/screenshot.mjs [baseUrl] [outDir]` to the scratchpad, never git; offline: `node scripts/mock-proxy.mjs [port]`.

## Architecture

- One analysis implementation: `apps/web` imports `@poe2/core`. Web state is client-side (`localStorage`); reference content is hand-edited in `apps/web/src/data/`.
- **The PoB2 code is the source of truth.** Numbers decoded from a pasted code are correct and shown as read (provenance `pob-export`). Numbers it doesn't carry come from PoB's engine when it answered ("PoB calc", `pob-calc`), else the text mini-calc, labelled "≈ est." (`estimate`), or are shown as missing with a reason. Computed values only measure error and calibrate. Never call a code "stale" because another number differs.
- Headless PoB2 (`vendor/pob2`, `docs/POB2-SYNC.md`) is a CI guard that must reproduce the reference code (`packages/core/test/reference/`). It also runs as a browser WebAssembly engine first (`apps/web/src/lib/pobEngineBrowser.ts`, release pinned in `apps/web/pob-calc.lock.json`) and on a server fallback (`services/pob-engine`, container, not a workspace; `packages/core/src/pob/engine.ts`). Both add only what a code does not carry (every non-main skill group's damage, damage splits), provenance `pob-calc`, label "PoB calc". Still no `pob-sim`. Owner decisions and dates: `docs/HISTORY.md`.
- Two import boxes: poe.ninja code (baseline `docs/POB-NINJA-CONFIG.md`) and PoB2 code (same baseline by default, toggle for own/no config). poe.ninja import stays dormant (`NINJA_IMPORT_BLOCKED`). `PobSnapshot` is the core model; `buildCharacterOutline` (`packages/core/src/outline/`) sorts it into poe.ninja's sections. Intent `docs/intent/simple-code-analysis.md`; V1 plan done (`docs/HISTORY.md`).

## Pointers (read only when the task needs them)

- Reference build: `packages/core/test/reference/{ninja-default,pob2-own}/decoded.md`, never decode a code again (skill `reference-build`).
- Web app, data flow, proxy, `basePath`, design rules (owner only), Cloudflare Pages: `apps/web/CLAUDE.md`.
- Session steps, Needs-owner kinds, owner queue, handoff prompts: `docs/SESSION-PROTOCOL.md`. Copy voice: `docs/COPY.md`. Perf budgets: skill `perf-budget`. Dependency bumps: `docs/DEPENDENCY-BUMPS.md`.
- Cloud sessions: the environment setup script runs `npm ci` and builds core; if `packages/core/dist` is missing, run `npm ci && npm run build -w @poe2/core`. Don't run `playwright install`. `.claude/settings.json` denies Edit/Write on generated files, oracle files and lockfiles and asks before edits to thresholds, budgets and guard files; never change them without the owner's OK (shell writes bypass the rules).

## Rules

- "Plan" means stop after the plan. "Fix"/"remove" means do it now. Record owner decisions in their words ("not yet" is deferred, not never).
- Never lower a threshold, raise a budget, skip a test or amend a pushed commit to get green without the owner's OK. Red-then-green; no weaker tests.
- Open questions: answer them yourself with the recommended answer first, act, state answer and reason. Exceptions are Needs-owner kinds (design rules, CI/branch protection, data/dependencies, `packages/*` policy, weaker tests, branch deletion): add an Owner queue row with a recommended answer (`docs/SESSION-PROTOCOL.md`). Blocked on one 3 times: stop and ask.
- Privacy: never put a Claude session URL (`claude.ai/code/session_…`) or personal details (anything beyond the GitHub username or an email) in commits, trailers, PRs, comments, code, docs or any public place. Use the tooling's trailers and footer minus the session line. Also set globally in `~/.claude/CLAUDE.md`.
- Data shape change: grep `apps/web/e2e` for the old path and update specs in the same commit.
- Context: batch independent tool calls; grep before reading; read whole files only to edit them; query `packages/data/generated/**` and big fixtures with `node -e`; cap listings, never errors or failing tests. Hand off at a task boundary.
- End with a closeout: each item done, partial or not done, with evidence, and what is pending (CI, browser, real data).
