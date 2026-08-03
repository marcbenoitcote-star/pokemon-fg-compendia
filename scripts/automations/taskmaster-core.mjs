export const MAX_TEMPORARY_INJURIES = 5;

export function normalizeInjuryCount(value) {
  const number = Math.trunc(Number(value ?? 0));
  return Math.max(0, Number.isFinite(number) ? number : 0);
}

export function normalizeTickValue(value, totalHealth = 0) {
  const number = Math.trunc(Number(value));
  if (Number.isFinite(number) && number >= 0) return number;
  return Math.max(0, Math.floor(normalizeInjuryCount(totalHealth) / 10));
}

export function addTemporaryInjuries(current, added, maximum = MAX_TEMPORARY_INJURIES) {
  const limit = normalizeInjuryCount(maximum);
  return Math.min(
    limit,
    normalizeInjuryCount(current) + normalizeInjuryCount(added)
  );
}

export function shouldBlockEffectHpLoss({
  hasImmunity = false,
  damage = 0,
  itemType = null,
  rollOptions = [],
} = {}) {
  if (!hasImmunity) return false;
  const total = typeof damage === "number" ? damage : Number(damage?.total ?? 0);
  if (!Number.isFinite(total) || total <= 0) return false;
  if (typeof damage === "number") return true;
  if (["condition", "effect"].includes(String(itemType ?? "").toLowerCase())) return true;
  return Array.from(rollOptions ?? []).includes("damage:component:effect");
}

export function computeEffectiveInjuryState({
  permanentInjuries = 0,
  temporaryInjuries = 0,
  hasHardened = false,
  healthPenaltyCap = null,
  totalHealth = 0,
  tickValue,
} = {}) {
  const permanent = normalizeInjuryCount(permanentInjuries);
  const temporary = normalizeInjuryCount(temporaryInjuries);
  const effectiveInjuries = Math.max(permanent, temporary);
  const requestedCap = healthPenaltyCap === null || healthPenaltyCap === undefined
    ? Number.NaN
    : Number(healthPenaltyCap);
  const cap = Number.isFinite(requestedCap) && requestedCap >= 0
    ? Math.trunc(requestedCap)
    : hasHardened ? 5 : null;
  const healthPenaltyInjuries = cap === null
    ? effectiveInjuries
    : Math.min(effectiveInjuries, cap);
  const baseMaximumHealth = normalizeInjuryCount(totalHealth);
  const officialTickValue = normalizeTickValue(tickValue, baseMaximumHealth);
  const injuryHealthPenalty = healthPenaltyInjuries * officialTickValue;
  const maximumHealth = Math.max(0, baseMaximumHealth - injuryHealthPenalty);

  return {
    permanentInjuries: permanent,
    temporaryInjuries: temporary,
    effectiveInjuries,
    healthPenaltyInjuries,
    hasHardened: Boolean(hasHardened),
    tickValue: officialTickValue,
    injuryHealthPenalty,
    baseMaximumHealth,
    maximumHealth,
  };
}
