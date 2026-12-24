import { describe, expect, it } from "vitest";
import { runCli, VERSION } from "../../src/cli/main.js";
import {
  EMBEDDED_USE_BULGASARI_DIGEST,
  parseFlatRepoConfigText,
  STAGE1_CAPABILITIES,
  TideError,
} from "../../src/tide/index.js";

function invokeSync(args: readonly string[], cwd?: string, env?: NodeJS.ProcessEnv) {
  let stdout = "";
  let stderr = "";
  const code = runCli(
    args,
    {
      writeStdout: (chunk) => {
        stdout += chunk;
      },
      writeStderr: (chunk) => {
        stderr += chunk;
      },
    },
    {
      ...(cwd !== undefined ? { cwd } : {}),
      ...(env !== undefined ? { env } : {}),
    },
  );
  return { code, stdout, stderr };
}

describe("bulgasari TIDE-CLI version, contract, help, and flat config.yaml", () => {
  it("emits exact 1-line human version and bare-SemVer --json payload in any option position", () => {
    const human = invokeSync(["version"]);
    expect(human.code).toBe(0);
    expect(human.stdout).toBe(`bulgasari v${VERSION}\n`);
    expect(human.stderr).toBe("");

    const flagVersion = invokeSync(["--version"]);
    expect(flagVersion.code).toBe(0);
    expect(flagVersion.stdout).toBe(`bulgasari v${VERSION}\n`);

    const postJson = invokeSync(["version", "--json"]);
    expect(postJson.code).toBe(0);
    expect(postJson.stderr).toBe("");
    const parsed = JSON.parse(postJson.stdout);
    expect(parsed).toEqual({ name: "bulgasari", version: VERSION });
    expect(parsed.version.startsWith("v")).toBe(false);

    const preJson = invokeSync(["--json", "version"]);
    expect(preJson.code).toBe(0);
    expect(JSON.parse(preJson.stdout)).toEqual({ name: "bulgasari", version: VERSION });
  });

  it("emits 6-surface tide.contract/v1 with honest Stage 1 capabilities and rejects --contract without --json", () => {
    const bad = invokeSync(["version", "--contract"]);
    expect(bad.code).toBe(2);
    expect(bad.stdout).toBe("");
    expect(bad.stderr).toContain("--contract requires --json");

    const ok = invokeSync(["--contract", "--json", "version"]);
    expect(ok.code).toBe(0);
    expect(ok.stderr).toBe("");
    const contract = JSON.parse(ok.stdout);
    expect(contract.schema).toBe("tide.contract/v1");
    expect(contract.tide_version).toBe("1.0");
    expect(contract.tool.name).toBe("bulgasari");
    expect(contract.tool.version).toBe(VERSION);
    expect(Object.keys(contract.surfaces).sort()).toEqual([
      "clean",
      "config",
      "doctor",
      "mcp",
      "receipt",
      "service",
    ]);
    expect(contract.surfaces.mcp).toEqual({ supported: false });
    expect(contract.surfaces.config).toEqual({ supported: false });
    expect(contract.surfaces.service).toEqual({ supported: false, transport: "none" });
    expect(contract.surfaces.doctor).toEqual({
      supported: true,
      target_kind: "repo",
      target_flag: "--target",
    });
    expect(contract.surfaces.receipt).toEqual({
      supported: true,
      commands: ["critique", "capture", "golden"],
      modes: ["stdout", "file"],
    });
    expect(contract.surfaces.clean).toEqual({
      supported: true,
      scopes: ["workspace", "global"],
    });
    expect(contract.capabilities).toEqual([...STAGE1_CAPABILITIES]);
    expect(contract.capabilities).not.toContain("ui-storyboard/v1");
    expect(contract.capabilities).not.toContain("ui-cross-platform-parity/v1");
    expect(contract.paired_skills).toEqual([
      {
        name: "use-bulgasari",
        relative_source_dir: "skills/use-bulgasari",
        tree_digest: EMBEDDED_USE_BULGASARI_DIGEST,
      },
    ]);
  });

  it("emits tide.error/v1 on stdout when invalid usage occurs in --contract --json mode", () => {
    const errRes = invokeSync(["version", "--contract", "--json", "--bogus"]);
    expect(errRes.code).toBe(2);
    expect(errRes.stderr).toBe("");
    const payload = JSON.parse(errRes.stdout);
    expect(payload.schema).toBe("tide.error/v1");
    expect(payload.tool).toEqual({ name: "bulgasari", version: VERSION });
    expect(payload.error.code).toBe("INVALID_USAGE");
    expect(payload.error.retryable).toBe(false);

    const dupTarget = invokeSync(["doctor", "--json", "-C", "/tmp/a", "--target", "/tmp/b"]);
    expect(dupTarget.code).toBe(2);
    expect(JSON.parse(dupTarget.stdout).error.code).toBe("INVALID_USAGE");
  });

  it("supports help topics and read-only doctor without -C/--target", () => {
    expect(invokeSync(["--help"]).code).toBe(0);
    expect(invokeSync(["help", "version"]).code).toBe(0);
    expect(invokeSync(["help", "nonexistent"]).code).toBe(2);

    const doc = invokeSync(["doctor", "--contract", "--json"]);
    expect(doc.code).toBe(0);
    const parsed = JSON.parse(doc.stdout);
    expect(parsed.schema).toBe("tide.doctor/v1");
    expect(parsed.target).toEqual({ kind: "none", root: null });
    expect(parsed.service_state).toBe("not_applicable");
    expect(Array.isArray(parsed.remediation)).toBe(true);
    expect(["ready", "degraded"]).toContain(parsed.status);

    const humanDoc = invokeSync(["doctor"]);
    expect(humanDoc.code).toBe(0);
    expect(humanDoc.stdout.split("\n")[0]).toMatch(
      new RegExp(`^bulgasari v${VERSION} — (ready|degraded|blocked) \\(service: n/a\\)$`),
    );

    // Clean without selector must refuse with exit 2
    const noSelectorClean = invokeSync(["clean"]);
    expect(noSelectorClean.code).toBe(2);
    expect(noSelectorClean.stderr).toMatch(/^bulgasari: /);
  });

  it("enforces strict flat /config.yaml grammar", () => {
    const valid = parseFlatRepoConfigText(
      Buffer.from(
        "# comment\nschema: aquarium.repo-config/v1\nisolation_dir: /Volumes/RootKernel/RootKernel/_scratch/bulgasari\n",
        "utf8",
      ),
    );
    expect(valid).toEqual({
      schema: "aquarium.repo-config/v1",
      isolation_dir: "/Volumes/RootKernel/RootKernel/_scratch/bulgasari",
    });

    // Reject UTF-8 BOM
    expect(() =>
      parseFlatRepoConfigText(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("schema: aquarium.repo-config/v1\n")])),
    ).toThrow(TideError);

    // Reject bare \r
    expect(() =>
      parseFlatRepoConfigText(Buffer.from("schema: aquarium.repo-config/v1\risolation_dir: /tmp/x\n")),
    ).toThrow(TideError);

    // Reject nested YAML indentation
    expect(() =>
      parseFlatRepoConfigText(Buffer.from("schema: aquarium.repo-config/v1\n  nested: value\n")),
    ).toThrow(TideError);

    // Reject duplicate keys
    expect(() =>
      parseFlatRepoConfigText(
        Buffer.from("isolation_dir: /tmp/a\nisolation_dir: /tmp/b\n"),
      ),
    ).toThrow(TideError);

    // Reject relative isolation_dir and .. segments
    expect(() =>
      parseFlatRepoConfigText(Buffer.from("isolation_dir: relative/path\n")),
    ).toThrow(TideError);
    expect(() =>
      parseFlatRepoConfigText(Buffer.from("isolation_dir: /tmp/../escape\n")),
    ).toThrow(TideError);
  });
});
