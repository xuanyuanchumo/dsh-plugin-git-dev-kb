# dsh-plugin-git-dev-kb

Team Git/GitHub engineering-convention knowledge base + read-only pre-checks + optional commit gate + read-only client panel. A DSH (DeepSeek Harness / Cordis) content plugin: **offline core, zero runtime dependencies, traceable**.

## Capabilities

- `gitkb_repo_scan`: read-only detection of repo flow and target branch; injects repo context once per session via `agent.inject` (toggleable).
- `gitkb_search`: three-way fusion retrieval (context filters / offline semantic groups / BM25 plus title/tag/intent coverage) with applicability, confidence, relevance and `[kb:id@version]` provenance; filters are enum-validated (`flow/stage/ci_platform/tool/authority`, invalid keys/values return actionable errors), and low-relevance noise queries return empty `hits` with query suggestions instead of unrelated fallback entries.
- `gitkb_read`: read a full entry by id or relPath (with a line window); searches return snippets, this reads the whole rule, and out-of-tree paths are rejected.
- `gitkb_check`: pre-checks for commit / branch / pr / workflow / secret / .gitattributes / CODEOWNERS / package.json / .npmrc, with diff-level `autofix` suggestions for mechanically fixable findings (suggestions only, never writes); results persisted as session events.
- `gitkb_audit`: repo-wide hygiene audit (EOL policy, owners, CI, license, changelog, package.json pack hygiene and .npmrc security) with a 0–100 score; `background:true` runs via host `ctx.jobs`, falling back to synchronous execution when unavailable.
- `gitkb_template`: nine templates (commit / PR / CODEOWNERS / CI / release notes / dependency update / release CI / PR labeler / dependency check).
- `gitkb_generate`: turn the current change set into a commit message (with runnable split commands when too mixed), a four-section PR description, or a workflow skeleton; output is **validated before it is returned** and blocked when an error-level rule fails.
- `gitkb_feedback`: record recall misses / outdated content / wrong rules as durable session events.
- Client panel (since 0.16.0, FR-DSH-12; interaction enhancements in 0.17.0, accessibility and error states in 0.18.0): a DSH left-sidebar entry plus a main panel with three tabs — **Project KB** (stats, 220 ms debounced search, authority filter, entry cards and raw Markdown detail, ARIA live result count), **Feedback & Observability** (local feedback summary + observability stats), **GitHub repo info** (anonymous read-only public metadata: stars/forks/issues/releases/recent commits, degrading to an offline state when unreachable, localized partial/archived/refresh-failure states with retry; outbound calls stream with a hard byte cap, reject 3xx redirects and back off for 30 s after failure). Uses `ctx.locale` zh/en, host-managed styles via `meta.stylesheets` (HMR/unmount safe), responsive light/dark UI, HTTPS-only whitelisted external links and React-node-only Markdown rendering; the host exposes read-only `GET /api/git-dev-kb/{overview,kb/search,kb/entry,github}` via `webServer` (loopback + same-origin + token-bucket rate limit + security headers); `ui.enabled` / `ui.github` / `ui.repo` are configurable and `ui.github=false` makes zero outbound calls.
- 41 knowledge entries (commit, history, local hooks, branch naming, rulesets, PR, review, merge queue, CI, supply chain, dependency updates, pnpm reproducible installs, pnpm supply-chain security, release, npm trusted publishing, tag-driven release pipeline, npm package hygiene, .npmrc hardening, Git SSH credential governance, Git config scopes, DSH marketplace listing, GitHub source install, line endings, ignore, large files, anti-patterns, code boundaries, DSH client panel, web accessibility, outbound fetch hardening); each entry marks its basis with `authority` (`official`, `practice`, or `mixed`), and official/mixed entries carry official `sources` URLs, plus scenario navigation (`kb/meta/topics.md`), a generated entry index (`kb/INDEX.md`), a coverage report (`kb/COVERAGE.md`) and a rule-to-facility consistency graph (`kb/RULE-GRAPH.md`). `engineering/code-boundaries` is explicitly marked `practice`: a 400-line hard cap (300-line warning) enforced by `npm run boundaries:check` (wired into `verify`; only the generated `lib/client.js` with its builder marker is precisely exempt); `engineering/dsh-client-panel` is `official`, summarizing DSH official docs on client panels, slots, managed styles and read-only routes; `engineering/web-accessibility` (`official`) covers WAI-ARIA APG tabs, keyboard/focus and live-region announcements; `security/outbound-fetch-hardening` (`mixed`) covers allowlists, streamed byte caps and failure backoff for plugin outbound requests; `release/github-source-install` (`mixed`) covers GitHub source installs over SSH port 443, Git `insteadOf` rewrites, host-key fingerprints and pnpm Git fetch/`allowBuilds`; `release/npm-package-hygiene` (`official`) covers package.json metadata, `files` allowlists and lifecycle scripts; `security/npmrc-hardening` (`mixed`) distinguishes npm and pnpm `.npmrc` credentials and variable expansion; `security/git-ssh-credentials` and `hygiene/git-config-scopes` (`official`) cover SSH/PAT/deploy-key governance and Git config layering.
- Skill `git-dev-kb` (narrowed description; minimal intent-based call path: direct search for pure Q&A, no duplicate `gitkb_check` after untouched `gitkb_generate` output), 10 `/gitkb-*` commands, hard-rules prompt section.
- Repo config `.dsh/git-dev-kb.yml` resolves against the **session working directory** (the desktop process cwd is the app directory, not the user workspace).
- Repo-level `.dsh/git-dev-kb.yml` overrides (flow / commit types / branch patterns / rule toggles / gate params).
- Multi-team config: user-level `~/.dsh/git-dev-kb.yml` with `default` + `profiles[]` (remote substring / path prefix); merge order builtin→user→profile→repo, with a source chain in `/gitkb-status`.
- Branch name generator: `/gitkb-branch <type> <ABC-123|1.4.0> [slug]` follows the active flow, resolves name conflicts, and prints `git switch -c`.
- Release traceability: `npm run changelog:rules -- --since <prev>` lists affected rule_ids and migration hints; `--check` fails on omissions.
- Custom rules: `custom.rules[]` in `.dsh/git-dev-kb.yml` declares `X-001…X-999` (regex + fixed fields, no script execution); invalid rules are skipped individually and rules run through check and the gate.
- Host forward compatibility: `engines.dsh` and host peers carry **no upper bound**; peer ranges add explicit `||` prerelease branches for verified host tuples (node-semver's matching-tuple prerelease rule); 11 capabilities (including `webServer`) are probed at mount time, missing ones degrade in place, and `/gitkb-status` prints `host=… caps=…`.
- Real-host smoke: `npm run host:smoke` installs into a throwaway profile, asserts exactly one mount layer and matching versions, then validates 16 output branches of the installed copy's 8 tools as lossless JSON (guarding against `INVALID_TOOL_OUTPUT`) before cleaning up; it SKIPs explicitly when no dsh CLI is present.
- Optional commit gate (off by default, fail-open) with per-command-type `gate.targets`; violations delegate to host approval via the official `ask` decision.
- Settings form: tunable `.volatile()` config fields projected by the host settings service, effective on save.
- Input and symlink boundaries: oversized query (>1000 chars), check content (>512 KiB) and feedback note (>500 chars) return `GITKB_4003` (counted in `invalidArgs`, raw text never logged); config files, `.git` and `.github/workflows` that are symlinks or resolve outside the allowed root are rejected or skipped, never reading files outside the repository.
- Local observability (since 0.10.0, NFR-OBS-01/02/03): redacted local logs (search keywords, hit entry IDs, check results, gate decisions, exceptions) and per-day stats (searches, empty searches `emptySearches`, pass rate, stale hit ratio, top violations, degraded and invalid-argument `invalidArgs` counts) are written only to `~/.dsh/git-dev-kb/observability/`, kept for 30 days by default (`observability.retentionDays`, 1–365); inspect or clear via `/gitkb-observability [status|stats|clean]`, `npm run obs:report`, `npm run obs:clear`. With `observability.enabled=false`, nothing is written, nothing is created, and existing observability data is purged (zero local persistence). Local only, never reported, never networked.
- Least privilege: the manifest whitelists four scopes — `filesystem-read` (read-only repo/templates), scoped `plugin-data-write` (only the user-owned observability directory above), `network-local` (loopback + same-origin GET `/api/git-dev-kb` read-only routes only) and `network-outbound` (anonymous read-only GETs to `api.github.com` public metadata only, no credentials ever, disable with `ui.github=false`); no repo writes, no host config writes, no credential access.

## Installation

Compatible with DSH `0.2.2-rc.1` and newer (`engines.dsh` = `>=0.2.2-rc.1`, **lower bound only, no upper bound**; peer ranges cover verified prerelease hosts via explicit `||` branches while stable releases stay open; verified against desktop host `0.3.0-rc.3`; `npm run install:check` asserts peers under strict node-semver semantics and future `1.0.0` / `2.0.0` remain installable, with runtime capability probing degrading per facet). Zero runtime dependencies, offline.

```bash
# CLI: forwarded to pnpm, installed into the profile and auto-added to bundles
dsh plugin --profile web add dsh-plugin-git-dev-kb
```

Desktop — pick any of three paths:

```bash
# 1) once published to npm, add by package name to the desktop profile
dsh plugin --profile desktop add dsh-plugin-git-dev-kb

# 2) local source checkout: link into the desktop profile (recommended for dev)
dsh plugin --profile desktop add D:/Projects/TraeProjects/dsh-plugin-git-dev-kb

# 3) install straight from GitHub (pnpm>=10; if the package runs build/prepare scripts, the profile needs an allowBuilds grant keyed by the exact Git source)
dsh plugin --profile desktop add github:xuanyuanchumo/dsh-plugin-git-dev-kb
```

A successful mount shows no `installation rejected: incompatible` and no `skipping profile bundle "dsh-plugin-git-dev-kb"` in the startup log. Dev-time overlay: `dsh web --patch ./cordis.patch.yml`.

**GitHub source-install network troubleshooting (SSH over 443)**: if `github.com:443` HTTPS times out after 20–21 s or resets connections on your machine while SSH port 443 works, add a repository-scoped rewrite only in your user-level `~/.gitconfig` (never in repo config or CI; public SSH fetches still require an SSH key registered to your GitHub account):

```ini
[url "ssh://git@ssh.github.com:443/xuanyuanchumo/dsh-plugin-git-dev-kb.git"]
    insteadOf = https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb.git
    insteadOf = https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb
```

Run `npm run install:github:check` (read-only, no network) to inspect the effective transport, then add `--probe` to run a real `git ls-remote` (Git applies `insteadOf`) and verify the same Git fetch path pnpm uses; a passing HTTPS preflight does not prove pnpm's Git fetch will succeed. On first SSH connection, verify the host key against GitHub's published fingerprints and never use `StrictHostKeyChecking=no`. Prefer the npm tarball or a tag/commit-pinned source in production/CI; see `kb/builtin/release/github-source-install.md` for the full rationale and boundaries.

## Configuration

Plugin config lives in the profile `cordis.patch.yml` (override by id; upgrades never touch user config). Repo conventions go in `.dsh/git-dev-kb.yml`. Plugin-level example:

```yaml
- id: dsh-plugin-git-dev-kb
  config:
    gate:
      enabled: true
      minSeverity: warn
    observability:
      enabled: true      # false disables local logs/stats and purges existing observability data
      retentionDays: 30  # 1-365, pruned by UTC day
    ui:
      enabled: true      # false disables the sidebar panel entry and /api/git-dev-kb routes (503 ui_disabled)
      github: true       # false stops anonymous read-only api.github.com access; the panel shows disabled
      repo: ""           # optional owner/repo or GitHub URL; empty falls back to package.json.repository
```

Full fields and defaults: the Schemastery schema in `lib/config.js` and the detailed design doc.

## Development

```
npm run rebuild-index
npm run verify             # 16 gates including client bundle drift, tests, offline smoke and schema budget
npm run build:client       # zero-dependency bundle client/src/*.cjs + styles -> lib/client.js (--check for drift)
npm run boundaries:check   # 400-line hard cap / 300 warning over lib/ scripts/ tests/ client/ (only marked lib/client.js exempt)
npm run smoke              # offline smoke: 88 checks incl. read-only panel route, client bundle and manifest
npm run kb:coverage        # regenerate builtin/team coverage report + six-layer counts
npm run kb:rules           # regenerate the rule-to-facility consistency graph
npm run feedback:report    # aggregate gitkb_feedback records across session logs
npm run obs:report         # inspect local observability stats (-- --json for dashboards)
npm run obs:clear          # manually clear local observability logs and stats
npm run install:check
npm run install:github:check -- --probe  # read-only insteadOf/ssh -G diagnosis; --probe verifies the real git ls-remote path pnpm uses
npm run repair:session-log -- <sessions-dir> [--dry-run]
npm run check:release
```

**Repairing older session logs**: 0.2.0 and earlier wrote plugin records as non-ignorable `git-dev-kb/*` events, which made the host refuse to load those sessions once the plugin was uninstalled (`unknown to this harness and not marked ignorable`). Newer builds write `plugin:` records instead; migrate existing logs in place with `node scripts/repair-session-log.mjs ~/.dsh/sessions` (backs up to `.bak-<timestamp>`, changes only the event type and the ignorable flag).

Zero third-party runtime deps; `cordis` / `schemastery` / `dsh` are host-provided optional peers.
Scripts and tests import only the pure core + node built-ins, so they run offline.

## Related plugins

- [`dsh-plugin-dev-kb`](https://github.com/xuanyuanchumo/dsh-plugin-dev-kb): the official DSH plugin-development knowledge base (this plugin's convention reference).
- More community plugins: [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) (`dsh-plugin` topic); this project's listing PR: [#23649](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23649), with the submission conventions captured in knowledge entry `release/dsh-plugin-marketplace`.

## AI-generated content disclosure

Knowledge entries, rules and parts of the docs are AI-assisted, then manually traced entry-by-entry against official Git / GitHub / npm / Standard / awesome-dsh-plugin sources (each entry marks `authority` as `official` / `practice` / `mixed`; official and mixed entries carry official `sources` URLs and `last_reviewed` shows the review date). Code and gates are verified by offline smoke tests and dual-platform CI. Content is for engineering reference; defer to official docs and team conventions for key decisions.

## Line endings

Repo-wide LF; Windows-only `.bat/.cmd` use CRLF; enforced via `.gitattributes`. UTF-8 without BOM.

## License

MIT (see LICENSE). Third-party references in NOTICE.
