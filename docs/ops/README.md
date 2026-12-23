# Bulgasari Operations

This directory owns **AS-IS** operational guidance for Bulgasari's packaged local CLI runtime and the normative repository release policy designated by root [`AGENTS.md`](../../AGENTS.md).

## Empty Hosted-Service Operations Surface

Bulgasari is a **stateless, zero-daemon, zero-MCP, offline local CLI** (`bulgasari`, reporting `service_state: "not_applicable"` in `tide.doctor/v1`) paired with `~/.agents/skills/use-bulgasari`. It runs no persistent HTTP server, background LaunchAgent, SQLite database, or comment store—delegating human visual review, version history, and Tailnet Cockpit viewing entirely to `Haeryong` (`I1`) and `Gul` (`I6 v2`).

Its local workstation footprint consists solely of:

- **Packaged runtime home:** `${BULGASARI_HOME:-${ROOT_KERNEL_HOME:-~/.root-kernel}/bulgasari}` (`mode 0700`, holding the pinned self-contained Bun/TypeScript bundle, Playwright browser revision metadata, and archetype assets without global `npm install -g` pollution).
- **CLI launcher:** `~/.local/bin/bulgasari` (managed by `$aquarium:dev-setup-global` / `$aquarium:setup-upgrade` once released).
- **Paired Agent Skill:** `~/.agents/skills/use-bulgasari/` (verified via `tide-tree-sha256/v1` and registered post-`Gul INIT-08` in `Haeryong` `companion_skills`).
- **Advisory lock consumer (`Haepari`):** When parallel agents launch local app dev servers or Stage 3 iOS/macOS Flutter harnesses, workflows coordinate device/port contention through `Haepari`'s `advisory-lock/v1` rather than a custom daemon inside `bulgasari`.
- **Temporary per-worktree receipt sidecars:** `<git-path>/tide/receipts/bulgasari/<caller-id>.json` (`0600` under `0700` dirs resolved via `git -C "$repo" rev-parse --git-path tide/receipts`, pruned via `bulgasari clean`).
- **Local developer test isolation config:** Tracked [`config.template.yaml`](../../config.template.yaml) copied optionally to gitignored `/config.yaml` (`isolation_dir`).

Because no independently operated service daemon exists, no service deployment or daemon recovery runbooks are invented here. Local Playwright browser/font readiness is diagnosed non-mutatingly via `bulgasari doctor [--contract] --json`.

## Operations Policy Index

| Document | Scope and Ownership |
| --- | --- |
| [Release policy](release-policy.md) | Normative repository release policy designated by root `AGENTS.md`: SemVer & honest Stage capability rules, `CHANGELOG.md` settlement, `make test` + `make test-deploy` + `tide check` (`tide` `v0.1.0`) gates, `~/.root-kernel/bulgasari/` archive packaging, and `Aquarium` / `Haeryong` onboarding |
