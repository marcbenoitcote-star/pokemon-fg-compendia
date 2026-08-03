export const PSI_THRESHOLDS = [20, 40, 60, 80, 100, 120, 140, 160, 180, 200];

export function normalizePsiValue(value, minimum = 0, maximum = 200) {
  const number = Math.trunc(Number(value ?? minimum));
  const normalized = Number.isFinite(number) ? number : minimum;
  return Math.min(maximum, Math.max(minimum, normalized));
}

export function computePsiTierState({ psi = 0, focusRank = 0, occultEducationRank = 0 } = {}) {
  const value = normalizePsiValue(psi);
  const highestPsychicSkillRank = Math.max(
    normalizePsiValue(focusRank, 0, Number.MAX_SAFE_INTEGER),
    normalizePsiValue(occultEducationRank, 0, Number.MAX_SAFE_INTEGER)
  );
  const earlyTierMultiplier = value >= 100 ? 2 : 1;
  const advancedTierMultiplier = value >= 200 ? 2 : 1;

  return {
    psi: value,
    highestPsychicSkillRank,
    earlyTierMultiplier,
    advancedTierMultiplier,
    tier20: value >= 20,
    tier40: value >= 40,
    tier60: value >= 60,
    tier80: value >= 80,
    tier100: value >= 100,
    tier120: value >= 120,
    tier140: value >= 140,
    tier160: value >= 160,
    tier180: value >= 180,
    tier200: value >= 200,
    psychicDamageBonus: value >= 20 ? highestPsychicSkillRank * earlyTierMultiplier : 0,
    effectRangeBonus: value >= 40 ? 2 * earlyTierMultiplier : 0,
    specialEvasionBonus: value >= 60 ? 2 * earlyTierMultiplier : 0,
    criticalRangeBonus: value >= 80 ? 2 * earlyTierMultiplier : 0,
    saveCheckPenalty: value >= 120 ? 2 * advancedTierMultiplier : 0,
    incomingAccuracyPenalty: value >= 140 ? advancedTierMultiplier : 0,
    ignoredEvasion: value >= 160 ? advancedTierMultiplier : 0,
    mindRendHpLoss: value >= 180 ? highestPsychicSkillRank * advancedTierMultiplier : 0,
    reducePsychicResistance: value >= 200,
  };
}

export function computePsiGain({ previous = 0, gain = 0, maximum = 200 } = {}) {
  const max = Math.max(0, Math.trunc(Number(maximum) || 200));
  const prior = normalizePsiValue(previous, 0, max);
  const rolledGain = Math.max(0, Math.trunc(Number(gain) || 0));
  const current = Math.min(max, prior + rolledGain);
  const temporaryHpGain = prior >= 200
    ? rolledGain
    : prior >= 100 ? Math.floor(rolledGain / 2) : 0;
  return {
    previous: prior,
    current,
    gain: rolledGain,
    addedPsi: current - prior,
    temporaryHpGain,
  };
}

export function reducePsychicResistance(value) {
  const current = Number(value);
  if (!Number.isFinite(current) || current <= 0 || current >= 1) return current;
  return Math.min(1, current * 2);
}
