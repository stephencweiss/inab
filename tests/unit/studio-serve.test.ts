import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveStudioFile } from "../../scripts/studio-serve-resolve.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function studioFolder(): string {
  const root = mkdtempSync(path.join(tmpdir(), "inab-serve-"));
  roots.push(root);
  mkdirSync(path.join(root, "pages"), { recursive: true });
  writeFileSync(path.join(root, "index.html"), "<!doctype html>", "utf8");
  writeFileSync(path.join(root, "pages/one.html"), "<!doctype html>", "utf8");
  return root;
}

describe("resolveStudioFile", () => {
  it("gives the home page for the root address", () => {
    const root = studioFolder();
    expect(resolveStudioFile(root, "/")).toBe(path.join(root, "index.html"));
  });

  it("gives the file for a page address", () => {
    const root = studioFolder();
    expect(resolveStudioFile(root, "/pages/one.html")).toBe(path.join(root, "pages/one.html"));
  });

  it("gives nothing for a folder that holds no home page", () => {
    const root = studioFolder();
    expect(resolveStudioFile(root, "/pages")).toBeNull();
    expect(resolveStudioFile(root, "/pages/")).toBeNull();
  });

  it("gives the home page of a folder that holds one", () => {
    const root = studioFolder();
    writeFileSync(path.join(root, "pages/index.html"), "<!doctype html>", "utf8");
    expect(resolveStudioFile(root, "/pages")).toBe(path.join(root, "pages/index.html"));
  });

  it("gives nothing for a file that is not there", () => {
    const root = studioFolder();
    expect(resolveStudioFile(root, "/pages/missing.html")).toBeNull();
  });

  it("gives nothing for an address that climbs out of the folder", () => {
    const root = studioFolder();
    expect(resolveStudioFile(root, "/../package.json")).toBeNull();
  });
});
