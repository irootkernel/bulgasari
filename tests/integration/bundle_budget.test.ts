import { describe, expect, it } from "vitest";
import { MAX_HAERYONG_BUNDLE_BYTES } from "../../src/bundle/index.js";

describe("bulgasari Haeryong bundle boundary constants", () => {
  it("enforces the 25 MiB bundle budget ceiling", () => {
    expect(MAX_HAERYONG_BUNDLE_BYTES).toBe(25 * 1024 * 1024);
  });
});
