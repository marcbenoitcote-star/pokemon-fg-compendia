import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  addTemporaryInjuries,
  computeEffectiveInjuryState,
  shouldBlockEffectHpLoss,
} from "./automations/taskmaster-core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), "utf8"));
}

function state(permanentInjuries, temporaryInjuries, hasHardened = false) {
  return computeEffectiveInjuryState({
    permanentInjuries,
    temporaryInjuries,
    hasHardened,
    totalHealth: 100,
    tickValue: 10,
  });
}

const manifest = await readJson("module.json");
const taskmaster = await readJson(
  "packs/_source/feats/1-class-league-battle-udt/taskmaster-udt/taskmaster-udt.json"
);
const hardened = await readJson(
  "packs/_source/effects/1-effet-udt/effect-hardened-udt.json"
);
const runtime = await readFile(
  path.join(root, "scripts", "automations", "taskmaster.js"),
  "utf8"
);

assert.equal(manifest.version, "0.5.0");
assert(manifest.esmodules.includes("scripts/automations/taskmaster-core.mjs"));
assert(manifest.esmodules.includes("scripts/automations/taskmaster.js"));
assert(manifest.styles.includes("styles/taskmaster.css"));
assert.equal(
  manifest.relationships.recommends.find((entry) => entry.id === "ptr1e-status-afflictions")?.compatibility?.minimum,
  "0.3.15"
);
assert(!(manifest.relationships.requires ?? []).some((entry) => entry.id === "ptr1e-status-afflictions"));

assert.equal(taskmaster._id, "2AT0HKxhRpv4aRZJ");
assert.equal(taskmaster.system.slug, "taskmaster-udt");
assert.equal(taskmaster.flags[manifest.id].identifier, "taskmaster-udt");
assert(taskmaster.system.effect.includes("une ou deux Temporary Injuries"));
assert(taskmaster.system.effect.includes("il devient Hardened tant qu’il possède Effect: Brutal"));
assert(taskmaster.system.effect.includes("la valeur la plus élevée entre Injury et Temporary Injury"));
assert(taskmaster.system.effect.includes("Ces deux valeurs ne sont jamais additionnées"));
assert(taskmaster.system.effect.includes("{Effect: Hardened [UDT]}"));
assert(!taskmaster.system.effect.includes("jusqu’à deux Injuries à votre Pokémon"));
assert(!taskmaster.system.effect.includes("Temporary Health Point"));

assert.equal(hardened._id, "6fXoGXyCZD1oEp5P");
assert.equal(hardened.system.slug, "effect-hardened");
assert.equal(hardened.flags[manifest.id].identifier, "effect-hardened-udt");
assert.equal(hardened.system.rules[0].key, "TaskmasterHardened");

const rulesByTier = (tier) => hardened.system.rules.filter((rule) =>
  Array.isArray(rule.predicate) && rule.predicate.includes(`effect:hardened:tier:${tier}`)
);
assert.equal(rulesByTier(1).length, 2);
assert.equal(rulesByTier(2).length, 4);
assert.equal(rulesByTier(3).length, 2);
assert.equal(rulesByTier(4).length, 2);
assert.equal(rulesByTier(5).length, 2);

assert.deepEqual(
  hardened.system.rules
    .filter((rule) => rule.path?.startsWith("system.modifiers.damageReduction"))
    .map((rule) => rule.value),
  [5, 5, 10, 10]
);

assert.deepEqual(state(0, 0), {
  permanentInjuries: 0,
  temporaryInjuries: 0,
  effectiveInjuries: 0,
  healthPenaltyInjuries: 0,
  hasHardened: false,
  tickValue: 10,
  injuryHealthPenalty: 0,
  baseMaximumHealth: 100,
  maximumHealth: 100,
});
assert.equal(state(0, 2, true).maximumHealth, 80);
assert.equal(state(1, 2, true).effectiveInjuries, 2);
assert.equal(state(1, 2, true).maximumHealth, 80);
assert.equal(state(3, 2, true).effectiveInjuries, 3);
assert.equal(state(3, 2, true).maximumHealth, 70);
assert.equal(state(3, 5, true).maximumHealth, 50);
assert.equal(state(8, 2, true).effectiveInjuries, 8);
assert.equal(state(8, 2, true).healthPenaltyInjuries, 5);
assert.equal(state(8, 2, true).maximumHealth, 50);
assert.equal(state(8, 2, false).healthPenaltyInjuries, 8);
assert.equal(state(8, 2, false).maximumHealth, 20);
assert.equal(state(3, 2, true).effectiveInjuries, 3);
assert.equal(addTemporaryInjuries(4, 2), 5);
assert.equal(shouldBlockEffectHpLoss({ hasImmunity: true, damage: 10, itemType: "move" }), true);
assert.equal(shouldBlockEffectHpLoss({ hasImmunity: true, damage: { total: 10 }, itemType: "condition" }), true);
assert.equal(shouldBlockEffectHpLoss({ hasImmunity: true, damage: { total: 10 }, itemType: "move" }), false);
assert.equal(shouldBlockEffectHpLoss({ hasImmunity: false, damage: 10, itemType: "effect" }), false);

for (const requiredSource of [
  'Math.max(current.permanentInjuries, temporaryInjuries)',
  'flags?.ptu?.party',
  'party?.trainer !== trainer.id',
  'Hooks.on("renderChatMessageHTML"',
  'injectOrderSheetControls',
  'source: "trainer-sheet"',
  'Hooks.on("createItem"',
  'Hooks.on("updateActor"',
  'integration.api.setTemporaryInjuries',
  'current > state.maximumHealth',
  'patchTickHealthIntegration',
  'hasDirectEffectHpLossImmunity',
  '"system.health.value": state.maximumHealth',
  'whisper',
  'Taskmaster [UDT]',
  'Temporary Injury est indisponible',
  'Compendium.ptu.effects.Item.eJVB4rtFCpUrukL2',
  'Compendium.pokemon-fg-compendia.effects.Item.6fXoGXyCZD1oEp5P',
]) {
  assert(runtime.includes(requiredSource), `Missing Taskmaster behavior: ${requiredSource}`);
}

assert(!runtime.includes("permanentInjuries + temporaryInjuries"));
assert(!runtime.includes("normal + temporary"));

console.log("Pokemon FG Compendia Taskmaster validation passed (14 required scenarios covered)." );
