import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkStudio, type StudioProblem } from "../../scripts/checks/studio.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type RegistryShape = Record<string, unknown>;

function studioRoot(registry: RegistryShape, pages: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), "inab-studio-"));
  roots.push(root);
  const pagesDirectory = path.join(root, "src/ui/studio/pages");
  mkdirSync(pagesDirectory, { recursive: true });
  writeFileSync(path.join(root, "src/ui/studio/registry.json"), JSON.stringify(registry), "utf8");
  for (const [name, layouts] of Object.entries(pages)) {
    writeFileSync(
      path.join(pagesDirectory, name),
      `<!doctype html><meta name="layouts" content="${layouts}"><title>Mockup</title>`,
      "utf8",
    );
  }
  return root;
}

const shared = { goals: ["Money is clear at a glance."], rules: [], proposed: [], rejected: [] };

const draftDesign = {
  id: "ledger",
  title: "Three pane ledger",
  line: "A source list, a table of money, and a panel of detail.",
  file: "ledger.html",
  kind: "draft",
  status: "for owner",
  date: "2026-11-22",
  layouts: [{ key: "panel", title: "Panel always open", status: "draft" }],
};

const missingSurface = {
  id: "plan",
  title: "Plan",
  line: "The envelope budget for a month.",
  status: "missing",
  note: "Waits for the budget itself.",
};

function messages(problems: readonly StudioProblem[]): string[] {
  return problems.map((problem) => problem.message);
}

describe("studio registry", () => {
  it("accepts a draft design and a surface that waits for it", () => {
    const root = studioRoot(
      { shared, surfaces: [missingSurface], designs: [draftDesign] },
      { "ledger.html": "panel" },
    );
    expect(checkStudio(root, false).problems).toEqual([]);
  });

  it("reports a design file that nothing lists", () => {
    const root = studioRoot({ shared, surfaces: [], designs: [] }, { "stray.html": "one" });
    expect(messages(checkStudio(root, false).problems)).toContain("Design file has no entry.");
  });

  it("reports a layout that its file does not declare", () => {
    const root = studioRoot(
      { shared, surfaces: [missingSurface], designs: [draftDesign] },
      { "ledger.html": "other" },
    );
    expect(messages(checkStudio(root, false).problems)).toContain(
      "design ledger layout panel is not defined in its file.",
    );
  });

  it("refuses a locked look that points at a design the owner has not locked", () => {
    const surface = {
      ...missingSurface,
      status: "off",
      locked: { design: "ledger", layout: "panel" },
    };
    const root = studioRoot(
      { shared, surfaces: [surface], designs: [draftDesign] },
      { "ledger.html": "panel" },
    );
    expect(messages(checkStudio(root, false).problems)).toContain(
      "surface plan points to a design that is not locked.",
    );
  });

  it("refuses a locked layout that no surface uses", () => {
    const design = {
      ...draftDesign,
      kind: "locked",
      verdict: "The owner chose it on November 22, 2026.",
      layouts: [{ key: "panel", title: "Panel always open", status: "locked" }],
    };
    const root = studioRoot(
      { shared, surfaces: [missingSurface], designs: [design] },
      { "ledger.html": "panel" },
    );
    expect(messages(checkStudio(root, false).problems)).toContain(
      "design ledger layout panel is locked but no surface uses it.",
    );
  });

  it("refuses a file name, a flag, or a code identifier in words the owner reads", () => {
    const surface = { ...missingSurface, line: "Opens registry.json for review." };
    const flagged = {
      ...missingSurface,
      id: "accounts",
      title: "Accounts",
      line: "Pass --confirm to save.",
    };
    const named = {
      ...missingSurface,
      id: "register",
      title: "Register",
      line: "Shows readyToAssign.",
    };
    const root = studioRoot(
      { shared, surfaces: [surface, flagged, named], designs: [draftDesign] },
      { "ledger.html": "panel" },
    );
    const reported = messages(checkStudio(root, false).problems);
    expect(reported).toContain("surface plan line contains a path or code pattern.");
    expect(reported).toContain("surface accounts line contains a path or code pattern.");
    expect(reported).toContain("surface register line contains a path or code pattern.");
  });

  it("refuses a surface that is not built and says nothing about what it waits for", () => {
    const surface = { id: "plan", title: "Plan", line: "The envelope budget.", status: "missing" };
    const root = studioRoot(
      { shared, surfaces: [surface], designs: [draftDesign] },
      { "ledger.html": "panel" },
    );
    expect(messages(checkStudio(root, false).problems)).toContain("surface plan has no note.");
  });
});
