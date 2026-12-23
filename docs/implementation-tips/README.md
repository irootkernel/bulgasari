# Implementation Tips

This index owns **AS-IS** non-normative maintainer guidance for developing, testing, and releasing Bulgasari. Root [`AGENTS.md`](../../AGENTS.md), [`docs/specs/`](../specs/README.md), and executable authorities ([`Makefile`](../../Makefile), [`TESTING.md`](../../TESTING.md)) take precedence if any tip conflicts.

## Guides

| Guide | Focus |
| --- | --- |
| [Testing and releasing](testing-and-releasing.md) | Make-owned TypeScript/Vitest + Python `pytest` (`test-e2e-system` / `test-e2e-ui`) pyramid, 1x Playwright browser reuse, `origin === "null"` `Haeryong` bundle testing, and `~/.root-kernel/bulgasari/` archive packaging |

## Starting Point

Read [`AGENTS.md`](../../AGENTS.md) and the directory guides in [`src/AGENTS.md`](../../src/AGENTS.md), [`skills/AGENTS.md`](../../skills/AGENTS.md), and [`tests/AGENTS.md`](../../tests/AGENTS.md) before modifying modules. Select the narrowest verification stage from [`TESTING.md`](../../TESTING.md) while iterating, then run full `make test` before review.
