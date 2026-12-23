/**
 * TIDE v1.0 closed 11-code error model (`tide.error/v1`), domain-to-protocol boundary mapper,
 * and UTF-8 surrogate sanitization.
 */

import { BulgasariDomainError } from "../dna/errors.js";

export const TIDE_ERROR_CODES = [
  "INVALID_USAGE",
  "REPOSITORY_SYMLINKED",
  "NOT_A_GIT_REPOSITORY",
  "WORKTREE_DIRTY",
  "INDEX_UNMERGED",
  "SUBJECT_CHANGED",
  "RECEIPT_TARGET_EXISTS",
  "RECEIPT_WRITE_FAILED",
  "RECEIPT_TOO_LARGE",
  "SKILL_TREE_UNSAFE",
  "INTERNAL_ERROR",
] as const;

export type TideErrorCode = (typeof TIDE_ERROR_CODES)[number];

export class TideError extends Error {
  public readonly code: TideErrorCode;
  public readonly exitCode: number;

  constructor(code: TideErrorCode, message: string, exitCode = 2) {
    super(message);
    this.name = "TideError";
    this.code = code;
    this.exitCode = exitCode;
  }
}

/**
 * Maps pure domain errors or protocol errors into the closed 11-code `tide.error/v1` taxonomy at the CLI boundary.
 */
export function mapToTideError(err: unknown): {
  readonly code: TideErrorCode;
  readonly message: string;
  readonly exitCode: number;
} {
  if (err instanceof TideError) {
    return { code: err.code, message: err.message, exitCode: err.exitCode };
  }
  if (err instanceof BulgasariDomainError) {
    switch (err.kind) {
      case "USAGE_ERROR":
      case "SCHEMA_ERROR":
        return { code: "INVALID_USAGE", message: err.message, exitCode: err.exitCode };
      case "SYMLINK_UNSAFE":
        return { code: "REPOSITORY_SYMLINKED", message: err.message, exitCode: err.exitCode };
      case "ENV_INCONCLUSIVE":
      case "LIMIT_EXCEEDED":
      case "INTERNAL_ERROR":
        return { code: "INTERNAL_ERROR", message: err.message, exitCode: err.exitCode };
    }
  }
  const message = err instanceof Error ? err.message : String(err);
  return { code: "INTERNAL_ERROR", message, exitCode: 2 };
}

/**
 * Replaces lone UTF-16 surrogates with U+FFFD so JSON.stringify always produces valid minimal-escaped UTF-8.
 */
export function sanitizeUtf8(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += input[i]! + input[i + 1]!;
        i++;
      } else {
        out += "\uFFFD";
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += "\uFFFD";
    } else {
      out += input[i]!;
    }
  }
  return out;
}

export interface TideErrorEnvelope {
  readonly schema: "tide.error/v1";
  readonly code: TideErrorCode;
  readonly message: string;
}

export function formatTideErrorJson(code: TideErrorCode, message: string): string {
  const payload: TideErrorEnvelope = {
    schema: "tide.error/v1",
    code,
    message: sanitizeUtf8(message),
  };
  return JSON.stringify(payload);
}
