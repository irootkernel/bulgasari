#!/usr/bin/env bun
/**
 * Bulgasari CLI composition root (`TIDE-CLI` & deterministic 5-arm visual design engine).
 */

import path from "node:path";
import {
  parseMaxBundleBytes,
  runReportBundle,
  runVariantsStudio,
} from "../bundle/index.js";
import { runCaptureCommand } from "../capture/index.js";
import { formatCritiqueHumanReport, runCritiqueCommand } from "../critique/index.js";
import {
  runExtractStyle,
  serializeTokensToYaml,
  validateTokensDirectory,
} from "../dna/index.js";
import { runGoldenCompare, runGoldenPropose } from "../golden/index.js";
import {
  buildAndReduceReceipt,
  buildTideContract,
  canonicalTarget,
  captureStagedSubject,
  formatTideErrorJson,
  runClean,
  runDoctor,
  sanitizeUtf8,
  TideError,
  type TideErrorCode,
  type TideReceiptCounts,
  type TideReceiptOperation,
  type TideReceiptVerdict,
  tryDetectRepoFromCwd,
  verifySubjectUnchanged,
  writeReceiptSidecar,
} from "../tide/index.js";
import { type ErrorOutputMode, type ParsedCliInvocation, parseCliArgs, preScanErrorMode } from "./args.js";
import { renderHelp } from "./help.js";

export const VERSION = "0.1.0";

export interface CliStreams {
  writeStdout(chunk: string): void;
  writeStderr(chunk: string): void;
}

export interface CliRuntimeOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
}

export interface ReceiptPayloadSpec {
  readonly operation: TideReceiptOperation;
  readonly verdict: TideReceiptVerdict;
  readonly counts: TideReceiptCounts;
  readonly summary: string;
  readonly artifact_ref?: string | null;
  readonly correlation_refs?: readonly string[];
  readonly nativeOutput?: string;
  readonly exitCode: number;
}

export type AsyncSubcommandHandler = (
  parsed: ParsedCliInvocation,
  ctx: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly repoRoot: string | null;
    readonly receiptRequested: boolean;
  },
  streams: CliStreams,
) => Promise<number | ReceiptPayloadSpec>;

const registeredHandlers = new Map<string, AsyncSubcommandHandler>();

export function registerSubcommandHandler(name: string, handler: AsyncSubcommandHandler): void {
  registeredHandlers.set(name, handler);
}

function writeErrorForMode(
  err: unknown,
  mode: ErrorOutputMode,
  streams: CliStreams,
): number {
  const code: TideErrorCode = err instanceof TideError ? err.code : "INTERNAL_ERROR";
  const message = err instanceof Error ? err.message : String(err);
  const exitCode = err instanceof TideError ? err.exitCode : 2;

  if (mode === "tide_stdout") {
    streams.writeStdout(`${formatTideErrorJson(code, message)}\n`);
  } else if (mode === "tide_stderr") {
    streams.writeStderr(`${formatTideErrorJson(code, message)}\n`);
  } else {
    streams.writeStderr(`bulgasari: ${sanitizeUtf8(message)}\n`);
  }
  return exitCode;
}

export function ensureNoExtraOptions(
  parsed: ParsedCliInvocation,
  allowedOptions: readonly string[],
  opts: {
    allowTarget?: boolean;
    allowContract?: boolean;
    allowReceipt?: boolean;
    allowDryRun?: boolean;
    allowAll?: boolean;
    allowGlobal?: boolean;
    allowWorkspace?: boolean;
    allowStrict?: boolean;
    maxPositionals?: number;
  } = {},
): void {
  if (!opts.allowTarget && parsed.target !== null) {
    throw new TideError("INVALID_USAGE", `-C/--target is not supported for '${parsed.command}'`);
  }
  if (!opts.allowContract && parsed.contract) {
    throw new TideError("INVALID_USAGE", `--contract is not supported for '${parsed.command}'`);
  }
  if (!opts.allowReceipt && (parsed.receiptJson || parsed.receiptFile !== null)) {
    throw new TideError(
      "INVALID_USAGE",
      `--receipt-json/--receipt-file are not supported for '${parsed.command}'`,
    );
  }
  if (!opts.allowDryRun && parsed.dryRun) {
    throw new TideError("INVALID_USAGE", `--dry-run is not supported for '${parsed.command}'`);
  }
  if (!opts.allowAll && parsed.all) {
    throw new TideError("INVALID_USAGE", `--all is not supported for '${parsed.command}'`);
  }
  if (!opts.allowGlobal && parsed.globalFlag) {
    throw new TideError("INVALID_USAGE", `--global is not supported for '${parsed.command}'`);
  }
  if (!opts.allowWorkspace && parsed.workspaceFlag) {
    throw new TideError("INVALID_USAGE", `--workspace is not supported for '${parsed.command}'`);
  }
  if (!opts.allowStrict && parsed.strict) {
    throw new TideError("INVALID_USAGE", `--strict is not supported for '${parsed.command}'`);
  }

  const allowedSet = new Set(allowedOptions);
  for (const key of parsed.options.keys()) {
    if (!allowedSet.has(key)) {
      throw new TideError(
        "INVALID_USAGE",
        `Option '${key}' is not supported for '${parsed.command}'`,
      );
    }
  }

  const maxPos = opts.maxPositionals ?? 0;
  if (parsed.positionals.length > maxPos) {
    throw new TideError(
      "INVALID_USAGE",
      `Unexpected positional argument ${JSON.stringify(parsed.positionals[maxPos])} for '${parsed.command}'`,
    );
  }
}

registerSubcommandHandler("extract-style", async (parsed, ctx, streams) => {
  ensureNoExtraOptions(parsed, ["--archetype", "--from", "--out"], {
    allowTarget: true,
    maxPositionals: 0,
  });
  const effectiveCwd = ctx.repoRoot ?? ctx.cwd;
  const tokens = await runExtractStyle({
    archetypeId: parsed.options.get("--archetype") ?? null,
    fromSource: parsed.options.get("--from") ?? null,
    outPath: parsed.options.get("--out") ?? null,
    cwd: effectiveCwd,
    env: ctx.env,
  });
  if (parsed.json) {
    streams.writeStdout(`${JSON.stringify(tokens)}\n`);
  } else {
    streams.writeStdout(serializeTokensToYaml(tokens));
  }
  return 0;
});

registerSubcommandHandler("capture", async (parsed, ctx) => {
  ensureNoExtraOptions(
    parsed,
    ["--spec", "--html", "--target-url", "--out-dir", "--viewport", "--theme"],
    {
      allowTarget: true,
      allowReceipt: true,
      maxPositionals: 0,
    },
  );
  const outDir = parsed.options.get("--out-dir");
  if (!outDir) {
    throw new TideError("INVALID_USAGE", "bulgasari capture requires --out-dir <dir>");
  }

  const manifest = await runCaptureCommand({
    specPath: parsed.options.get("--spec") ?? null,
    htmlPath: parsed.options.get("--html") ?? null,
    targetUrl: parsed.options.get("--target-url") ?? null,
    outDir,
    viewportOpt: parsed.options.get("--viewport") ?? null,
    themeOpt: parsed.options.get("--theme") ?? null,
    cwd: ctx.cwd,
    repoRoot: ctx.repoRoot,
    receiptRequested: ctx.receiptRequested,
    env: ctx.env,
  });

  const nativeOut = parsed.json
    ? `${JSON.stringify(manifest)}\n`
    : manifest.verdict === "pass"
      ? `bulgasari capture: captured ${manifest.captures.length} target(s) into ${manifest.out_dir}\n`
      : `bulgasari capture: BLOCKED (${manifest.reason_code}) — ${manifest.message ?? ""}\n`;

  const summary =
    manifest.verdict === "blocked"
      ? manifest.message ?? "ENV_INCONCLUSIVE: capture prerequisites unavailable"
      : `Captured ${manifest.captures.length} deterministic UI frame(s)`;

  return {
    operation: "capture",
    verdict: manifest.verdict,
    counts: {
      blocking: 0,
      warnings: 0,
      total_checked: manifest.captures.length,
    },
    summary,
    artifact_ref: manifest.out_dir,
    nativeOutput: nativeOut,
    exitCode: manifest.verdict === "pass" ? 0 : 1,
  };
});

registerSubcommandHandler("critique", async (parsed, ctx) => {
  ensureNoExtraOptions(
    parsed,
    ["--html", "--target-url", "--capture", "--tokens", "--viewport", "--theme"],
    {
      allowTarget: true,
      allowReceipt: true,
      allowStrict: true,
      maxPositionals: 0,
    },
  );

  const report = await runCritiqueCommand({
    htmlPath: parsed.options.get("--html") ?? null,
    targetUrl: parsed.options.get("--target-url") ?? null,
    captureDir: parsed.options.get("--capture") ?? null,
    tokensPath: parsed.options.get("--tokens") ?? null,
    viewportOpt: parsed.options.get("--viewport") ?? null,
    themeOpt: parsed.options.get("--theme") ?? null,
    strict: parsed.strict,
    cwd: ctx.cwd,
    repoRoot: ctx.repoRoot,
    env: ctx.env,
  });

  const nativeOut = parsed.json
    ? `${JSON.stringify(report)}\n`
    : formatCritiqueHumanReport(report);

  const summary =
    report.verdict === "blocked"
      ? report.message ?? "ENV_INCONCLUSIVE: critique prerequisites unavailable"
      : `Designer X-Ray ${report.verdict}: ${report.counts.blocking} blocking, ${report.counts.warnings} warnings`;

  return {
    operation: "critique",
    verdict: report.verdict,
    counts: report.counts,
    summary,
    nativeOutput: nativeOut,
    exitCode: report.verdict === "pass" ? 0 : 1,
  };
});

registerSubcommandHandler("variants", async (parsed, ctx, streams) => {
  ensureNoExtraOptions(parsed, ["--spec", "--bundle-dir", "--max-bundle-bytes"], {
    allowTarget: true,
    maxPositionals: 0,
  });
  const specPath = parsed.options.get("--spec");
  const bundleDir = parsed.options.get("--bundle-dir");
  if (!specPath || !bundleDir) {
    throw new TideError(
      "INVALID_USAGE",
      "bulgasari variants requires --spec <variants.yaml> and --bundle-dir <dir>",
    );
  }
  const maxBundleBytes = parseMaxBundleBytes(parsed.options.get("--max-bundle-bytes"));

  const doc = await runVariantsStudio({
    specPath,
    bundleDir,
    maxBundleBytes,
    cwd: ctx.cwd,
    repoRoot: ctx.repoRoot,
    env: ctx.env,
  });

  if (parsed.json) {
    streams.writeStdout(`${JSON.stringify(doc)}\n`);
  } else {
    streams.writeStdout(
      `bulgasari variants: compiled ${doc.cells.length} frames across ${doc.variants.length} variants into ${doc.bundle_dir}/index.html (${doc.total_bytes} bytes)\n`,
    );
  }
  return 0;
});

registerSubcommandHandler("golden", async (parsed, ctx, streams) => {
  const sub = parsed.positionals[0];
  if (!sub || (sub !== "compare" && sub !== "propose")) {
    throw new TideError(
      "INVALID_USAGE",
      `bulgasari golden requires 'compare' or 'propose' subcommand (got ${JSON.stringify(sub ?? "")})`,
    );
  }

  if (sub === "compare") {
    ensureNoExtraOptions(parsed, ["--spec", "--threshold"], {
      allowTarget: true,
      allowReceipt: true,
      maxPositionals: 1,
    });

    const res = await runGoldenCompare({
      specPath: parsed.options.get("--spec") ?? null,
      thresholdOpt: parsed.options.get("--threshold") ?? null,
      cwd: ctx.cwd,
      repoRoot: ctx.repoRoot,
      env: ctx.env,
    });

    const nativeOut = parsed.json
      ? `${JSON.stringify(res)}\n`
      : `bulgasari golden compare: ${res.verdict.toUpperCase()} — ${res.message}\n`;

    return {
      operation: "golden-compare",
      verdict: res.verdict,
      counts: res.counts,
      summary: res.message,
      nativeOutput: nativeOut,
      exitCode: res.verdict === "pass" ? 0 : 1,
    };
  }

  // `bulgasari golden propose`
  ensureNoExtraOptions(
    parsed,
    ["--spec", "--html", "--target-url", "--out-dir", "--viewport", "--theme"],
    {
      allowTarget: true,
      allowReceipt: false,
      maxPositionals: 1,
    },
  );
  const outDir = parsed.options.get("--out-dir");
  if (!outDir) {
    throw new TideError(
      "INVALID_USAGE",
      "bulgasari golden propose requires --out-dir <proposal-staging-dir>",
    );
  }

  const doc = await runGoldenPropose({
    specPath: parsed.options.get("--spec") ?? null,
    htmlPath: parsed.options.get("--html") ?? null,
    targetUrl: parsed.options.get("--target-url") ?? null,
    outDir,
    viewportOpt: parsed.options.get("--viewport") ?? null,
    themeOpt: parsed.options.get("--theme") ?? null,
    cwd: ctx.cwd,
    repoRoot: ctx.repoRoot,
    env: ctx.env,
  });

  if (parsed.json) {
    streams.writeStdout(`${JSON.stringify(doc)}\n`);
  } else {
    streams.writeStdout(
      `bulgasari golden propose: staged ${doc.proposals.length} candidate(s) in ${doc.out_dir} (promote only with Master's ${doc.required_commit_trailer} commit trailer)\n`,
    );
  }
  return 0;
});

registerSubcommandHandler("report", async (parsed, ctx, streams) => {
  ensureNoExtraOptions(parsed, ["--from", "--bundle-dir", "--max-bundle-bytes"], {
    allowTarget: true,
    maxPositionals: 0,
  });
  const fromJsonPath = parsed.options.get("--from");
  const bundleDir = parsed.options.get("--bundle-dir");
  if (!fromJsonPath || !bundleDir) {
    throw new TideError(
      "INVALID_USAGE",
      "bulgasari report requires --from <critique-or-golden.json> and --bundle-dir <dir>",
    );
  }
  const maxBundleBytes = parseMaxBundleBytes(parsed.options.get("--max-bundle-bytes"));

  const doc = await runReportBundle({
    fromJsonPath,
    bundleDir,
    maxBundleBytes,
    cwd: ctx.cwd,
    repoRoot: ctx.repoRoot,
  });

  if (parsed.json) {
    streams.writeStdout(`${JSON.stringify(doc)}\n`);
  } else {
    streams.writeStdout(
      `bulgasari report: compiled Haeryong result_report bundle into ${doc.bundle_dir}/index.html (${doc.total_bytes} bytes)\n`,
    );
  }
  return 0;
});

function handleSyncCoreCommands(
  parsed: ParsedCliInvocation,
  streams: CliStreams,
  runtime: CliRuntimeOptions,
): number | null {
  const cwd = runtime.cwd ?? process.cwd();
  const env = runtime.env ?? process.env;

  if (parsed.command === "help") {
    const topic = parsed.positionals[0];
    streams.writeStdout(renderHelp(VERSION, topic));
    return 0;
  }

  if (parsed.help) {
    streams.writeStdout(renderHelp(VERSION, parsed.command));
    return 0;
  }

  if (parsed.command === "version") {
    ensureNoExtraOptions(parsed, [], { allowContract: true, maxPositionals: 0 });
    if (parsed.contract) {
      const contractDoc = buildTideContract(VERSION);
      streams.writeStdout(`${JSON.stringify(contractDoc)}\n`);
      return 0;
    }
    if (parsed.json) {
      streams.writeStdout(`${JSON.stringify({ name: "bulgasari", version: VERSION })}\n`);
      return 0;
    }
    streams.writeStdout(`bulgasari v${VERSION}\n`);
    return 0;
  }

  if (parsed.command === "doctor") {
    ensureNoExtraOptions(parsed, [], {
      allowTarget: true,
      allowContract: true,
      maxPositionals: 0,
    });
    const { document, exitCode } = runDoctor({
      version: VERSION,
      rawTarget: parsed.target,
      cwd,
      env,
      validateTokensDir: validateTokensDirectory,
    });
    if (parsed.json || parsed.contract) {
      streams.writeStdout(`${JSON.stringify(document)}\n`);
      return exitCode;
    }
    const targetDesc =
      document.target.kind === "repo" ? `${document.target.root}` : "none (workstation)";
    streams.writeStdout(
      `bulgasari doctor: ${document.status} (target: ${targetDesc}, service: ${document.service_state})\n`,
    );
    for (const chk of document.checks) {
      streams.writeStdout(`  [${chk.status}] ${chk.id}: ${chk.message}\n`);
    }
    return exitCode;
  }

  if (parsed.command === "clean") {
    ensureNoExtraOptions(parsed, ["--scope", "--older-than"], {
      allowTarget: true,
      allowDryRun: true,
      allowAll: true,
      allowGlobal: true,
      allowWorkspace: true,
      maxPositionals: 0,
    });

    if (parsed.globalFlag && parsed.workspaceFlag) {
      throw new TideError("INVALID_USAGE", "Cannot combine --global and --workspace");
    }

    const scopeOpt = parsed.options.get("--scope");
    let explicitScope: "workspace" | "global" | null = null;
    if (scopeOpt !== undefined) {
      if (scopeOpt !== "workspace" && scopeOpt !== "global") {
        throw new TideError(
          "INVALID_USAGE",
          `Invalid --scope ${JSON.stringify(scopeOpt)} (expected 'workspace' or 'global')`,
        );
      }
      explicitScope = scopeOpt;
    }
    if (parsed.globalFlag) {
      if (explicitScope === "workspace") {
        throw new TideError("INVALID_USAGE", "Conflicting --global and --scope workspace");
      }
      explicitScope = "global";
    }
    if (parsed.workspaceFlag) {
      if (explicitScope === "global") {
        throw new TideError("INVALID_USAGE", "Conflicting --workspace and --scope global");
      }
      explicitScope = "workspace";
    }

    const doc = runClean({
      version: VERSION,
      rawTarget: parsed.target,
      explicitScope,
      olderThanSpec: parsed.options.get("--older-than") ?? null,
      all: parsed.all,
      dryRun: parsed.dryRun,
      cwd,
      env,
    });

    if (parsed.json) {
      streams.writeStdout(`${JSON.stringify(doc)}\n`);
    } else {
      const modePrefix = doc.dry_run ? "[dry-run] " : "";
      streams.writeStdout(
        `${modePrefix}bulgasari clean (${doc.scope}): removed ${doc.removed_count} item(s) (${doc.freed_bytes} bytes)\n`,
      );
    }
    return 0;
  }

  return null;
}

/**
 * Synchronous CLI entrypoint supporting `help`, `version`, `doctor`, and `clean` directly in-memory.
 */
export function runCli(
  args: readonly string[],
  streams: CliStreams,
  runtime: CliRuntimeOptions = {},
): number {
  const preScan = preScanErrorMode(args);
  try {
    const parsed = parseCliArgs(args);
    const syncResult = handleSyncCoreCommands(parsed, streams, runtime);
    if (syncResult !== null) {
      return syncResult;
    }
    throw new TideError(
      "INVALID_USAGE",
      `Subcommand '${parsed.command}' requires async execution via runCliAsync`,
    );
  } catch (err) {
    return writeErrorForMode(err, preScan.errorMode, streams);
  }
}

/**
 * Full async CLI entrypoint supporting all Stage 1 commands and untracked-clean TIDE-2 receipt wrapping.
 */
export async function runCliAsync(
  args: readonly string[],
  streams: CliStreams,
  runtime: CliRuntimeOptions = {},
): Promise<number> {
  const preScan = preScanErrorMode(args);
  const cwd = runtime.cwd ?? process.cwd();
  const env = runtime.env ?? process.env;

  try {
    const parsed = parseCliArgs(args);
    const syncResult = handleSyncCoreCommands(parsed, streams, runtime);
    if (syncResult !== null) {
      return syncResult;
    }

    const receiptRequested = parsed.receiptJson || parsed.receiptFile !== null;
    if (receiptRequested) {
      const isGoldenPropose =
        parsed.command === "golden" && parsed.positionals[0] === "propose";
      const receiptAllowed =
        parsed.command === "critique" ||
        parsed.command === "capture" ||
        (parsed.command === "golden" && !isGoldenPropose);
      if (!receiptAllowed) {
        throw new TideError(
          "INVALID_USAGE",
          `TIDE-2 receipts (--receipt-json/--receipt-file) are not supported for '${parsed.command}${isGoldenPropose ? " propose" : ""}'`,
        );
      }
      if (parsed.receiptFile !== null && !path.isAbsolute(parsed.receiptFile)) {
        throw new TideError(
          "INVALID_USAGE",
          `--receipt-file must be an absolute path (got ${JSON.stringify(parsed.receiptFile)})`,
        );
      }
    }

    let repoRoot: string | null = null;
    if (parsed.target !== null) {
      repoRoot = canonicalTarget(parsed.target, cwd);
    } else if (receiptRequested) {
      repoRoot = canonicalTarget(cwd, cwd);
    } else {
      repoRoot = tryDetectRepoFromCwd(cwd);
    }

    const beforeSubject =
      receiptRequested && repoRoot !== null ? captureStagedSubject(repoRoot) : null;

    const handler = registeredHandlers.get(parsed.command);
    if (!handler) {
      throw new TideError(
        "INVALID_USAGE",
        `Subcommand '${parsed.command}' handler is not registered`,
      );
    }

    const result = await handler(
      parsed,
      {
        cwd,
        env,
        repoRoot,
        receiptRequested,
      },
      streams,
    );

    if (typeof result === "number") {
      return result;
    }

    if (receiptRequested && beforeSubject !== null && repoRoot !== null) {
      verifySubjectUnchanged(beforeSubject, repoRoot);
      const { jsonLine } = buildAndReduceReceipt({
        version: VERSION,
        operation: result.operation,
        verdict: result.verdict,
        subject: beforeSubject,
        counts: result.counts,
        summary: result.summary,
        artifact_ref: result.artifact_ref ?? null,
        correlation_refs: result.correlation_refs ?? [],
      });

      if (parsed.receiptFile !== null) {
        writeReceiptSidecar(repoRoot, beforeSubject.gitDirAbs, parsed.receiptFile, jsonLine);
      }
      if (parsed.receiptJson) {
        streams.writeStdout(jsonLine);
      } else if (result.nativeOutput) {
        streams.writeStdout(result.nativeOutput);
      }
      return result.exitCode;
    }

    if (result.nativeOutput) {
      streams.writeStdout(result.nativeOutput);
    }
    return result.exitCode;
  } catch (err) {
    return writeErrorForMode(err, preScan.errorMode, streams);
  }
}

const isMainModule =
  Boolean((import.meta as { main?: boolean }).main) ||
  (process.argv[1] !== undefined &&
    (process.argv[1].endsWith("/src/cli/main.ts") ||
      process.argv[1].endsWith("/src/cli/main.js")));

if (isMainModule) {
  const code = await runCliAsync(process.argv.slice(2), {
    writeStdout: (chunk) => {
      process.stdout.write(chunk);
    },
    writeStderr: (chunk) => {
      process.stderr.write(chunk);
    },
  });
  process.exit(code);
}
