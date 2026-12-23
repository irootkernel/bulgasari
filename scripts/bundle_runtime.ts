#!/usr/bin/env bun
/**
 * Pre-bundles the Bulgasari CLI into code-split ESM chunks for fast cold-start release archives (`scripts/bundle_runtime.ts`).
 * - Bundles pure JS dependencies (`yaml`, `pngjs`, `pixelmatch`) into lazy-loaded chunks
 * - Keeps `playwright-core` external so Playwright's driver/protocol assets resolve from `runtime/node_modules`
 */

import fs from "node:fs";
import path from "node:path";

const outDirArg = process.argv[2];
if (!outDirArg) {
  process.stderr.write("Usage: bun scripts/bundle_runtime.ts <out-dir>\n");
  process.exit(2);
}

const repoRoot = path.resolve(import.meta.dir, "..");
const outDir = path.resolve(outDirArg);
fs.mkdirSync(outDir, { recursive: true });

const buildResult = await Bun.build({
  entrypoints: [path.join(repoRoot, "src", "cli", "main.ts")],
  outdir: outDir,
  target: "bun",
  format: "esm",
  splitting: true,
  minify: {
    whitespace: true,
    syntax: true,
    identifiers: false,
  },
  external: ["playwright-core"],
});

if (!buildResult.success) {
  for (const log of buildResult.logs) {
    process.stderr.write(`${String(log)}\n`);
  }
  process.exit(1);
}

const entryOut = path.join(outDir, "main.js");
if (!fs.existsSync(entryOut)) {
  process.stderr.write(`Expected bundled entrypoint missing: ${entryOut}\n`);
  process.exit(1);
}

process.stdout.write(
  JSON.stringify({
    ok: true,
    outdir: outDir,
    outputs: buildResult.outputs.map((o) => ({
      path: path.basename(o.path),
      kind: o.kind,
      size: o.size,
    })),
  }) + "\n",
);
