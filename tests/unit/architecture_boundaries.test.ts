import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SRC_ROOT = path.join(REPO_ROOT, "src");

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (st.isFile() && name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

function extractStaticImports(sourceText: string): string[] {
  const imports: string[] = [];
  const staticRe = /^\s*(?:import|export)\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/gm;
  for (let m = staticRe.exec(sourceText); m !== null; m = staticRe.exec(sourceText)) {
    imports.push(m[1]!);
  }
  return imports;
}

describe("Clean Architecture inward dependency boundaries and CLI lazy-loading invariants", () => {
  it("keeps src/dna completely pure (zero playwright-core, pngjs, pixelmatch, tide, capture, critique, bundle, golden, or cli imports)", () => {
    const dnaFiles = collectTsFiles(path.join(SRC_ROOT, "dna"));
    expect(dnaFiles.length).toBeGreaterThanOrEqual(5);

    for (const file of dnaFiles) {
      const text = fs.readFileSync(file, "utf8");
      const specs = extractStaticImports(text);
      for (const spec of specs) {
        expect(spec).not.toBe("playwright-core");
        expect(spec).not.toBe("pngjs");
        expect(spec).not.toBe("pixelmatch");
        expect(spec).not.toMatch(/\.\.\/(?:tide|capture|critique|bundle|golden|cli)\b/);
      }
      expect(text).not.toContain('import("playwright-core")');
    }
  });

  it("forbids domain/application layers (capture, critique, golden, bundle) from depending on outer CLI or TIDE wire adapters", () => {
    for (const layer of ["capture", "critique", "golden", "bundle"]) {
      const files = collectTsFiles(path.join(SRC_ROOT, layer));
      for (const file of files) {
        const specs = extractStaticImports(fs.readFileSync(file, "utf8"));
        for (const spec of specs) {
          expect(
            spec,
            `${path.relative(REPO_ROOT, file)} must not import outer layer '${spec}'`,
          ).not.toMatch(/(?:^|\/)(?:tide|cli)(?:\/|$)/);
        }
      }
    }
  });

  it("keeps src/tide free of browser/PNG engines and visual domain modules", () => {
    const tideFiles = collectTsFiles(path.join(SRC_ROOT, "tide"));
    for (const file of tideFiles) {
      const specs = extractStaticImports(fs.readFileSync(file, "utf8"));
      for (const spec of specs) {
        expect(spec).not.toBe("playwright-core");
        expect(spec).not.toBe("pngjs");
        expect(spec).not.toBe("pixelmatch");
        expect(spec).not.toMatch(/(?:^|\/)(?:capture|critique|golden|bundle|cli)(?:\/|$)/);
      }
    }
  });

  it("enforces zero eager top-level domain/browser imports in src/cli/main.ts and keeps all src/*.ts modules modular (< 550 lines)", () => {
    for (const cliEntry of ["main.ts", "commands.ts"]) {
      const cliText = fs.readFileSync(path.join(SRC_ROOT, "cli", cliEntry), "utf8");
      const staticSpecs = extractStaticImports(cliText);
      for (const spec of staticSpecs) {
        expect(spec).not.toBe("playwright-core");
        expect(spec).not.toBe("pngjs");
        expect(spec).not.toBe("pixelmatch");
        expect(spec).not.toMatch(/\.\.\/(?:dna|capture|critique|golden|bundle)\b/);
      }
    }

    const allSrcFiles = collectTsFiles(SRC_ROOT);
    for (const file of allSrcFiles) {
      const lineCount = fs.readFileSync(file, "utf8").split(/\r?\n/).length;
      expect(
        lineCount,
        `${path.relative(REPO_ROOT, file)} exceeds modular 550-line budget (${lineCount} lines)`,
      ).toBeLessThanOrEqual(550);
    }
  });
});
