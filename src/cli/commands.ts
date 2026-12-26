/**
 * Lazy-loaded async subcommand registry (`src/cli/commands.ts`).
 * Keeps zero static imports of `dna`, `capture`, `critique`, `golden`, or `bundle`.
 */

import {
  TideError,
  type TideReceiptCounts,
  type TideReceiptOperation,
  type TideReceiptVerdict,
} from "../tide/index.js";
import type { ParsedCliInvocation } from "./args.js";

export interface CliStreams {
  writeStdout(chunk: string): void;
  writeStderr(chunk: string): void;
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

export const registeredHandlers = new Map<string, AsyncSubcommandHandler>();

export function registerSubcommandHandler(name: string, handler: AsyncSubcommandHandler): void {
  registeredHandlers.set(name, handler);
}

registerSubcommandHandler("extract-style", async (parsed, ctx, streams) => {
  ensureNoExtraOptions(parsed, ["--archetype", "--from", "--out"], {
    allowTarget: true,
    maxPositionals: 0,
  });
  const effectiveCwd = ctx.repoRoot ?? ctx.cwd;
  const [{ runExtractStyle }, { serializeTokensToYaml }] = await Promise.all([
    import("../capture/extract_dom.js"),
    import("../dna/schema.js"),
  ]);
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

  const { runCaptureCommand } = await import("../capture/runner.js");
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

  const { formatCritiqueHumanReport, runCritiqueCommand } = await import("../critique/runner.js");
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

  const nativeOut = parsed.json ? `${JSON.stringify(report)}\n` : formatCritiqueHumanReport(report);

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
  const [{ parseMaxBundleBytes }, { runVariantsStudio }] = await Promise.all([
    import("../bundle/validator.js"),
    import("../bundle/variants.js"),
  ]);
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

  const { runGoldenCompare, runGoldenPropose } = await import("../golden/index.js");

  if (sub === "compare") {
    ensureNoExtraOptions(parsed, ["--spec", "--threshold", "--out-dir"], {
      allowTarget: true,
      allowReceipt: true,
      maxPositionals: 1,
    });

    const compareOutDir = parsed.options.get("--out-dir") ?? null;
    const res = await runGoldenCompare({
      specPath: parsed.options.get("--spec") ?? null,
      thresholdOpt: parsed.options.get("--threshold") ?? null,
      outDir: compareOutDir,
      receiptRequested: ctx.receiptRequested,
      cwd: ctx.cwd,
      repoRoot: ctx.repoRoot,
      env: ctx.env,
    });

    const nativeOut = parsed.json
      ? `${JSON.stringify(res)}\n`
      : `bulgasari golden compare: ${res.verdict.toUpperCase()} — ${res.message}\n`;

    const resolvedCompareOut =
      compareOutDir !== null
        ? (await import("node:path")).default.resolve(ctx.cwd, compareOutDir)
        : null;

    return {
      operation: "golden-compare",
      verdict: res.verdict,
      counts: res.counts,
      summary: res.message,
      ...(resolvedCompareOut !== null ? { artifact_ref: resolvedCompareOut } : {}),
      nativeOutput: nativeOut,
      exitCode: res.verdict === "pass" ? 0 : 1,
    };
  }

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
  const [{ parseMaxBundleBytes }, { runReportBundle }] = await Promise.all([
    import("../bundle/validator.js"),
    import("../bundle/report.js"),
  ]);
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
