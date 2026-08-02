import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function readJson(relativePath) {
    return JSON.parse(await readFile(path.join(root, relativePath), "utf8"));
}

const manifest = await readJson("module.json");
const feature = await readJson(
    "packs/_source/feats/1-supernatural-class-udt/psi-gauge-sp-attack.json"
);
const effect = await readJson(
    "packs/_source/effects/1-effet-udt/effect-psi-gauge.json"
);
const source = await readFile(
    path.join(root, "scripts", "automations", "psi-gauge.js"),
    "utf8"
);

assert.equal(manifest.id, "pokemon-fg-compendia");
assert.equal(manifest.version, "0.3.0");
assert(manifest.esmodules.includes("scripts/automations/psi-gauge.js"));
assert(manifest.styles.includes("styles/psi-gauge.css"));
assert.deepEqual(
    new Set(manifest.languages.map((language) => language.lang)),
    new Set(["en", "fr"])
);

assert.equal(feature._id, "t4KfvsAped2gFhzy");
assert.equal(feature.system.slug, "psi-gauge");
assert.deepEqual(feature.system.rules, []);
assert.equal(feature.flags[manifest.id].identifier, "psi-gauge");

assert.equal(effect._id, "nAMjzhstG7H8nmxi");
assert.equal(effect.system.slug, "effect-psi-gauge");
assert.equal(effect.system.duration.unit, "encounter");
assert.equal(effect.flags[manifest.id].identifier, "effect-psi-gauge");
assert.equal(effect.system.rules[0].key, "PsiGauge");
assert.equal(effect.system.rules[0].promptEndTurn, true);
assert.equal(effect.system.rules[0].promptPsychicAttack, undefined);

for (const requiredSource of [
    'Hooks.on("ptu.endTurn"',
    'Hooks.on("combatStart"',
    'Hooks.on("preDeleteCombat"',
    "Avez-vous utilisé un Move Psychic",
    "hasPsiGaugeFeature(actor)",
    "ensureGaugeEffect(actor, encounter)",
    "Compendium.pokemon-fg-compendia.effects.Item.nAMjzhstG7H8nmxi",
]) {
    assert(source.includes(requiredSource), `Missing PSI Gauge behavior: ${requiredSource}`);
}

assert(!source.includes('Hooks.on("createChatMessage"'));
assert(!source.includes("SETTINGS.attackPrompt"));

console.log("Pokemon FG Compendia PSI Gauge validation passed.");
