import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function readJson(name) {
  return JSON.parse(await readFile(path.join(root, name), "utf8"));
}

const [manifest, packageJson, packageLock] = await Promise.all([
  readJson("module.json"),
  readJson("package.json"),
  readJson("package-lock.json"),
]);

assert.equal(manifest.version, "0.4.1");
assert.equal(packageJson.version, manifest.version);
assert.equal(packageLock.version, manifest.version);
assert.equal(packageLock.packages[""].version, manifest.version);
assert.equal(manifest.packs.length, 12);

for (const pack of manifest.packs) {
  assert.deepEqual(
    pack.ownership,
    {
      PLAYER: "OBSERVER",
      TRUSTED: "INHERIT",
      ASSISTANT: "OWNER",
    },
    `Unexpected default ownership for pack ${pack.name}`
  );
}

assert.equal((manifest.relationships.requires ?? []).length, 0);
const recommendations = new Set(
  (manifest.relationships.recommends ?? []).map((relationship) => relationship.id)
);
assert(recommendations.has("ptr1e-tick-health"));
assert(recommendations.has("ptr1e-status-afflictions"));

console.log(
  "Pokemon FG Compendia manifest validation passed "
  + "(12 Observer packs, no required modules, 2 recommended integrations)."
);
