import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computePsiGain,
  computePsiTierState,
  reducePsychicResistance,
} from "./automations/psi-gauge-core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(root, relativePath), "utf8"));
}

const manifest = await readJson("module.json");
const feature = await readJson(
  "packs/_source/feats/1-elementalist-class-udt/psionic-udt/psi-gauge.json"
);
const effect = await readJson(
  "packs/_source/effects/1-effet-udt/effect-psi-gauge.json"
);
const overflowEffect = await readJson(
  "packs/_source/effects/1-effet-udt/effect-psychic-overflow-debuff.json"
);
const resistanceBreakEffect = await readJson(
  "packs/_source/effects/1-effet-udt/effect-transcendent-esper-resistance-break.json"
);
const source = await readFile(
  path.join(root, "scripts", "automations", "psi-gauge.js"),
  "utf8"
);

assert.equal(manifest.id, "pokemon-fg-compendia");
assert.equal(manifest.version, "0.4.2");
assert(manifest.esmodules.includes("scripts/automations/psi-gauge-core.mjs"));
assert(manifest.esmodules.includes("scripts/automations/psi-gauge.js"));
assert(manifest.styles.includes("styles/psi-gauge.css"));
assert.deepEqual(
  new Set(manifest.languages.map((language) => language.lang)),
  new Set(["en", "fr"])
);

assert.equal(feature._id, "GduuKlrtgOdcwXUQ");
assert.equal(feature.name, "Psi Gauge [UDT]");
assert.equal(feature.system.slug, "psi-gauge");
assert.deepEqual(feature.system.rules, []);
assert.equal(feature.system.ap.cost, 2);
assert.equal(feature.system.ap.bind, true);
assert.equal(feature.flags[manifest.id].identifier, "psi-gauge-udt");
assert(feature.system.effect.toLowerCase().includes("all four benefits are doubled simultaneously"));
assert(feature.system.effect.includes("Temporary Hit Points equal to half"));
assert(!feature.system.effect.includes("Swarmlord"));

assert.equal(effect._id, "nAMjzhstG7H8nmxi");
assert.equal(effect.name, "Effect: Psi Gauge [UDT]");
assert.equal(effect.system.slug, "effect-psi-gauge-udt");
assert.equal(effect.system.duration.unit, "encounter");
assert.equal(effect.flags[manifest.id].identifier, "effect-psi-gauge-udt");
assert.equal(effect.flags[manifest.id].automationVersion, 3);
assert.equal(effect.system.rules[0].key, "PsiGauge");
assert.equal(effect.system.rules[0].promptEndTurn, true);
assert.equal(effect.system.rules[1].key, "ActionPoint");
assert.equal(effect.system.rules[1].boundValue, 2);
assert(effect.system.effect.includes("all four previous thresholds are doubled"));

const flatRules = effect.system.rules.filter((rule) => rule.key === "FlatModifier");
assert.equal(new Set(flatRules.map((rule) => rule.slug)).size, flatRules.length);
assert.equal(flatRules.filter((rule) => rule.selectors?.includes("psychic-damage")).length, 2);
assert.equal(flatRules.filter((rule) => rule.selectors?.includes("psychic-effect-range")).length, 2);
assert.equal(flatRules.filter((rule) => rule.selectors?.includes("psychic-crit-range")).length, 2);
assert.equal(flatRules.filter((rule) => rule.selectors?.includes("evasion")).length, 2);
assert(effect.system.rules.some((rule) => rule.predicate?.includes("target:psi-gauge:140")));
assert(effect.system.rules.some((rule) => rule.predicate?.includes("target:psi-gauge:200")));

assert.equal(overflowEffect._id, "PsiOvflwDbf00001");
assert.equal(overflowEffect.type, "effect");
assert.equal(overflowEffect.system.slug, "effect-psychic-overflow-debuff");
assert.equal(overflowEffect.system.duration.unit, "encounter");
assert.equal(overflowEffect.flags[manifest.id].identifier, "effect-psychic-overflow-debuff");

assert.equal(resistanceBreakEffect._id, "PsiResBreak00001");
assert.equal(resistanceBreakEffect.type, "effect");
assert.equal(resistanceBreakEffect.system.slug, "effect-transcendent-esper-psychic-resistance-break");
assert.equal(resistanceBreakEffect.system.duration.unit, "rounds");
assert.equal(resistanceBreakEffect.flags[manifest.id].identifier, "effect-transcendent-esper-resistance-break");
assert(resistanceBreakEffect.system.rules.some((rule) => (
  rule.key === "Effectiveness" && rule.type === "Psychic" && rule.value === 2
)));

const state20 = computePsiTierState({ psi: 20, focusRank: 4, occultEducationRank: 5 });
assert.equal(state20.psychicDamageBonus, 5);
assert.equal(state20.effectRangeBonus, 0);

const state80 = computePsiTierState({ psi: 80, focusRank: 4, occultEducationRank: 5 });
assert.equal(state80.psychicDamageBonus, 5);
assert.equal(state80.effectRangeBonus, 2);
assert.equal(state80.specialEvasionBonus, 2);
assert.equal(state80.criticalRangeBonus, 2);

const state100 = computePsiTierState({ psi: 100, focusRank: 4, occultEducationRank: 5 });
assert.equal(state100.psychicDamageBonus, 10);
assert.equal(state100.effectRangeBonus, 4);
assert.equal(state100.specialEvasionBonus, 4);
assert.equal(state100.criticalRangeBonus, 4);

assert.equal(computePsiTierState({ psi: 120 }).saveCheckPenalty, 2);
assert.equal(computePsiTierState({ psi: 160 }).incomingAccuracyPenalty, 1);
assert.equal(computePsiTierState({ psi: 160 }).ignoredEvasion, 1);
assert.equal(computePsiTierState({ psi: 180, focusRank: 4, occultEducationRank: 5 }).mindRendHpLoss, 5);

const state200 = computePsiTierState({ psi: 200, focusRank: 4, occultEducationRank: 5 });
assert.equal(state200.saveCheckPenalty, 4);
assert.equal(state200.incomingAccuracyPenalty, 2);
assert.equal(state200.ignoredEvasion, 2);
assert.equal(state200.mindRendHpLoss, 10);
assert.equal(state200.reducePsychicResistance, true);

const state199 = computePsiTierState({ psi: 199, focusRank: 4, occultEducationRank: 5 });
assert.equal(state199.earlyTierMultiplier, 2);
assert.equal(state199.advancedTierMultiplier, 1);
assert.equal(state199.saveCheckPenalty, 2);
assert.equal(state199.reducePsychicResistance, false);

const state99 = computePsiTierState({ psi: 99, focusRank: 4, occultEducationRank: 5 });
assert.equal(state99.earlyTierMultiplier, 1);
assert.equal(state99.psychicDamageBonus, 5);

assert.deepEqual(computePsiGain({ previous: 99, gain: 12 }), {
  previous: 99,
  current: 111,
  gain: 12,
  addedPsi: 12,
  temporaryHpGain: 0,
});
assert.equal(computePsiGain({ previous: 100, gain: 11 }).temporaryHpGain, 5);
assert.equal(computePsiGain({ previous: 200, gain: 11 }).temporaryHpGain, 11);
assert.equal(reducePsychicResistance(0), 0);
assert.equal(reducePsychicResistance(0.25), 0.5);
assert.equal(reducePsychicResistance(0.5), 1);
assert.equal(reducePsychicResistance(1), 1);
assert.equal(reducePsychicResistance(2), 2);

for (const requiredSource of [
  'Hooks.on("ptu.endTurn"',
  'Hooks.on("combatStart"',
  'Hooks.on("preDeleteCombat"',
  "Avez-vous utilisé un Move Psychic",
  "hasPsiGaugeFeature(actor)",
  "ensureGaugeEffect(actor, encounter)",
  "installSystemPatches",
  "patchSaveChecks",
  "patchCreateEmbeddedItems",
  "patchApplyDamage",
  "registerPsychicOverflowApplyEffect",
  "synchronizePsychicOverflowPenalties",
  '"psychic-apply-effects"',
  '"psychic-damage-received"',
  "psiOverflowRelated",
  "targetHasAffliction",
  "applyMindRendHpLoss",
  "createResistanceBreakEffect",
  "transcendent-esper-resolved",
  "reducePsychicResistance",
  "psiOverflow",
  "Compendium.pokemon-fg-compendia.effects.Item.nAMjzhstG7H8nmxi",
  "Compendium.pokemon-fg-compendia.effects.Item.PsiOvflwDbf00001",
  "Compendium.pokemon-fg-compendia.effects.Item.PsiResBreak00001",
]) {
  assert(source.includes(requiredSource), `Missing PSI Gauge behavior: ${requiredSource}`);
}

assert(!source.includes("AWAKENING_CHOICES"));
assert(!source.includes("chooseAwakening"));
assert(!source.includes('Hooks.on("createChatMessage"'));
assert(!source.includes("SETTINGS.attackPrompt"));

console.log("Pokemon FG Compendia PSI Gauge validation passed (14 required scenarios covered).");
