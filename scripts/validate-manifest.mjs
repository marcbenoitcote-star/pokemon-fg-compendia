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

assert.equal(manifest.version, "0.5.0");
assert.equal(packageJson.version, manifest.version);
assert.equal(packageLock.version, manifest.version);
assert.equal(packageLock.packages[""].version, manifest.version);
assert.equal(manifest.packs.length, 14);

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

const requirements = manifest.relationships.requires ?? [];
assert.equal(requirements.length, 1);
const runicTab = requirements.find((relationship) => relationship.id === "ptr1e-runic-tab");
assert(runicTab);
assert.equal(runicTab.type, "module");
assert.equal(
  runicTab.manifest,
  "https://github.com/marcbenoitcote-star/ptr1e-runic-tab/releases/latest/download/module.json"
);
assert.equal(runicTab.compatibility?.minimum, "0.3.0");
assert.equal(runicTab.compatibility?.verified, "0.3.0");
const recommendations = new Set(
  (manifest.relationships.recommends ?? []).map((relationship) => relationship.id)
);
assert(recommendations.has("ptr1e-tick-health"));
assert(recommendations.has("ptr1e-status-afflictions"));

console.log(
  "Pokemon FG Compendia manifest validation passed "
  + "(14 Observer packs, Runic Tab required, 2 recommended integrations)."
);
