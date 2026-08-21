import {
  FINISHER_COUNTS_POST_SPEND_SWAGGER,
  SWASHBUCKLER_SWAGGER_RESET,
} from "../config/class-homebrew-decisions.mjs";

export const PANACHE_FIXED_D20 = Object.freeze({
  accuracy: 10,
  save: 10,
  skill: 20,
});

export function combatTurnKey(combat) {
  if (!combat?.id || !Number.isInteger(combat.round) || !Number.isInteger(combat.turn)) {
    return null;
  }
  return `${combat.id}:${combat.round}:${combat.turn}`;
}

export function canGainPanache({ hasPanache, lastSpentTurn, currentTurn }) {
  if (hasPanache) return false;
  return !(currentTurn && lastSpentTurn === currentTurn);
}

export function qualifiesForPanache({ naturalD20, singleTarget, hasPanache, lastSpentTurn, currentTurn }) {
  return Number(naturalD20) >= 13
    && singleTarget === true
    && canGainPanache({ hasPanache, lastSpentTurn, currentTurn });
}

export function panacheSubstitutionValue(kind, { inCombat = false } = {}) {
  if (kind === "skill" && !inCombat) return null;
  return PANACHE_FIXED_D20[kind] ?? null;
}

export function spendPanacheState({ swagger = 0, currentTurn = null }) {
  return {
    hasPanache: false,
    swagger: Math.max(0, Number(swagger) || 0) + 1,
    lastSpentTurn: currentTurn,
  };
}

export function shouldResetSwagger(policy = SWASHBUCKLER_SWAGGER_RESET, event) {
  return policy === event
    || (policy === "scene" && event === "scene")
    || (policy === "combat" && event === "combat");
}

export function finisherSwagger({ swaggerBeforeSpend = 0, countsPostSpend = FINISHER_COUNTS_POST_SPEND_SWAGGER }) {
  const before = Math.max(0, Number(swaggerBeforeSpend) || 0);
  return countsPostSpend ? before + 1 : before;
}

export function finisherEffects(swagger) {
  const value = Math.max(0, Number(swagger) || 0);
  return {
    swagger: value,
    offGuard: value >= 2,
    vulnerable: value >= 2,
    exhaust: value >= 2,
    ignorePositiveDefenseStages: value >= 3,
    setDefenseStageAfterDamage: value >= 3 ? -2 : null,
    automaticCriticalOnHit: value >= 4,
    minimumDamageBase: value >= 5 ? 20 : null,
    suppressOtherDamageBaseModifiers: value >= 5,
  };
}

export function applyFinisherDamageBase(base, swagger) {
  const effects = finisherEffects(swagger);
  const current = Number(base) || 0;
  return effects.minimumDamageBase ? Math.max(current, effects.minimumDamageBase) : current;
}

export function isSingleTargetRange(range, targetCount) {
  if (Number(targetCount) !== 1) return false;
  const value = String(range ?? "").toLowerCase();
  return !/(burst|blast|cone|line|field|all targets|\b\d+ targets?\b)/i.test(value);
}

export function parryOutcome({ total, dc, penalty = -4 }) {
  const adjustedTotal = Number(total) + Number(penalty);
  return { adjustedTotal, hit: adjustedTotal >= Number(dc) };
}

export function flashyDodgeQualifies({ attackTotal, dc, damaging = true }) {
  return damaging === true && Number(dc) - Number(attackTotal) >= 5;
}

export function normalizeTechniqueSelections(values) {
  return [...new Set((values ?? []).filter(Boolean))];
}

export function validateTechniqueSelections(values, required = 2) {
  const selections = normalizeTechniqueSelections(values);
  return { valid: selections.length === required, selections, required };
}

export function isEligibleSmallMeleeWeapon({ equipped, category, size, range }) {
  if (!equipped) return false;
  const terms = `${category ?? ""} ${size ?? ""} ${range ?? ""}`.toLowerCase();
  return terms.includes("small") && (terms.includes("melee") || terms.includes("mêlée"));
}

export function weaponQualificationSkills({ normalSkill, swashbuckler = false, eligibleSmallMeleeWeapon = false }) {
  const values = [normalSkill].filter(Boolean);
  if (swashbuckler && eligibleSmallMeleeWeapon) values.push("acrobatics", "charm");
  return [...new Set(values)];
}
