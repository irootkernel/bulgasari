/**
 * Pure domain error taxonomy decoupled from CLI/TIDE wire protocols.
 */

export type DomainErrorKind =
  | "USAGE_ERROR"
  | "SCHEMA_ERROR"
  | "SYMLINK_UNSAFE"
  | "ENV_INCONCLUSIVE"
  | "LIMIT_EXCEEDED"
  | "INTERNAL_ERROR";

export class BulgasariDomainError extends Error {
  public readonly kind: DomainErrorKind;
  public readonly exitCode: number;

  constructor(kind: DomainErrorKind, message: string, exitCode?: number) {
    super(message);
    this.name = "BulgasariDomainError";
    this.kind = kind;
    this.exitCode =
      exitCode ??
      (kind === "ENV_INCONCLUSIVE" || kind === "LIMIT_EXCEEDED" ? 1 : 2);
  }
}
