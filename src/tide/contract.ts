/**
 * Pure in-memory TIDE-1A (`tide.contract/v1`) contract builder (`src/tide/contract.ts`).
 * Zero filesystem reads, zero child_process spawns, and safe under `chmod 0000` HOME.
 */

import {
  EMBEDDED_USE_BULGASARI_DIGEST,
  PAIRED_SKILL_NAME,
  PAIRED_SKILL_RELATIVE_DIR,
} from "./skill_digest.js";

export const STAGE1_CAPABILITIES = [
  "ui-style-extract/v1",
  "ui-variants-studio/v1",
  "ui-aesthetic-critique/v1",
  "ui-capture-golden/v1",
  "haeryong-bundle/v1",
] as const;

export const STAGE1_SCHEMAS = [
  "tide.contract/v1",
  "tide.doctor/v1",
  "tide.receipt/v1",
  "tide.error/v1",
  "bulgasari.tokens/v1",
  "bulgasari.critique/v1",
  "bulgasari.variants/v1",
  "bulgasari.golden-compare/v1",
  "bulgasari.golden-propose/v1",
  "bulgasari.report/v1",
] as const;

export interface TideContractDocument {
  readonly schema: "tide.contract/v1";
  readonly tide_version: "1.0";
  readonly tool: {
    readonly name: "bulgasari";
    readonly version: string;
    readonly revision: string | null;
    readonly target_platform: string;
  };
  readonly surfaces: {
    readonly doctor: {
      readonly supported: true;
      readonly target_kind: "repo";
      readonly target_flag: "--target";
    };
    readonly receipt: {
      readonly supported: true;
      readonly commands: readonly ["critique", "capture", "golden"];
      readonly modes: readonly ["stdout", "file"];
    };
    readonly mcp: {
      readonly supported: false;
    };
    readonly service: {
      readonly supported: false;
      readonly transport: "none";
    };
    readonly clean: {
      readonly supported: true;
      readonly scopes: readonly ["workspace", "global"];
    };
    readonly config: {
      readonly supported: false;
    };
  };
  readonly paired_skills: readonly [
    {
      readonly name: typeof PAIRED_SKILL_NAME;
      readonly relative_source_dir: typeof PAIRED_SKILL_RELATIVE_DIR;
      readonly tree_digest: string;
    },
  ];
  readonly capabilities: readonly string[];
  readonly schemas: readonly string[];
}

function detectTargetPlatform(): string {
  const platform = process.platform === "darwin" ? "darwin" : process.platform;
  const arch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "amd64" : process.arch;
  return `${platform}/${arch}`;
}

export function buildTideContract(version: string): TideContractDocument {
  return {
    schema: "tide.contract/v1",
    tide_version: "1.0",
    tool: {
      name: "bulgasari",
      version,
      revision: null,
      target_platform: detectTargetPlatform(),
    },
    surfaces: {
      doctor: {
        supported: true,
        target_kind: "repo",
        target_flag: "--target",
      },
      receipt: {
        supported: true,
        commands: ["critique", "capture", "golden"],
        modes: ["stdout", "file"],
      },
      mcp: {
        supported: false,
      },
      service: {
        supported: false,
        transport: "none",
      },
      clean: {
        supported: true,
        scopes: ["workspace", "global"],
      },
      config: {
        supported: false,
      },
    },
    paired_skills: [
      {
        name: PAIRED_SKILL_NAME,
        relative_source_dir: PAIRED_SKILL_RELATIVE_DIR,
        tree_digest: EMBEDDED_USE_BULGASARI_DIGEST,
      },
    ],
    capabilities: [...STAGE1_CAPABILITIES],
    schemas: [...STAGE1_SCHEMAS],
  };
}
