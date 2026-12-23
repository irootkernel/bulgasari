import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCliAsync } from "../../src/cli/main.js";
import { loadTokensFromFileOrDir } from "../../src/dna/index.js";
import { getSanitizedGitEnv, safeRealpath } from "../../src/tide/index.js";

describe("bulgasari extract-style CLI and doctor design/tokens schema integration", () => {
  const tempDirs: string[] = [];

  function makeTempDir(prefix: string): string {
    const dir = fs.mkdtempSync(path.join(safeRealpath(os.tmpdir()), `bulgasari-dna-${prefix}-`));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("extracts Design DNA from a rendered local HTML page into validated design/tokens/base.yaml and validates via doctor", async () => {
    const repo = makeTempDir("repo");
    const env = getSanitizedGitEnv();
    spawnSync("git", ["init", "-q", "-b", "main", repo], { env });

    const htmlPath = path.join(repo, "reference.html");
    fs.writeFileSync(
      htmlPath,
      `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <style>
    body {
      margin: 0;
      padding: 24px;
      background: #f6f7f9;
      color: #14171f;
      font-family: "Pretendard", "Inter", system-ui, sans-serif;
      font-size: 14px;
      line-height: 1.55;
      font-variant-numeric: tabular-nums;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #10131a; color: #f1f4fa; }
      .card { background: #181c26; border-color: #2b3245; }
    }
    .card {
      background: #ffffff;
      border: 1px solid #dfe3ec;
      border-radius: 16px;
      padding: 16px;
      display: flex;
      gap: 12px;
      width: 360px;
      height: 120px;
    }
    h1 { font-size: 26px; margin: 0; }
    button.btn {
      background: #0d9488;
      color: #ffffff;
      border: 0;
      border-radius: 8px;
      padding: 8px 16px;
    }
  </style>
</head>
<body>
  <section class="card">
    <h1>불가사리 디자인 DNA 계측</h1>
    <button class="btn">저장하기</button>
  </section>
</body>
</html>`,
      "utf8",
    );

    const outYaml = path.join(repo, "design", "tokens", "base.yaml");
    let stdout = "";
    let stderr = "";
    const code = await runCliAsync(
      ["extract-style", "-C", repo, "--from", htmlPath, "--out", outYaml, "--json"],
      {
        writeStdout: (c) => {
          stdout += c;
        },
        writeStderr: (c) => {
          stderr += c;
        },
      },
      { cwd: repo },
    );

    expect(code).toBe(0);
    expect(stderr).toBe("");
    const parsedJson = JSON.parse(stdout);
    expect(parsedJson.schema).toBe("bulgasari.tokens/v1");
    expect(fs.existsSync(outYaml)).toBe(true);

    const loaded = loadTokensFromFileOrDir(path.join(repo, "design", "tokens"));
    expect(loaded.schema).toBe("bulgasari.tokens/v1");

    // Verify `bulgasari doctor -C <repo> --json` validates `repo.design_tokens_schema`
    stdout = "";
    const docCode = await runCliAsync(
      ["doctor", "-C", repo, "--json"],
      {
        writeStdout: (c) => {
          stdout += c;
        },
        writeStderr: (c) => {
          stderr += c;
        },
      },
    );
    expect(docCode).toBe(0);
    const docPayload = JSON.parse(stdout);
    const repoCheck = docPayload.checks.find(
      (c: { id: string }) => c.id === "repo.design_tokens_schema",
    );
    expect(repoCheck?.status).toBe("pass");
  });
});
