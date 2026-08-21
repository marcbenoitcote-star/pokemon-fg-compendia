import { THAUMATURGE_OFFENSE_8_AC_DELTA } from "../config/class-homebrew-decisions.mjs";

export const TATTOO_BASE_RE = Object.freeze({
  "main-hand": 5,
  "off-hand": 5,
  body: 6,
  head: 2,
  foot: 2,
});

export const THRESHOLDS = Object.freeze([8, 14, 20]);
export const SKILL_RANKS = Object.freeze({ untrained: 1, pathetic: 1, amateur: 2, novice: 3, adept: 4, expert: 5, master: 6 });

export function treasureMemoryCapacity(nonClassFeatureCount) {
  return Math.max(0, Math.floor((Number(nonClassFeatureCount) || 0) / 2));
}

export function normalizeMemorizedTreasureRunes(value = []) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((entry) => String(entry ?? "").trim()).filter(Boolean))];
}

export function runeAccessDecision({ hasThaumaturge = false, runeTier = "unknown", sourceRuneUuid = null, memorizedTreasureRunes = [] } = {}) {
  if (!hasThaumaturge) return { allowed: false, reason: "thaumaturge-required" };
  if (runeTier === "standard") return { allowed: true, reason: "standard-rune" };
  if (runeTier !== "treasure") return { allowed: false, reason: "unsupported-rune-tier" };
  const source = String(sourceRuneUuid ?? "").trim();
  const memorized = normalizeMemorizedTreasureRunes(memorizedTreasureRunes);
  return memorized.includes(source)
    ? { allowed: true, reason: "memorized-treasure-rune" }
    : { allowed: false, reason: "treasure-rune-not-memorized" };
}

export function nextEffectivenessStep(value) {
  const current = Number(value);
  if (!Number.isFinite(current) || current <= 0) return 0;
  if (current < 0.5) return 0.5;
  if (current < 1) return 1;
  return 1.5;
}

export function drawPowerEffectiveness(value) {
  return Math.min(1.5, nextEffectivenessStep(value));
}

export function startAnewDamageBase(value) {
  return Math.max((Number(value) || 0) + 3, 14);
}

export function crossedHalfHp({ before, after, max }) {
  const maximum = Number(max);
  if (!(maximum > 0)) return false;
  return Number(before) >= maximum / 2 && Number(after) < maximum / 2;
}

export function twoTicks(current, max, tick) {
  return Math.min(Number(max) || 0, (Number(current) || 0) + (2 * (Number(tick) || 0)));
}

export function normalizeSkillRank(value) {
  if (typeof value === "number") return Math.max(0, Math.trunc(value));
  return SKILL_RANKS[String(value ?? "").toLowerCase()] ?? 0;
}

export function defensiveDamageReduction(focus, occultEducation) {
  return 2 * Math.max(normalizeSkillRank(focus), normalizeSkillRank(occultEducation));
}

export function activeThresholds(reInUse) {
  const value = Math.max(0, Number(reInUse) || 0);
  return THRESHOLDS.filter((threshold) => value >= threshold);
}

export function thresholdState({ offensiveRE = 0, defensiveRE = 0, focusRank = 0, occultEducationRank = 0 }) {
  const offensive = activeThresholds(offensiveRE);
  const defensive = activeThresholds(defensiveRE);
  return {
    offensiveRE: Number(offensiveRE) || 0,
    defensiveRE: Number(defensiveRE) || 0,
    offensive,
    defensive,
    offensive8: offensive.includes(8) ? { damageBase: 2, ac: THAUMATURGE_OFFENSE_8_AC_DELTA } : null,
    offensive14: offensive.includes(14) ? { criticalRange: 2, effectRange: 2 } : null,
    offensive20: offensive.includes(20) ? { suppressShieldReactions: true } : null,
    defensive8: defensive.includes(8) ? { damageReduction: defensiveDamageReduction(focusRank, occultEducationRank) } : null,
    defensive14: defensive.includes(14) ? { defenseDefaultStage: 1, specialDefenseDefaultStage: 1 } : null,
    defensive20: defensive.includes(20) ? { temporaryHpTicks: 1, frequency: "round" } : null,
  };
}

export function restrictedPools({ slot, featureCount = 0, offensiveInscription = false, defensiveInscription = false }) {
  const baseRE = TATTOO_BASE_RE[slot] ?? 0;
  const offensiveSlot = slot === "main-hand" || slot === "off-hand";
  const defensiveSlot = slot === "head" || slot === "body" || slot === "foot";
  return {
    baseRE,
    offensiveInscriptionRE: offensiveInscription && offensiveSlot ? (Number(featureCount) >= 5 ? 4 : 2) : 0,
    defensiveInscriptionRE: defensiveInscription && defensiveSlot ? 1 : 0,
  };
}

export function allocateRestrictedRE({ assignments = [], pools }) {
  const remaining = { ...pools };
  const allocations = [];
  for (const assignment of assignments) {
    let cost = Math.max(0, Number(assignment.reCost) || 0);
    const allocation = { id: assignment.id ?? null, baseRE: 0, offensiveInscriptionRE: 0, defensiveInscriptionRE: 0, valid: true };
    const canUseOffense = assignment.runeTier === "standard" && assignment.effectCategory === "damaging-attack";
    const canUseDefense = assignment.isBasicRune === true && assignment.effectCategory === "defensive-effect";
    for (const pool of ["baseRE", canUseOffense ? "offensiveInscriptionRE" : null, canUseDefense ? "defensiveInscriptionRE" : null].filter(Boolean)) {
      const used = Math.min(cost, Math.max(0, Number(remaining[pool]) || 0));
      allocation[pool] += used;
      remaining[pool] -= used;
      cost -= used;
    }
    allocation.valid = cost === 0;
    allocation.unallocated = cost;
    allocations.push(allocation);
  }
  return { valid: allocations.every((entry) => entry.valid), allocations, remaining };
}

export function countTattooRE(tattoos = []) {
  return tattoos.reduce((totals, tattoo) => {
    if (tattoo.active === false || tattoo.disabledUntilSceneEnd || tattoo.blockedByEquipment) return totals;
    for (const assignment of tattoo.assignments ?? []) {
      if (assignment.active === false) continue;
      const cost = Number(assignment.reCost) || 0;
      if (assignment.effectCategory === "damaging-attack") totals.offensive += cost;
      if (assignment.effectCategory === "defensive-effect") totals.defensive += cost;
    }
    return totals;
  }, { offensive: 0, defensive: 0 });
}

export function canTriggerRoundEffect({ combatId, round, lastTrigger }) {
  const key = combatId && Number.isInteger(round) ? `${combatId}:${round}` : null;
  return { key, allowed: Boolean(key) && key !== lastTrigger };
}
