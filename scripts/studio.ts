import { checkStudio } from "./checks/studio.ts";

const write = process.argv.includes("--write");
const result = checkStudio(process.cwd(), write);

for (const problem of result.problems) {
  console.error(`${problem.file}: ${problem.message}`);
}
if (result.problems.length > 0) process.exit(1);
if (write) console.log("Studio home page written.");
