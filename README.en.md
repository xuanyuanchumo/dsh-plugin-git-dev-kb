# dsh-plugin-git-dev-kb

Team Git/GitHub engineering-convention knowledge base + read-only pre-checks + optional commit gate. A DSH (DeepSeek Harness / Cordis) content plugin: **offline, zero runtime dependencies, traceable**.

## Capabilities

- `gitkb_repo_scan`: read-only detection of repo flow and target branch; injects repo context once per session via `agent.inject` (toggleable).
- `gitkb_search`: three-way fusion retrieval (context filters / offline semantic groups / BM25) with `[kb:id@version]` provenance.
- `gitkb_check`: pre-checks for commit / branch / pr / workflow / secret / .gitattributes / CODEOWNERS; results persisted as session events.
- `gitkb_audit`: repo-wide hygiene audit (EOL policy, owners, CI, license, changelog) with a 0–100 score; `background:true` runs via host `ctx.jobs`, falling back to synchronous execution when unavailable.
- `gitkb_template`: commit / PR / CODEOWNERS / workflow / release / dependency-update templates.
- `gitkb_feedback`: record recall misses / outdated content / wrong rules as durable session events.
- 21 knowledge entries plus scenario navigation (`kb/meta/topics.md`) and a generated entry index (`kb/INDEX.md`).
- Skill `git-dev-kb`, `/gitkb-check|search|scan|audit|status` commands, hard-rules prompt section.
- Repo-level `.dsh/git-dev-kb.yml` overrides (flow / commit types / branch patterns / rule toggles / gate params).
- Optional commit gate (off by default, fail-open) with per-command-type `gate.targets`; violations delegate to host approval via the official `ask` decision.
- Settings form: tunable `.volatile()` config fields projected by the host settings service, effective on save.

## Development

```
npm run rebuild-index
npm run verify
npm run smoke
npm run check:release
```

Zero third-party runtime deps; `cordis` / `schemastery` / `dsh` are host-provided optional peers.
Scripts and tests import only the pure core + node built-ins, so they run offline.

## Line endings

Repo-wide LF; Windows-only `.bat/.cmd` use CRLF; enforced via `.gitattributes`. UTF-8 without BOM.

## License

MIT (see LICENSE). Third-party references in NOTICE.
