import { createServer } from "node:http";
import { existsSync, readFileSync, watch } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { resolveStudioFile } from "./studio-serve-resolve.ts";
import type { StudioResult } from "./checks/studio.ts";

const ROOT = process.cwd();
const STUDIO = path.join(ROOT, "src/ui/studio");
const CHECK_MODULE = path.join(import.meta.dirname, "checks/studio.ts");
const PORT = 5181;

const TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
]);

type CheckModule = {
  readonly checkStudio: (root: string, write: boolean) => StudioResult;
};

/**
 * Loads the check module afresh on every build. The unique address defeats the
 * module cache, so editing the build script takes effect without a restart.
 */
async function loadCheck(): Promise<CheckModule["checkStudio"]> {
  const address = `${pathToFileURL(CHECK_MODULE).href}?at=${Date.now()}`;
  const loaded = (await import(address)) as CheckModule;
  return loaded.checkStudio;
}

async function build(): Promise<void> {
  try {
    const checkStudio = await loadCheck();
    const result = checkStudio(ROOT, true);
    for (const problem of result.problems) {
      console.error(`${problem.file}: ${problem.message}`);
    }
    if (result.problems.length === 0) console.log("Studio rebuilt.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "The build script could not be loaded.");
  }
}

await build();

createServer((request, response) => {
  const requested = new URL(request.url ?? "/", `http://localhost:${PORT}`).pathname;
  const file = resolveStudioFile(STUDIO, requested);
  if (file === null) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found in the Studio folder.");
    return;
  }
  /**
   * The file is read before the heading is sent, so a read that fails answers with a
   * failure instead of escaping the request and stopping the whole server.
   */
  let body: Buffer;
  try {
    body = readFileSync(file);
  } catch {
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end("The Studio could not read that file.");
    return;
  }
  const type = TYPES.get(path.extname(file)) ?? "application/octet-stream";
  response.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  response.end(body);
}).listen(PORT, "127.0.0.1", () => {
  console.log(`Studio at http://localhost:${PORT}/`);
});

const WATCHED = [path.join(STUDIO, "pages"), STUDIO, path.dirname(CHECK_MODULE)];
let pending: NodeJS.Timeout | undefined;
for (const directory of WATCHED) {
  if (!existsSync(directory)) continue;
  watch(directory, (_event, name) => {
    if (name === "index.html") return;
    clearTimeout(pending);
    pending = setTimeout(() => void build(), 120);
  });
}
