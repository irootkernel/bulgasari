# Architecture Decision Records

This directory preserves **AS-IS** durable architecture decisions for Bulgasari.

## Decision Index

| ID | Title | Status | Notes |
| --- | --- | --- | --- |
| [ADR-0001](0001-unified-deterministic-cli-and-podway-decoupling.md) | Unify Web Design Amplification, Storyboard Compilation, and Flutter Parity in One Deterministic `0-MCP` CLI Outside `Podway` | `Accepted` | Consolidates former `haema` + `yeoneo`, keeps `Podway` UI-agnostic, embeds zero LLM, and exposes `0` MCP tools |
| [ADR-0002](0002-haeryong-companion-bundles-and-immutable-goldens.md) | Deliver Visual UI Proposals as `Haeryong viewer-protocol` Companion Bundles and Protect Goldens via Commit-Gate Trailers | `Accepted` | Zero `Gul` edits, `origin === "null"` root-`index.html` bundles, `Concept Frame != Golden`, and untracked-clean `TIDE-2` receipts |

## Record Contract

Every ADR states its status (`Accepted`, `Superseded`, `Deprecated`, or `Rejected`), context, decision, rejected alternatives, and consequences. Proposed decisions stay in roadmap dossiers until accepted.
