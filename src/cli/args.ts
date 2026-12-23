/**
 * Option-position-independent TIDE-CLI argument parser and error-mode detector.
 */

import { TideError } from "../tide/errors.js";

export type ErrorOutputMode = "human_stderr" | "tide_stdout" | "tide_stderr";

export interface PreScannedMode {
  readonly hasJson: boolean;
  readonly hasContract: boolean;
  readonly hasReceiptJson: boolean;
  readonly hasReceiptFile: boolean;
  readonly hasHelp: boolean;
  readonly primaryCommand: string | null;
  readonly errorMode: ErrorOutputMode;
}

const KNOWN_COMMANDS = new Set([
  "help",
  "version",
  "doctor",
  "clean",
  "extract-style",
  "variants",
  "critique",
  "capture",
  "golden",
  "report",
]);

const FLAGS_TAKING_VALUE = new Set([
  "-C",
  "--target",
  "--receipt-file",
  "--scope",
  "--older-than",
  "--archetype",
  "--from",
  "--out",
  "--out-dir",
  "--html",
  "--target-url",
  "--capture",
  "--tokens",
  "--spec",
  "--bundle-dir",
  "--max-bundle-bytes",
  "--threshold",
  "--viewport",
  "--theme",
]);

export function preScanErrorMode(args: readonly string[]): PreScannedMode {
  let hasJson = false;
  let hasContract = false;
  let hasReceiptJson = false;
  let hasReceiptFile = false;
  let hasHelp = false;
  let primaryCommand: string | null = null;

  for (let i = 0; i < args.length; i++) {
    const token = args[i]!;
    if (token === "--") {
      break;
    }
    if (token === "--json") {
      hasJson = true;
    } else if (token === "--contract") {
      hasContract = true;
    } else if (token === "--receipt-json") {
      hasReceiptJson = true;
    } else if (token === "--receipt-file" || token.startsWith("--receipt-file=")) {
      hasReceiptFile = true;
      if (token === "--receipt-file") {
        i++;
      }
    } else if (token === "-h" || token === "--help") {
      hasHelp = true;
    } else if (token === "--version" && primaryCommand === null) {
      primaryCommand = "version";
    } else if (FLAGS_TAKING_VALUE.has(token)) {
      i++;
    } else if (!token.startsWith("-") && primaryCommand === null) {
      primaryCommand = token;
    }
  }

  let errorMode: ErrorOutputMode = "human_stderr";
  if (
    (hasContract && hasJson) ||
    hasReceiptJson ||
    (hasJson &&
      (primaryCommand === "doctor" || primaryCommand === "clean" || primaryCommand === "version"))
  ) {
    errorMode = "tide_stdout";
  } else if (hasReceiptFile && !hasReceiptJson) {
    errorMode = "tide_stderr";
  }

  return {
    hasJson,
    hasContract,
    hasReceiptJson,
    hasReceiptFile,
    hasHelp,
    primaryCommand,
    errorMode,
  };
}

export interface ParsedCliInvocation {
  readonly command: string;
  readonly positionals: readonly string[];
  readonly json: boolean;
  readonly contract: boolean;
  readonly help: boolean;
  readonly dryRun: boolean;
  readonly strict: boolean;
  readonly all: boolean;
  readonly globalFlag: boolean;
  readonly workspaceFlag: boolean;
  readonly target: string | null;
  readonly receiptJson: boolean;
  readonly receiptFile: string | null;
  readonly options: ReadonlyMap<string, string>;
}

export function parseCliArgs(args: readonly string[]): ParsedCliInvocation {
  if (args.length === 0) {
    return {
      command: "help",
      positionals: [],
      json: false,
      contract: false,
      help: true,
      dryRun: false,
      strict: false,
      all: false,
      globalFlag: false,
      workspaceFlag: false,
      target: null,
      receiptJson: false,
      receiptFile: null,
      options: new Map(),
    };
  }

  let json = false;
  let contract = false;
  let help = false;
  let dryRun = false;
  let strict = false;
  let all = false;
  let globalFlag = false;
  let workspaceFlag = false;
  let target: string | null = null;
  let targetCount = 0;
  let receiptJson = false;
  let receiptFile: string | null = null;
  let receiptFileCount = 0;

  const options = new Map<string, string>();
  const positionals: string[] = [];
  let command: string | null = null;
  let afterDashDash = false;

  const takeValue = (flagName: string, inlineVal: string | undefined, idxRef: { i: number }): string => {
    if (inlineVal !== undefined) {
      if (inlineVal === "") {
        throw new TideError("INVALID_USAGE", `Flag ${flagName} requires a non-empty value`);
      }
      return inlineVal;
    }
    const nextIdx = idxRef.i + 1;
    if (nextIdx >= args.length) {
      throw new TideError("INVALID_USAGE", `Flag ${flagName} requires a value`);
    }
    const val = args[nextIdx]!;
    if (val === "") {
      throw new TideError("INVALID_USAGE", `Flag ${flagName} requires a non-empty value`);
    }
    idxRef.i = nextIdx;
    return val;
  };

  const setSingleOption = (key: string, val: string): void => {
    if (options.has(key)) {
      throw new TideError("INVALID_USAGE", `Duplicate option ${key}`);
    }
    options.set(key, val);
  };

  const cursor = { i: 0 };
  while (cursor.i < args.length) {
    const token = args[cursor.i]!;
    if (afterDashDash) {
      if (command === null) {
        command = token;
      } else {
        positionals.push(token);
      }
      cursor.i++;
      continue;
    }

    if (token === "--") {
      afterDashDash = true;
      cursor.i++;
      continue;
    }

    if (token === "-h" || token === "--help") {
      help = true;
      cursor.i++;
      continue;
    }

    if (token === "--version") {
      if (command !== null && command !== "version") {
        throw new TideError("INVALID_USAGE", `Cannot combine --version with subcommand '${command}'`);
      }
      command = "version";
      cursor.i++;
      continue;
    }

    if (token === "--json") {
      json = true;
      cursor.i++;
      continue;
    }

    if (token === "--contract") {
      contract = true;
      cursor.i++;
      continue;
    }

    if (token === "--receipt-json") {
      receiptJson = true;
      cursor.i++;
      continue;
    }

    if (token === "--dry-run") {
      dryRun = true;
      cursor.i++;
      continue;
    }

    if (token === "--strict") {
      strict = true;
      cursor.i++;
      continue;
    }

    if (token === "--all") {
      all = true;
      cursor.i++;
      continue;
    }

    if (token === "--global") {
      globalFlag = true;
      cursor.i++;
      continue;
    }

    if (token === "--workspace") {
      workspaceFlag = true;
      cursor.i++;
      continue;
    }

    if (
      token === "-C" ||
      token.startsWith("-C=") ||
      token === "--target" ||
      token.startsWith("--target=")
    ) {
      const eqIdx = token.indexOf("=");
      const flagName = eqIdx >= 0 ? token.slice(0, eqIdx) : token;
      const inline = eqIdx >= 0 ? token.slice(eqIdx + 1) : undefined;
      const val = takeValue(flagName, inline, cursor);
      targetCount++;
      if (targetCount > 1) {
        throw new TideError(
          "INVALID_USAGE",
          "Target repository may only be specified once (-C or --target cannot be repeated or combined)",
        );
      }
      target = val;
      cursor.i++;
      continue;
    }

    if (token === "--receipt-file" || token.startsWith("--receipt-file=")) {
      const eqIdx = token.indexOf("=");
      const inline = eqIdx >= 0 ? token.slice(eqIdx + 1) : undefined;
      const val = takeValue("--receipt-file", inline, cursor);
      receiptFileCount++;
      if (receiptFileCount > 1) {
        throw new TideError("INVALID_USAGE", "--receipt-file may only be specified once");
      }
      receiptFile = val;
      cursor.i++;
      continue;
    }

    // Subcommand-specific value flags
    const eqIdx = token.indexOf("=");
    const baseFlag = eqIdx >= 0 ? token.slice(0, eqIdx) : token;
    const inlineVal = eqIdx >= 0 ? token.slice(eqIdx + 1) : undefined;

    if (FLAGS_TAKING_VALUE.has(baseFlag)) {
      const val = takeValue(baseFlag, inlineVal, cursor);
      setSingleOption(baseFlag, val);
      cursor.i++;
      continue;
    }

    if (token.startsWith("-")) {
      throw new TideError("INVALID_USAGE", `Unknown option ${JSON.stringify(token)}`);
    }

    if (command === null) {
      command = token;
    } else {
      positionals.push(token);
    }
    cursor.i++;
  }

  if (contract && !json && !help) {
    throw new TideError("INVALID_USAGE", "--contract requires --json");
  }

  if (command === null) {
    if (help) {
      command = "help";
    } else {
      throw new TideError("INVALID_USAGE", "Missing subcommand (run 'bulgasari --help' for usage)");
    }
  }

  if (!help && !KNOWN_COMMANDS.has(command)) {
    throw new TideError("INVALID_USAGE", `Unknown subcommand ${JSON.stringify(command)}`);
  }

  return {
    command,
    positionals,
    json,
    contract,
    help,
    dryRun,
    strict,
    all,
    globalFlag,
    workspaceFlag,
    target,
    receiptJson,
    receiptFile,
    options,
  };
}
