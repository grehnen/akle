export type BunVersionPins = { packageManager: string; typesBun: string };

const bunPackageManager = /^bun@(.+)$/;

// The Bun runtime pin (`packageManager`) is read by CI's setup-bun but Dependabot can't bump it,
// so it drifts from the exactly pinned `@types/bun`.
export function bunVersionViolation({ packageManager, typesBun }: BunVersionPins): string | null {
  const runtimeVersion = bunPackageManager.exec(packageManager)?.[1];
  if (!runtimeVersion) {
    return `package.json "packageManager" is "${packageManager}", expected "bun@<version>".`;
  }
  if (!/^\d+\.\d+\.\d+$/.test(typesBun)) {
    return `package.json "@types/bun" is "${typesBun}", expected an exact version such as "${runtimeVersion}", without ^ or ~.`;
  }
  if (runtimeVersion !== typesBun) {
    return `package.json "@types/bun" is ${typesBun} but "packageManager" is bun@${runtimeVersion}. Bump "packageManager" to bun@${typesBun} to match (Dependabot can't bump it).`;
  }
  return null;
}
