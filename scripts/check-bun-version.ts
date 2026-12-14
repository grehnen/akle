// bun run bun-version:check
// Fails when the `@types/bun` version differs from the Bun version in `packageManager`, which
// CI's setup-bun reads. Dependabot bumps `@types/bun` but can't bump `packageManager`.
import { bunVersionViolation } from "./bunVersion";

const { packageManager, devDependencies } = await Bun.file("package.json").json();
const violation = bunVersionViolation({
  packageManager: String(packageManager),
  typesBun: String(devDependencies["@types/bun"]),
});

if (violation) {
  console.error(`Bun version check failed: ${violation}`);
  process.exit(1);
}
console.log(`Bun version check passed: ${packageManager} matches @types/bun.`);
