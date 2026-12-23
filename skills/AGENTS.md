# Paired Agent Skill Maintainer Guidance (`skills/`)

This directory guide covers the distributed Agent Skill subtree under `skills/use-bulgasari/`. It sits one level above `skills/use-bulgasari/` so maintainer instructions never ship inside `~/.agents/skills/use-bulgasari/` or alter its `tide-tree-sha256/v1` digest.

Repository-wide workflow, approval, commit-attribution, and release rules remain in root [`AGENTS.md`](../AGENTS.md).

## Area-to-Canonical-Document Map

| Path under `skills/` | Responsibility | Canonical Authorities |
| --- | --- | --- |
| `use-bulgasari/SKILL.md` | Concise (`< 10,000` B) Agent Skill entrypoint teaching coding agents the `See -> Critique -> Polish` UI loop, `Haeryong` variant/report bundling, and Golden rules | [CLI and TIDE contract](../docs/specs/cli-and-tide-contract.md), [Haeryong bundles and immutable Goldens](../docs/specs/haeryong-bundles-and-goldens.md) |
| `use-bulgasari/references/commands.md` | Subcommand flags, `0`/`1`/`2` exits, and `fail` vs. `blocked` `TIDE-2` receipt semantics | [CLI and TIDE contract](../docs/specs/cli-and-tide-contract.md) |
| `use-bulgasari/references/xray-critique-and-bundles.md` | 7-point Designer X-Ray rubric, 4 built-in archetypes, `origin === "null"` `Haeryong` bundle rules, and `Aquarium-Golden-Approval:` commit boundary | [Design DNA and Designer X-Ray critique](../docs/specs/design-dna-and-xray-critique.md), [Haeryong bundles and immutable Goldens](../docs/specs/haeryong-bundles-and-goldens.md) |

## Local Working Rules

- **Standalone link containment:** Every relative link inside `skills/use-bulgasari/**` must resolve strictly within `skills/use-bulgasari/` (enforced by [`scripts/check_markdown_links.py`](../scripts/check_markdown_links.py)).
- **LF line endings & zero symlinks:** Enforced by [`.gitattributes`](../.gitattributes) for deterministic `tide-tree-sha256/v1` digests.
