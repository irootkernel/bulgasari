#!/usr/bin/env bun
/**
 * Bulgasari CLI composition root (`TIDE-CLI` & deterministic 5-arm visual design engine).
 */

export const VERSION = "0.1.0";

export interface CliStreams {
  writeStdout(chunk: string): void;
  writeStderr(chunk: string): void;
}

export function runCli(args: readonly string[], streams: CliStreams): number {
  if (args.length === 0 || args[0] === "-h" || args[0] === "--help" || args[0] === "help") {
    streams.writeStdout(
      `bulgasari v${VERSION} — deterministic AI visual design amplification & Haeryong companion CLI\n`,
    );
    return 0;
  }

  if (args[0] === "version" || args[0] === "--version") {
    let jsonOut = false;
    for (const flag of args.slice(1)) {
      if (flag === "--json") {
        jsonOut = true;
      } else {
        streams.writeStderr(
          `bulgasari: unsupported version flag ${JSON.stringify(flag)} in bootstrap skeleton\n`,
        );
        return 2;
      }
    }
    if (jsonOut) {
      streams.writeStdout(`${JSON.stringify({ name: "bulgasari", version: VERSION })}\n`);
      return 0;
    }
    streams.writeStdout(`bulgasari v${VERSION}\n`);
    return 0;
  }

  streams.writeStderr(
    `bulgasari: subcommand ${JSON.stringify(args[0])} is scheduled for EPIC-001..004 implementation\n`,
  );
  return 2;
}
