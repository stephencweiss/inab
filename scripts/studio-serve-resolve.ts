import { statSync } from "node:fs";
import path from "node:path";

/**
 * Turns a requested address into the file the Studio should send.
 *
 * Returns null when there is nothing to send: a missing file, a folder with no home page,
 * or an address that climbs out of the Studio folder. A folder resolves to its own home
 * page, because reading a folder raises EISDIR, and that failure escapes the request and
 * stops the whole server.
 *
 * @param studio Absolute path of the Studio folder.
 * @param requested Path part of the address, always starting with a slash.
 */
export function resolveStudioFile(studio: string, requested: string): string | null {
  const relative = requested === "/" ? "index.html" : requested.slice(1);
  const asked = path.resolve(studio, relative);
  if (asked !== studio && !asked.startsWith(studio + path.sep)) return null;
  const found = statSync(asked, { throwIfNoEntry: false });
  if (found?.isFile()) return asked;
  if (!found?.isDirectory()) return null;
  const home = path.join(asked, "index.html");
  return statSync(home, { throwIfNoEntry: false })?.isFile() ? home : null;
}
