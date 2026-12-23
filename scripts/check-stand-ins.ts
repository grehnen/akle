// bun run stand-ins:check (after `vite build`)
// Checks that the built Worker holds no stand-in for the login email (the dev server's and the
// previews'), which would print or keep login codes. It must pass on every production build, and
// fails on a preview's.
import { readdir } from "node:fs/promises";
import { standInsIn } from "./deploy/standIns";

const bundleDirectory = new URL(
  "../.cloudflare/output/v1/workers/default/bundle/",
  import.meta.url,
);

const entries = await readdir(bundleDirectory, { recursive: true, withFileTypes: true }).catch(
  () => [],
);
const files = entries
  .filter((entry) => entry.isFile())
  .map((entry) => `${entry.parentPath}/${entry.name}`);
if (files.length === 0) {
  console.error("Login stand-ins check failed: there is no built Worker. Run `vite build`.");
  process.exit(1);
}

const violations: string[] = [];
for (const file of files) {
  for (const trace of standInsIn(await Bun.file(file).text())) {
    violations.push(`${file} contains ${trace}`);
  }
}
if (violations.length > 0) {
  console.error("Login stand-ins check failed: this isn't a production build.");
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}
console.log(`Login stand-ins check passed (${files.length} Worker files).`);
