import { describe, expect, it } from "vitest";
import { runCli, VERSION } from "../../src/cli/main.js";

describe("bulgasari TIDE-CLI bootstrap version surface", () => {
  it("emits exact 1-line human version and bare-SemVer --json payload", () => {
    let stdout = "";
    let stderr = "";
    const code = runCli(["version"], {
      writeStdout: (chunk) => {
        stdout += chunk;
      },
      writeStderr: (chunk) => {
        stderr += chunk;
      },
    });
    expect(code).toBe(0);
    expect(stdout).toBe(`bulgasari v${VERSION}\n`);
    expect(stderr).toBe("");

    stdout = "";
    const jsonCode = runCli(["version", "--json"], {
      writeStdout: (chunk) => {
        stdout += chunk;
      },
      writeStderr: (chunk) => {
        stderr += chunk;
      },
    });
    expect(jsonCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({ name: "bulgasari", version: VERSION });
  });
});
