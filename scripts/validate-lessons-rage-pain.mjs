import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeLessonsState } from "./automations/lessons-rage-pain-core.mjs";
import { computeEffectiveInjuryState } from "./automations/taskmaster-core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), "utf8"));
}

const manifest = await readJson("module.json");
const feature = await readJson(
  "packs/_source/feats/1-fighter-class-udt/berserker-udt/lessons-in-rage-pain-udt.json"
);
const effect = await readJson(
  "packs/_source/effects/1-effet-udt/effect-lessons-rage-pain-udt.json"
);
const runtime = await readFile(
  path.join(root, "scripts", "automations", "lessons-rage-pain.js"),
  "utf8"
);

assert(manifest.esmodules.includes("scripts/automations/lessons-rage-pain-core.mjs"));
assert(manifest.esmodules.includes("scripts/automations/lessons-rage-pain.js"));
assert.equal(feature._id, "PVuxyGtAEGrZMRel");
assert.equal(feature.flags[manifest.id].identifier, "lessons-in-rage-pain-udt");
assert.equal(feature.system.rules.length, 1);
assert.equal(feature.system.rules[0].key, "GrantItem");
assert.equal(
  feature.system.rules[0].uuid,
  "Compendium.pokemon-fg-compendia.effects.Item.Npz8EUcFcDoecKVn"
);
assert.equal(feature.system.rules[0].allowduplicate, false);
assert(feature.system.effect.includes("higher of your normal Injuries or Temporary Injuries"));
assert(feature.system.effect.includes("Only your first 2 Effective Injuries"));
assert(!feature.system.effect.includes("Swarmlord"));

assert.equal(effect._id, "Npz8EUcFcDoecKVn");
assert.equal(effect.name, "Effect: Lessons In Rage & Pain [UDT]");
assert.equal(effect.system.slug, "effect-lessons-rage-pain-udt");
assert.equal(effect.flags[manifest.id].identifier, "effect-lessons-rage-pain-udt");
assert.equal(effect.system.rules[0].key, "LessonsRagePain");
assert.equal(effect.system.rules.length, 15);
assert(effect.system.effect.includes("Injury effective = max(Injury, Temporary Injury)"));
assert(effect.system.effect.includes("Seules vos 2 premières Injuries effectives"));

const tierRules = (tier) => effect.system.rules.filter((rule) =>
  Array.isArray(rule.predicate)
  && rule.predicate.includes(`effect:lessons-rage-pain:tier:${tier}`)
);
assert.equal(tierRules(1).length, 3);
assert.equal(tierRules(2).length, 4);
assert.equal(tierRules(3).length, 2);
assert.equal(tierRules(4).length, 2);
assert.equal(tierRules(5).length, 2);
assert.deepEqual(
  effect.system.rules
    .filter((rule) => rule.path?.startsWith("system.modifiers.damageReduction"))
    .map((rule) => rule.value),
  [10, 10, 10, 10]
);

assert.deepEqual(computeLessonsState({ totalHealth: 100 }), {
  injuries: 0,
  temporaryInjuries: 0,
  effectiveInjuries: 0,
  highestSkillRank: 0,
  damageBonus: 0,
  healthPenaltyInjuries: 0,
  maximumHealth: 100,
  tiers: { tier1: false, tier2: false, tier3: false, tier4: false, tier5: false },
});
assert.equal(computeLessonsState({ injuries: 1, combatRank: 4, intimidateRank: 3, totalHealth: 100 }).damageBonus, 6);
assert.equal(computeLessonsState({ injuries: 1, temporaryInjuries: 3, combatRank: 4, intimidateRank: 5, totalHealth: 100 }).damageBonus, 11);
assert.equal(computeLessonsState({ injuries: 1, temporaryInjuries: 3, totalHealth: 100 }).maximumHealth, 80);
assert.equal(computeLessonsState({ injuries: 5, temporaryInjuries: 2, totalHealth: 100 }).maximumHealth, 80);
assert.equal(computeLessonsState({ injuries: 10, totalHealth: 100 }).maximumHealth, 80);
assert.equal(computeLessonsState({ injuries: 5, totalHealth: 100 }).tiers.tier5, true);
assert.equal(computeEffectiveInjuryState({
  permanentInjuries: 10,
  temporaryInjuries: 0,
  healthPenaltyCap: 2,
  totalHealth: 100,
  tickValue: 10,
}).maximumHealth, 80);

for (const requiredSource of [
  "game.ptrStatus.getTemporaryInjuries(actor)",
  "effect:lessons-rage-pain:tier:",
  "ImmunityData",
  "skipUdtEffectRecalculation",
  "synchronizeOwnedActors",
  "getLessonsEffects(actor)",
]) {
  assert(runtime.includes(requiredSource), `Missing Lessons behavior: ${requiredSource}`);
}

console.log("Pokemon FG Compendia Lessons In Rage & Pain validation passed (6 required scenarios covered).");
