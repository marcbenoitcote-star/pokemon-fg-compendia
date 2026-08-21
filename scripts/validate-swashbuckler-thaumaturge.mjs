import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyFinisherDamageBase,
  canGainPanache,
  combatTurnKey,
  finisherEffects,
  finisherSwagger,
  flashyDodgeQualifies,
  isEligibleSmallMeleeWeapon,
  isSingleTargetRange,
  panacheSubstitutionValue,
  parryOutcome,
  qualifiesForPanache,
  shouldResetSwagger,
  validateTechniqueSelections,
  weaponQualificationSkills,
} from "./automations/swashbuckler-core.mjs";
import {
  activeThresholds,
  allocateRestrictedRE,
  canTriggerRoundEffect,
  countTattooRE,
  crossedHalfHp,
  defensiveDamageReduction,
  drawPowerEffectiveness,
  nextEffectivenessStep,
  normalizeMemorizedTreasureRunes,
  restrictedPools,
  runeAccessDecision,
  startAnewDamageBase,
  thresholdState,
  treasureMemoryCapacity,
  twoTicks,
} from "./automations/thaumaturge-core.mjs";
import {
  FINISHER_COUNTS_POST_SPEND_SWAGGER,
  SWASHBUCKLER_SWAGGER_RESET,
  SWASHBUCKLER_TECHNIQUE_PREREQUISITES,
  THAUMATURGE_OFFENSE_8_AC_DELTA,
} from "./config/class-homebrew-decisions.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODULE_ID = "pokemon-fg-compendia";

async function json(relative) {
  return JSON.parse(await readFile(path.join(root, relative), "utf8"));
}
async function source(relative) {
  return readFile(path.join(root, relative), "utf8");
}
async function documents(relative) {
  const base = path.join(root, relative);
  const results = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && entry.name.endsWith(".json") && entry.name !== "_folder.json") results.push(JSON.parse(await readFile(full, "utf8")));
    }
  }
  await walk(base);
  return results;
}

const [manifest, contentMap, swashDocs, thaumDocs, effects, swashSource, tattooSource, runeMemorySource, thresholdSource, thaumSource, migrationSource, activeModules] = await Promise.all([
  json("module.json"),
  json("foundry/patches/swashbuckler-thaumaturge/content-map.json"),
  documents("packs/_source/feats/1-fighter-class-udt/swashbuckler-udt"),
  documents("packs/_source/feats/1-fighter-class-udt/thaumaturge-udt"),
  documents("packs/_source/effects/1-effet-udt"),
  source("scripts/automations/swashbuckler.js"),
  source("scripts/automations/runic-tattoo-service.js"),
  source("scripts/automations/thaumaturge-rune-memory.js"),
  source("scripts/automations/runic-threshold-service.js"),
  source("scripts/automations/thaumaturge.js"),
  source("foundry/patches/swashbuckler-thaumaturge/migrate-actors.js"),
  json("foundry/exports/active-modules.json"),
]);

assert.equal(manifest.version, "0.6.0");
for (const modulePath of [
  "scripts/automations/class-stat-sync.js",
  "scripts/automations/swashbuckler-core.mjs",
  "scripts/automations/swashbuckler.js",
  "scripts/automations/thaumaturge-core.mjs",
  "scripts/automations/thaumaturge-rune-memory.js",
  "scripts/automations/runic-tattoo-service.js",
  "scripts/automations/runic-threshold-service.js",
  "scripts/automations/thaumaturge.js",
]) assert(manifest.esmodules.includes(modulePath), `Missing esmodule ${modulePath}`);
assert.equal(swashDocs.length, 15);
assert.equal(thaumDocs.length, 7);
assert.equal(new Set([...swashDocs, ...thaumDocs].map((entry) => entry._id)).size, 22);
assert([...swashDocs, ...thaumDocs].every((entry) => /^[A-Za-z0-9]{16}$/.test(entry._id)));

const swashClass = swashDocs.find((entry) => entry.system.slug === "swashbuckler");
const thaumClass = thaumDocs.find((entry) => entry.system.slug === "thaumaturge");
assert(swashClass && thaumClass);
assert.deepEqual(swashClass.system.rules[0].choices.map((entry) => entry.value), ["atk", "spd"]);
assert.deepEqual(thaumClass.system.rules[0].choices.map((entry) => entry.value), ["spatk", "spdef"]);
assert.deepEqual(swashClass.system.rules[0].choices.map((entry) => entry.label), ["Attack", "Speed"]);
assert.deepEqual(thaumClass.system.rules[0].choices.map((entry) => entry.label), ["SP.Attack", "SP.Defense"]);
for (const item of [...swashDocs, ...thaumDocs].filter((entry) => entry.flags[MODULE_ID].countsAsClassFeature)) {
  const classSlug = item.flags[MODULE_ID].classSlug;
  const flag = `${classSlug}ClassStat`;
  assert(item.system.rules.some((rule) => rule.key === "ActiveEffectLike" && rule.value === 1));
  assert(!item.system.rules.some((rule) => String(rule.path ?? "").includes("undefined")));
  assert(["atk", "spd", "spatk", "spdef"].includes(item.flags.ptu.rulesSelections[flag]));
}
const techniques = swashDocs.filter((entry) => entry.flags[MODULE_ID].kind === "feature" && entry.system.keywords.includes("Swashbuckler Technique"));
assert.equal(techniques.length, 8);
assert(techniques.every((entry) => entry.flags[MODULE_ID].countsAsClassFeature === false));
assert(techniques.every((entry) => !entry.system.rules.some((rule) => rule.key === "ActiveEffectLike")));
for (const rank of [1, 2, 3]) {
  const item = swashDocs.find((entry) => entry.system.slug === `swashbuckler-techniques-rank-${rank}`);
  assert.equal(item.system.rules.filter((rule) => rule.key === "ChoiceSet").length, 2);
  assert.equal(item.system.rules.filter((rule) => rule.key === "GrantItem").length, 2);
  assert.deepEqual(item.system.prerequisites, SWASHBUCKLER_TECHNIQUE_PREREQUISITES[rank]);
}
const way = swashDocs.find((entry) => entry.system.slug === "swashbuckler-way");
assert.deepEqual(new Set(way.system.rules.find((rule) => rule.flag === "swashbucklerWayAbility").choices.map((entry) => entry.value)), new Set([
  "Compendium.ptu.abilities.Item.IKiA2uqsUeMpDYji",
  "Compendium.ptu.abilities.Item.jXSrmKtEcJx4Mx0E",
  "Compendium.ptu.abilities.Item.LKlXsNHcGUO0NVKe",
  "Compendium.ptu.abilities.Item.MqvamCP6pJ3gnEw9",
]));
assert(techniques.find((entry) => entry.system.slug.endsWith("one-for-all")).system.rules.some((rule) => rule.uuid === "Compendium.ptu.abilities.Item.tLxxCaULW1E6NdPJ" && rule.allowduplicate === false));
const buckle = swashDocs.find((entry) => entry.system.slug === "swashbuckler-buckle-and-swash");
assert.deepEqual([buckle.system.frequency.type, buckle.system.frequency.max, buckle.system.actionCost.standard, buckle.system.frequency.modifiers.interrupt], ["scene", 2, true, true]);
const parry = techniques.find((entry) => entry.system.slug.endsWith("duelists-parry"));
assert.deepEqual([parry.system.ap.cost, parry.system.actionCost.rapid, parry.system.frequency.modifiers.interrupt], [2, true, true]);
assert.equal(thaumClass.system.rules.filter((rule) => rule.key === "GrantItem").length, 0);
assert(thaumClass.system.effect.includes("Standard Runes"));
assert(thaumClass.system.effect.includes("2 Features de Thaumaturge"));
assert.deepEqual(thaumDocs.find((entry) => entry.system.slug === "thaumaturge-start-anew").system.frequency, {
  type: "scene", max: 2, custom: "", modifiers: { priorityLimited: false, priorityAdvanced: false, priority: false, reaction: false, interrupt: false },
});
assert.equal(activeModules.captured, false);
await assert.rejects(readFile(path.join(root, "packs/_source/edges/udt/rune-weaver.json"), "utf8"));
await assert.rejects(readFile(path.join(root, "packs/_source/books/the-art-of-runic-tattoos.json"), "utf8"));

// 21 Swashbuckler acceptance scenarios.
const turn1 = combatTurnKey({ id: "combat", round: 1, turn: 0 });
const turn2 = combatTurnKey({ id: "combat", round: 1, turn: 1 });
assert.equal(qualifiesForPanache({ naturalD20: 12, singleTarget: true, hasPanache: false, currentTurn: turn1 }), false); // 1
assert.equal(qualifiesForPanache({ naturalD20: 13, singleTarget: true, hasPanache: false, currentTurn: turn1 }), true); // 2
assert.equal(qualifiesForPanache({ naturalD20: 13, singleTarget: true, hasPanache: false, currentTurn: turn1, effectRangeBonus: 99 }), true); // 3
assert.equal(isSingleTargetRange("Burst 1", 3), false); // 4
assert.equal(panacheSubstitutionValue("accuracy"), 10); // 5
assert.equal(panacheSubstitutionValue("save"), 10); // 6
assert.equal(panacheSubstitutionValue("skill", { inCombat: true }), 20); // 7
assert.equal(canGainPanache({ hasPanache: false, lastSpentTurn: turn1, currentTurn: turn1 }), false); // 8
assert.equal(canGainPanache({ hasPanache: false, lastSpentTurn: turn1, currentTurn: turn2 }), true); // 9
assert(swashSource.includes("processStatusAffliction")); // 10
assert(swashSource.includes('target.outcome === "crit-hit"')); // 11
assert(swashSource.includes("humblingReassessment")); // 12
assert.deepEqual(parryOutcome({ total: 12, dc: 10 }), { adjustedTotal: 8, hit: false }); // 13
assert(swashSource.includes("Number(actor.system.ap?.value) < 2")); // 14
assert.equal(flashyDodgeQualifies({ attackTotal: 6, dc: 10 }), false); // 15
assert.equal(flashyDodgeQualifies({ attackTotal: 5, dc: 10 }), true); // 16
assert.deepEqual([1, 2, 3, 4, 5].map((value) => finisherEffects(value).automaticCriticalOnHit), [false, false, false, true, true]); // 17
assert.equal(applyFinisherDamageBase(12, 5), 20); // 18
assert.equal(isEligibleSmallMeleeWeapon({ equipped: true, category: "Small Melee" }), true); assert.equal(isEligibleSmallMeleeWeapon({ equipped: true, category: "Large Melee" }), false); // 19
assert.deepEqual(weaponQualificationSkills({ normalSkill: "combat", swashbuckler: true, eligibleSmallMeleeWeapon: true }), ["combat", "acrobatics", "charm"]); // 20
assert.equal(SWASHBUCKLER_SWAGGER_RESET, "scene"); assert.equal(shouldResetSwagger("scene", "scene"), true); // 21
assert.equal(FINISHER_COUNTS_POST_SPEND_SWAGGER, true);
assert.equal(finisherSwagger({ swaggerBeforeSpend: 1 }), 2);
assert.equal(validateTechniqueSelections(["a", "a"]).valid, false);

// 41 Thaumaturge acceptance scenarios.
assert.equal(thaumClass.system.rules.filter((rule) => rule.key === "GrantItem").length, 0); // 1
assert(tattooSource.includes("assignments.map")); // 2
assert(tattooSource.includes("blockedByEquipment")); // 3
assert(runeMemorySource.includes("standardRunesAvailable")); // 4
assert(runeMemorySource.includes("memorizeTreasureRune")); // 5
assert.deepEqual(restrictedPools({ slot: "main-hand", featureCount: 1, offensiveInscription: true, defensiveInscription: true }), { baseRE: 5, offensiveInscriptionRE: 2, defensiveInscriptionRE: 0 }); // 6
assert.equal(allocateRestrictedRE({ assignments: [{ id: "s", reCost: 7, runeTier: "standard", effectCategory: "damaging-attack" }], pools: { baseRE: 5, offensiveInscriptionRE: 2, defensiveInscriptionRE: 0 } }).valid, true); // 7
assert.equal(allocateRestrictedRE({ assignments: [{ id: "x", reCost: 7, runeTier: "treasure", effectCategory: "damaging-attack" }], pools: { baseRE: 5, offensiveInscriptionRE: 2, defensiveInscriptionRE: 0 } }).valid, false); // 7 invalid
assert.equal(allocateRestrictedRE({ assignments: [{ id: "b", reCost: 7, isBasicRune: true, effectCategory: "defensive-effect" }], pools: { baseRE: 6, offensiveInscriptionRE: 0, defensiveInscriptionRE: 1 } }).valid, true); // 8
assert.equal(allocateRestrictedRE({ assignments: [{ id: "n", reCost: 7, isBasicRune: false, effectCategory: "defensive-effect" }], pools: { baseRE: 6, offensiveInscriptionRE: 0, defensiveInscriptionRE: 1 } }).valid, false); // 8 invalid
assert.equal(restrictedPools({ slot: "off-hand", featureCount: 4, offensiveInscription: true }).offensiveInscriptionRE, 2); assert.equal(restrictedPools({ slot: "off-hand", featureCount: 5, offensiveInscription: true }).offensiveInscriptionRE, 4); // 9
assert(thaumSource.includes("physicalToSpecialContext") && thaumSource.includes('category: "Special"')); // 10
assert.deepEqual([0, 0.25, 0.5, 1, 1.5, 2].map(drawPowerEffectiveness), [0, 0.5, 1, 1.5, 1.5, 1.5]); // 11-12
assert.equal(nextEffectivenessStep(0.25), 0.5);
assert(thaumSource.includes('mode: "status-repeat"') && thaumSource.includes("frequencyBypassCount: 1")); // 13
assert.equal(crossedHalfHp({ before: 50, after: 49, max: 100 }), true); assert.equal(crossedHalfHp({ before: 49, after: 40, max: 100 }), false); // 14
assert(thaumSource.includes("ignoreHpAutomation")); // 15
assert(thaumSource.includes("restoreFrequency") && thaumSource.includes('item.type')); // 16-17
assert(tattooSource.includes("disableRuneUntilSceneEnd") && thaumSource.includes("sourceRuneUuid")); // 18
assert.equal(startAnewDamageBase(10), 14); assert.equal(startAnewDamageBase(15), 18); // 19
assert(thaumSource.includes('addKeyword: keywords.some') && thaumSource.includes('"Smite"')); // 20
assert(thaumSource.includes("cannotMiss")); // 21
assert(tattooSource.includes('Hooks.on("preDeleteCombat"') && tattooSource.includes('Hooks.on("canvasReady"')); // 22, 33
assert.deepEqual(activeThresholds(7), []); assert.deepEqual(activeThresholds(8), [8]); // 23
assert.deepEqual(activeThresholds(13), [8]); assert.deepEqual(activeThresholds(14), [8, 14]); // 24
assert.deepEqual(activeThresholds(19), [8, 14]); assert.deepEqual(activeThresholds(20), [8, 14, 20]); // 25
assert.equal(thresholdState({ defensiveRE: 7 }).defensive8, null); assert.equal(thresholdState({ defensiveRE: 8, focusRank: 4 }).defensive8.damageReduction, 8); // 26
assert.equal(thresholdState({ defensiveRE: 13 }).defensive14, null); assert.equal(thresholdState({ defensiveRE: 14 }).defensive14.defenseDefaultStage, 1); // 27
assert.equal(thresholdState({ defensiveRE: 19 }).defensive20, null); assert.equal(thresholdState({ defensiveRE: 20 }).defensive20.frequency, "round"); // 28
assert.equal(defensiveDamageReduction("expert", "adept"), 10); // 29
assert.deepEqual(canTriggerRoundEffect({ combatId: "c", round: 2, lastTrigger: "c:2" }), { key: "c:2", allowed: false }); // 30
assert(thresholdSource.includes("threshold-lost") && thresholdSource.includes("effect.delete")); // 31
assert.equal(countTattooRE([{ active: true, assignments: [{ reCost: 8, effectCategory: "damaging-attack", active: false }] }]).offensive, 0); // 32
assert.equal(twoTicks(40, 100, 10), 60);
assert.equal(THAUMATURGE_OFFENSE_8_AC_DELTA, 1);
assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(treasureMemoryCapacity), [0, 0, 1, 1, 2, 2, 3]); // 34
assert.deepEqual(normalizeMemorizedTreasureRunes(["a", "a", "", null, "b"]), ["a", "b"]); // 35
assert.deepEqual(runeAccessDecision({ hasThaumaturge: true, runeTier: "standard" }), { allowed: true, reason: "standard-rune" }); // 36
assert.deepEqual(runeAccessDecision({ hasThaumaturge: false, runeTier: "standard" }), { allowed: false, reason: "thaumaturge-required" }); // 37
assert.deepEqual(runeAccessDecision({ hasThaumaturge: true, runeTier: "treasure", sourceRuneUuid: "T1", memorizedTreasureRunes: [] }), { allowed: false, reason: "treasure-rune-not-memorized" }); // 38
assert.deepEqual(runeAccessDecision({ hasThaumaturge: true, runeTier: "treasure", sourceRuneUuid: "T1", memorizedTreasureRunes: ["T1"] }), { allowed: true, reason: "memorized-treasure-rune" }); // 39
assert(runeMemorySource.includes("isNonClassThaumaturgeFeature") && runeMemorySource.includes('metadata?.kind !== "class"')); // 40
assert(runeMemorySource.includes("Ce choix est permanent") && !runeMemorySource.includes("forgetTreasureRune")); // 41
assert(tattooSource.includes("input?.runeItemId ?? input?.sourceRuneUuid"));

const thresholdEffects = effects.filter((entry) => entry.flags?.[MODULE_ID]?.kind === "threshold");
assert.equal(thresholdEffects.length, 6);
assert(thresholdEffects.every((entry) => entry.system.rules.some((rule) => rule.key === "ActionPoint" && rule.boundValue === 1)));
assert(migrationSource.includes("dryRun = true"));
assert(migrationSource.includes("ambiguous"));
assert(!migrationSource.includes("deleteEmbeddedDocuments"));
assert.equal(contentMap.version, "0.6.0");

const allText = JSON.stringify([...swashDocs, ...thaumDocs, ...thresholdEffects]);
assert(!allText.includes("undefined"));
assert(!allText.includes("Rune Weaver"));
assert(!allText.includes("The Art of Runic Tattoos"));

console.log("Pokemon FG Swashbuckler/Thaumaturge validation passed (21 + 41 acceptance scenarios, data and migration checks)." );
