# dsh-plugin-git-dev-kb

Team Git/GitHub engineering-convention knowledge base + read-only pre-checks + optional commit gate. A DSH (DeepSeek Harness / Cordis) content plugin: **offline, zero runtime dependencies, traceable**.

## Capabilities

- `gitkb_repo_scan`: read-only detection of repo flow and target branch.
- `gitkb_search`: local scored retrieval with `[kb:id@version]` provenance.
- `gitkb_check`: pre-checks for commit / branch / pr / workflow / secret / .gitattributes / CODEOWNERS.
- `gitkb_audit`: repo-wide hygiene audit (EOL policy, owners, CI, license, changelog) with a 0–100 score.
- `gitkb_template`: commit / PR / CODEOWNERS / workflow templates.
- 15 knowledge entries plus scenario navigation (`kb/meta/topics.md`) and a generated entry index (`kb/INDEX.md`).
- Skill `git-dev-kb`, `/gitkb` command, hard-rules prompt section.
- Optional commit gate (off by default, fail-open).

## Development

```
npm run kb:rebuild
npm run verify
npm run check:release
```

Zero third-party runtime deps; `cordis` / `schemastery` / `dsh` are host-provided optional peers.
Scripts and tests import only the pure core + node built-ins, so they run offline.

## Line endings

Repo-wide LF; Windows-only `.bat/.cmd` use CRLF; enforced via `.gitattributes`. UTF-8 without BOM.

## License

MIT (see LICENSE). Third-party references in NOTICE.
