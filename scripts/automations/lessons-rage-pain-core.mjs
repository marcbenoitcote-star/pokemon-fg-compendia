export function normalizeCount(value) {
  const number = Math.trunc(Number(value ?? 0));
  return Math.max(0, Number.isFinite(number) ? number : 0);
}

export function computeLessonsState({
  injuries = 0,
  temporaryInjuries = 0,
  combatRank = 0,
  intimidateRank = 0,
  totalHealth = 0,
  tickValue,
} = {}) {
  const permanent = normalizeCount(injuries);
  const temporary = normalizeCount(temporaryInjuries);
  const effectiveInjuries = Math.max(permanent, temporary);
  const highestSkillRank = Math.max(normalizeCount(combatRank), normalizeCount(intimidateRank));
  const damageBonus = effectiveInjuries >= 1
    ? highestSkillRank + (effectiveInjuries * 2)
    : 0;
  const baseMaximumHealth = normalizeCount(totalHealth);
  const normalizedTick = Number.isFinite(Number(tickValue))
    ? normalizeCount(tickValue)
    : Math.floor(baseMaximumHealth / 10);
  const healthPenaltyInjuries = Math.min(effectiveInjuries, 2);

  return {
    injuries: permanent,
    temporaryInjuries: temporary,
    effectiveInjuries,
    highestSkillRank,
    damageBonus,
    healthPenaltyInjuries,
    maximumHealth: Math.max(0, baseMaximumHealth - (healthPenaltyInjuries * normalizedTick)),
    tiers: {
      tier1: effectiveInjuries >= 1,
      tier2: effectiveInjuries >= 2,
      tier3: effectiveInjuries >= 3,
      tier4: effectiveInjuries >= 4,
      tier5: effectiveInjuries >= 5,
    },
  };
}
