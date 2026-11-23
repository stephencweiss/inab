import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type StudioProblem = {
  readonly file: string;
  readonly message: string;
};

export type StudioResult = {
  readonly problems: readonly StudioProblem[];
  readonly page: string;
};

const SURFACE_STATUSES = ["matches", "off", "missing"] as const;
const DESIGN_KINDS = ["draft", "locked", "archive"] as const;
const DESIGN_STATUSES = ["for owner", "superseded", "rejected"] as const;
const LAYOUT_STATUSES = ["locked", "later option", "draft", "superseded", "rejected"] as const;

const REGISTRY_PATH = "src/ui/studio/registry.json";
const PAGES_DIRECTORY = "src/ui/studio/pages";
const HOME_PATH = "src/ui/studio/index.html";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Plain-words rule. Titles, lines, and written choices describe the product to
 * its owner, so they must not carry file names, flags, or code identifiers.
 */
const CODE_PATTERNS: readonly RegExp[] = [
  /`/,
  /[a-z]\.(ts|tsx|js|mjs|cjs|json|html|css|sqlite|csv|md|sh)\b/i,
  /\w\/\w/,
  /[.~]\//,
  /[a-z][A-Z]/,
  /\b(npm|node|sqlite|drizzle|eslint|vitest|json)\b/i,
  /--[a-z]/,
  /[{}<>]|=>/,
];

type Layout = { key: string; title: string; status: string };
type Design = {
  id: string;
  title: string;
  line: string;
  file: string;
  kind: string;
  date: string;
  status?: string;
  verdict?: string;
  layouts: Layout[];
};
type LockedLook = { design: string; layout: string };
type Surface = {
  id: string;
  title: string;
  line: string;
  status: string;
  later?: boolean;
  note?: string;
  evidence?: string;
  locked?: LockedLook;
  options?: { design: string; layout: string; note: string }[];
  rules?: string[];
  proposed?: string[];
  questions?: string[];
};
type Shared = { goals: string[]; rules: string[]; proposed: string[]; rejected: string[] };
type Registry = { shared: Shared; surfaces: Surface[]; designs: Design[] };

export function checkStudio(root: string, write: boolean): StudioResult {
  const registryFile = path.join(root, REGISTRY_PATH);
  if (!existsSync(registryFile)) {
    return { problems: [{ file: REGISTRY_PATH, message: "Registry is missing." }], page: "" };
  }
  let registry: Registry;
  try {
    registry = JSON.parse(readFileSync(registryFile, "utf8")) as Registry;
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unreadable";
    return { problems: [{ file: REGISTRY_PATH, message: reason }], page: "" };
  }

  const problems = [
    ...sharedProblems(registry.shared),
    ...designProblems(root, registry.designs),
    ...surfaceProblems(registry),
  ];

  const page = renderHome(registry);
  if (write && problems.length === 0) {
    writeFileSync(path.join(root, HOME_PATH), page, "utf8");
  }
  return { problems, page };
}

function sharedProblems(shared: Shared | undefined): StudioProblem[] {
  if (shared === undefined) return [{ file: REGISTRY_PATH, message: "Shared section is missing." }];
  const problems: StudioProblem[] = [];
  for (const name of ["goals", "rules", "proposed", "rejected"] as const) {
    const entries = shared[name];
    if (!Array.isArray(entries)) {
      problems.push({ file: REGISTRY_PATH, message: `Shared ${name} is missing.` });
      continue;
    }
    entries.forEach((entry, index) => {
      problems.push(...wordProblems(`shared ${name} ${index + 1}`, entry));
    });
  }
  return problems;
}

type Rule<T> = {
  readonly when: (entry: T) => boolean;
  readonly message: string;
};

const DESIGN_RULES: readonly Rule<Design>[] = [
  {
    when: (d) => !DATE_PATTERN.test(d.date ?? ""),
    message: "has a date that is not a calendar date.",
  },
  {
    when: (d) => !DESIGN_KINDS.includes(d.kind as (typeof DESIGN_KINDS)[number]),
    message: "has an unknown kind.",
  },
  {
    when: (d) =>
      d.status !== undefined &&
      !DESIGN_STATUSES.includes(d.status as (typeof DESIGN_STATUSES)[number]),
    message: "has an unknown status.",
  },
  { when: (d) => d.kind !== "draft" && (d.verdict ?? "").length === 0, message: "has no verdict." },
];

const SURFACE_RULES: readonly Rule<Surface>[] = [
  {
    when: (s) => !SURFACE_STATUSES.includes(s.status as (typeof SURFACE_STATUSES)[number]),
    message: "has an unknown status.",
  },
  { when: (s) => s.status !== "matches" && (s.note ?? "").length === 0, message: "has no note." },
  {
    when: (s) => s.status === "matches" && (s.evidence ?? "").length === 0,
    message: "has no evidence.",
  },
  {
    when: (s) => s.locked === undefined && s.status !== "missing",
    message: "has no locked look and is not missing.",
  },
  {
    when: (s) => s.later === true && s.locked !== undefined,
    message: "is later work and must have no locked look.",
  },
];

function brokenRules<T>(where: string, rules: readonly Rule<T>[], entry: T): StudioProblem[] {
  return rules
    .filter((rule) => rule.when(entry))
    .map((rule) => ({ file: REGISTRY_PATH, message: `${where} ${rule.message}` }));
}

function missingFields(where: string, entry: object, fields: readonly string[]): StudioProblem[] {
  const record = entry as Record<string, unknown>;
  return fields
    .filter((field) => {
      const value = record[field];
      return typeof value !== "string" || value.length === 0;
    })
    .map((field) => ({ file: REGISTRY_PATH, message: `${where} has no ${field}.` }));
}

function designProblems(root: string, designs: Design[] | undefined): StudioProblem[] {
  if (!Array.isArray(designs)) return [{ file: REGISTRY_PATH, message: "Designs are missing." }];
  const problems: StudioProblem[] = [];
  const listed = new Set<string>();

  for (const design of designs) {
    const where = `design ${design.id ?? "without an identifier"}`;
    problems.push(
      ...missingFields(where, design, ["id", "title", "line", "file", "kind", "date"]),
      ...wordProblems(`${where} title`, design.title),
      ...wordProblems(`${where} line`, design.line),
      ...brokenRules(where, DESIGN_RULES, design),
      ...designFileProblems(root, where, design, listed),
    );
  }

  for (const entry of pageFiles(path.join(root, PAGES_DIRECTORY))) {
    if (!listed.has(entry)) {
      problems.push({ file: `${PAGES_DIRECTORY}/${entry}`, message: "Design file has no entry." });
    }
  }
  return problems;
}

function designFileProblems(
  root: string,
  where: string,
  design: Design,
  listed: Set<string>,
): StudioProblem[] {
  if (typeof design.file !== "string" || design.file.length === 0) return [];
  listed.add(design.file);
  const pageFile = path.join(root, PAGES_DIRECTORY, design.file);
  if (!existsSync(pageFile)) {
    return [{ file: REGISTRY_PATH, message: `${where} points to a file that is missing.` }];
  }
  return layoutProblems(where, design, readLayoutKeys(pageFile));
}

function layoutProblems(
  where: string,
  design: Design,
  declared: readonly string[],
): StudioProblem[] {
  const problems: StudioProblem[] = [];
  if (!Array.isArray(design.layouts) || design.layouts.length === 0) {
    return [{ file: REGISTRY_PATH, message: `${where} has no layouts.` }];
  }
  for (const layout of design.layouts) {
    if (!LAYOUT_STATUSES.includes(layout.status as (typeof LAYOUT_STATUSES)[number])) {
      problems.push({
        file: REGISTRY_PATH,
        message: `${where} layout ${layout.key} has an unknown status.`,
      });
    }
    problems.push(...wordProblems(`${where} layout ${layout.key} title`, layout.title));
    if (!declared.includes(layout.key)) {
      problems.push({
        file: REGISTRY_PATH,
        message: `${where} layout ${layout.key} is not defined in its file.`,
      });
    }
  }
  return problems;
}

function surfaceProblems(registry: Registry): StudioProblem[] {
  const surfaces = registry.surfaces;
  if (!Array.isArray(surfaces)) return [{ file: REGISTRY_PATH, message: "Surfaces are missing." }];
  const problems: StudioProblem[] = [];
  const used = new Set<string>();

  for (const surface of surfaces) {
    const where = `surface ${surface.id ?? "without an identifier"}`;
    problems.push(
      ...missingFields(where, surface, ["id", "title", "line", "status"]),
      ...wordProblems(`${where} title`, surface.title),
      ...wordProblems(`${where} line`, surface.line),
      ...writtenChoiceProblems(where, surface),
      ...brokenRules(where, SURFACE_RULES, surface),
    );
    if (surface.locked !== undefined) {
      used.add(`${surface.locked.design}/${surface.locked.layout}`);
      problems.push(...lockedLookProblems(where, registry.designs, surface.locked));
    }
  }

  problems.push(...unusedLockedLayouts(registry.designs ?? [], used));
  return problems;
}

function writtenChoiceProblems(where: string, surface: Surface): StudioProblem[] {
  const problems: StudioProblem[] = [];
  for (const name of ["rules", "proposed", "questions"] as const) {
    (surface[name] ?? []).forEach((entry, index) => {
      problems.push(...wordProblems(`${where} ${name} ${index + 1}`, entry));
    });
  }
  return problems;
}

function unusedLockedLayouts(
  designs: readonly Design[],
  used: ReadonlySet<string>,
): StudioProblem[] {
  const problems: StudioProblem[] = [];
  for (const design of designs) {
    for (const layout of design.layouts ?? []) {
      if (layout.status === "locked" && !used.has(`${design.id}/${layout.key}`)) {
        problems.push({
          file: REGISTRY_PATH,
          message: `design ${design.id} layout ${layout.key} is locked but no surface uses it.`,
        });
      }
    }
  }
  return problems;
}

function lockedLookProblems(where: string, designs: Design[], locked: LockedLook): StudioProblem[] {
  const design = (designs ?? []).find((entry) => entry.id === locked.design);
  if (design === undefined) {
    return [{ file: REGISTRY_PATH, message: `${where} points to a design that does not exist.` }];
  }
  if (design.kind !== "locked") {
    return [{ file: REGISTRY_PATH, message: `${where} points to a design that is not locked.` }];
  }
  const layout = (design.layouts ?? []).find((entry) => entry.key === locked.layout);
  if (layout === undefined) {
    return [{ file: REGISTRY_PATH, message: `${where} points to a layout that does not exist.` }];
  }
  if (layout.status !== "locked") {
    return [
      { file: REGISTRY_PATH, message: `${where} points to a layout that is not marked locked.` },
    ];
  }
  return [];
}

function wordProblems(where: string, text: string | undefined): StudioProblem[] {
  if (typeof text !== "string" || text.trim().length === 0) {
    return [{ file: REGISTRY_PATH, message: `${where} is empty.` }];
  }
  for (const pattern of CODE_PATTERNS) {
    if (pattern.test(text)) {
      return [{ file: REGISTRY_PATH, message: `${where} contains a path or code pattern.` }];
    }
  }
  return [];
}

function readLayoutKeys(pageFile: string): string[] {
  const source = readFileSync(pageFile, "utf8");
  const match = /<meta\s+name="layouts"\s+content="([^"]*)"/i.exec(source);
  const declared = match?.[1];
  if (declared === undefined) return [];
  return declared
    .split(",")
    .map((key) => key.trim())
    .filter((key) => key.length > 0);
}

function pageFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter((entry) => entry.endsWith(".html"));
}

function escape(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function list(title: string, entries: readonly string[]): string {
  if (entries.length === 0) return "";
  const items = entries.map((entry) => `<li>${escape(entry)}</li>`).join("");
  return `<div class="list"><h4>${escape(title)}</h4><ul>${items}</ul></div>`;
}

type TodoEntry = {
  readonly kind: "design" | "surface";
  readonly tag: string;
  readonly text: string;
};

function todoEntries(designs: readonly Design[], surfaces: readonly Surface[]): TodoEntry[] {
  const entries: TodoEntry[] = designs
    .filter((design) => design.kind === "draft")
    .map((design) => ({
      kind: "design" as const,
      tag: design.title,
      text: "Waiting for your review.",
    }));

  for (const surface of surfaces) {
    if (surface.later === true) continue;
    const tag = surface.title;
    if (surface.locked === undefined) {
      entries.push({ kind: "surface", tag, text: "Needs a design." });
    } else if (surface.status !== "matches") {
      entries.push({
        kind: "surface",
        tag,
        text: `Does not match its locked look yet. ${surface.note ?? ""}`.trim(),
      });
    }
    for (const question of surface.questions ?? []) {
      entries.push({ kind: "surface", tag, text: question });
    }
  }
  return entries;
}

function renderHome(registry: Registry): string {
  const designs = registry.designs ?? [];
  const surfaces = registry.surfaces ?? [];
  const byId = new Map(designs.map((design) => [design.id, design]));

  const todo = todoEntries(designs, surfaces);

  const surfaceCards = surfaces
    .filter((surface) => surface.later !== true)
    .map((surface) => {
      const design = surface.locked === undefined ? undefined : byId.get(surface.locked.design);
      const look =
        design === undefined || surface.locked === undefined
          ? `<p class="look">Needs a design.</p>`
          : `<p class="look">Locked look: <a href="pages/${escape(design.file)}?variant=${escape(surface.locked.layout)}">${escape(design.title)}</a></p>`;
      return `<section class="card">
  <h3>${escape(surface.title)} <span class="badge ${escape(surface.status)}">${escape(surface.status)}</span></h3>
  <p>${escape(surface.line)}</p>
  ${look}
  ${surface.note === undefined ? "" : `<p class="note">${escape(surface.note)}</p>`}
  ${surface.evidence === undefined ? "" : `<p class="note">Evidence: ${escape(surface.evidence)}</p>`}
  ${list("Confirmed", surface.rules ?? [])}
  ${list("Proposed", surface.proposed ?? [])}
  ${list("Open questions", surface.questions ?? [])}
</section>`;
    })
    .join("\n");

  const later = surfaces
    .filter((surface) => surface.later === true)
    .map(
      (surface) => `<li><strong>${escape(surface.title)}</strong> — ${escape(surface.line)}</li>`,
    )
    .join("");

  const designCards = designs
    .map((design) => {
      const layouts = (design.layouts ?? [])
        .map(
          (layout) =>
            `<li><a href="pages/${escape(design.file)}?variant=${escape(layout.key)}">${escape(layout.title)}</a> <span class="badge ${escape(layout.status.replace(" ", "-"))}">${escape(layout.status)}</span></li>`,
        )
        .join("");
      return `<section class="card">
  <h3>${escape(design.title)} <span class="badge ${escape(design.kind)}">${escape(design.kind)}</span></h3>
  <p>${escape(design.line)}</p>
  <p class="note">${escape(design.date)}${design.verdict === undefined ? "" : ` — ${escape(design.verdict)}`}</p>
  <ul>${layouts}</ul>
</section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>INAB Studio</title>
<style>
:root { color-scheme: light dark; --ink: #1c1c1e; --paper: #f6f5f1; --card: #ffffff; --line: #d8d4cb; --quiet: #6b675f; --mark: #0f6f6a; --warn: #a8600d; }
@media (prefers-color-scheme: dark) { :root { --ink: #ececec; --paper: #17171a; --card: #1f1f23; --line: #35353b; --quiet: #9b968d; --mark: #4cc0b6; --warn: #d79a3a; } }
* { box-sizing: border-box; }
body { margin: 0; padding: 2rem 1.5rem 4rem; background: var(--paper); color: var(--ink); font: 15px/1.5 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif; }
main { max-width: 68rem; margin: 0 auto; }
h1 { font-size: 1.6rem; margin: 0 0 .25rem; }
h2 { font-size: 1.1rem; margin: 2.5rem 0 .75rem; }
h3 { font-size: 1rem; margin: 0 0 .35rem; }
h4 { font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; color: var(--quiet); margin: .9rem 0 .25rem; }
p { margin: .25rem 0; }
.lede { color: var(--quiet); }
.grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fill, minmax(21rem, 1fr)); }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 1rem 1.1rem; }
.note { color: var(--quiet); font-size: .9rem; }
.look a { color: var(--mark); }
ul { margin: .25rem 0; padding-left: 1.1rem; }
li { margin: .15rem 0; }
.badge { font-size: .72rem; text-transform: uppercase; letter-spacing: .05em; border: 1px solid var(--line); border-radius: 999px; padding: .1rem .5rem; color: var(--quiet); vertical-align: middle; }
.badge.matches, .badge.locked { color: var(--mark); border-color: var(--mark); }
.badge.off, .badge.draft, .badge.for-owner { color: var(--warn); border-color: var(--warn); }
.todo { background: var(--card); border: 1px solid var(--warn); border-radius: 10px; padding: 1rem 1.1rem; }
.todo ul { padding-left: 0; list-style: none; }
.todo li { display: grid; grid-template-columns: 11rem 1fr; gap: .25rem .75rem; margin: .4rem 0; align-items: baseline; }
.tag { font-size: .72rem; text-transform: uppercase; letter-spacing: .05em; color: var(--quiet); line-height: 1.35; }
.tag.design { color: var(--warn); }
</style>
</head>
<body>
<main>
<h1>INAB Studio</h1>
<p class="lede">What each part of INAB should look like, how far the build has come, and what is left. Every mockup uses invented data.</p>

<h2>To do</h2>
<div class="todo"><ul>${todo
    .map(
      (entry) =>
        `<li><span class="tag ${escape(entry.kind)}">${escape(entry.tag)}</span> ${escape(entry.text)}</li>`,
    )
    .join("")}</ul></div>

<h2>Across the app</h2>
<div class="card">
${list("Goals", registry.shared?.goals ?? [])}
${list("Confirmed", registry.shared?.rules ?? [])}
${list("Proposed", registry.shared?.proposed ?? [])}
${list("Rejected", registry.shared?.rejected ?? [])}
</div>

<h2>Surfaces</h2>
<div class="grid">
${surfaceCards}
</div>

<h2>Designs</h2>
<div class="grid">
${designCards}
</div>

<h2>Later</h2>
<div class="card"><ul>${later}</ul></div>
</main>
</body>
</html>
`;
}
