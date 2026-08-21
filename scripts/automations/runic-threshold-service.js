import { canTriggerRoundEffect, countTattooRE, defensiveDamageReduction, thresholdState } from "./thaumaturge-core.mjs";

const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const EFFECTS = Object.freeze({
  "offensive:8": `Compendium.${MODULE_ID}.effects.Item.04e0ff0514c45466`,
  "offensive:14": `Compendium.${MODULE_ID}.effects.Item.ffdd7c611f29249c`,
  "offensive:20": `Compendium.${MODULE_ID}.effects.Item.7febb9026aa02ef8`,
  "defensive:8": `Compendium.${MODULE_ID}.effects.Item.927adcdd432df73a`,
  "defensive:14": `Compendium.${MODULE_ID}.effects.Item.47a22a3d9f76cbc9`,
  "defensive:20": `Compendium.${MODULE_ID}.effects.Item.78a311ffc6985a25`,
});
const queued = new Map();

Hooks.once("ready", () => {
  if (game.system.id !== "ptu") return;
  exposeApi();
});
Hooks.on("updateActor", (actor, changes, options, userId) => {
  if (userId !== game.user.id) return;
  if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.runicTattoos`)
    || foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.runicTattooRevision`)
    || foundry.utils.hasProperty(changes, "system.skills.focus")
    || foundry.utils.hasProperty(changes, "system.skills.occultEd")) queueSync(actor, "tattoo-or-skill-update");
  handleDefensiveTwenty(actor, changes, options).catch((error) => warn("temporary-hp", error));
});
Hooks.on("createItem", (item, _options, userId) => {
  if (userId === game.user.id && item.actor && item.flags?.[MODULE_ID]?.classSlug === "thaumaturge") queueSync(item.actor, "feature-create");
});
Hooks.on("deleteItem", (item, _options, userId) => {
  if (userId === game.user.id && item.actor && (item.flags?.[MODULE_ID]?.classSlug === "thaumaturge" || item.flags?.[MODULE_ID]?.kind === "threshold")) queueSync(item.actor, "item-delete");
});

function warn(scope, error) {
  console.error(`${MODULE_ID} | Runic threshold ${scope} failed.`, error);
}

function queueSync(actor, reason) {
  if (!actor?.isOwner) return;
  const key = actor.uuid;
  clearTimeout(queued.get(key));
  queued.set(key, globalThis.setTimeout(() => {
    queued.delete(key);
    synchronizeThresholds(actor, { reason }).catch((error) => warn("sync", error));
  }, 80));
}

function skillRank(actor, key) {
  return actor?.system?.skills?.[key]?.rank ?? actor?.system?.skills?.[key]?.value?.total ?? 0;
}

function getState(actor) {
  const tattoos = game[MODULE_API]?.runicTattoos?.getTattoos?.(actor, { live: true }) ?? [];
  const used = countTattooRE(tattoos);
  return thresholdState({
    offensiveRE: used.offensive,
    defensiveRE: used.defensive,
    focusRank: skillRank(actor, "focus"),
    occultEducationRank: skillRank(actor, "occultEd"),
  });
}

function effectFor(actor, branch, threshold) {
  const uuid = EFFECTS[`${branch}:${threshold}`];
  return actor.items.find((item) => item.flags?.core?.sourceId === uuid || item.flags?.[MODULE_ID]?.threshold?.key === `${branch}:${threshold}`);
}

async function sourceData(uuid) {
  const source = await fromUuid(uuid);
  if (!source) throw new Error(`Missing threshold source ${uuid}`);
  const data = source.toObject();
  delete data._id;
  return data;
}

function choices(actor) {
  return foundry.utils.deepClone(actor.flags?.[MODULE_ID]?.thaumaturge?.thresholdChoices ?? {});
}

async function bindThreshold(actor, branch, threshold) {
  if (!actor?.isOwner || !["offensive", "defensive"].includes(branch) || ![8, 14, 20].includes(Number(threshold))) {
    throw new Error("Choix de seuil invalide ou permission insuffisante.");
  }
  const state = getState(actor);
  const active = state[branch];
  const numeric = Number(threshold);
  if (!active.includes(numeric)) throw new Error(`${numeric} RE ${branch} ne sont pas actifs.`);
  const lower = [8, 14, 20].filter((value) => value < numeric);
  const configured = choices(actor);
  if (lower.some((value) => !configured[`${branch}:${value}`])) throw new Error("Traitez d’abord les seuils précédents de cette branche.");
  if (!effectFor(actor, branch, numeric) && Number(actor.system.ap?.value) < 1) throw new Error("1 AP disponible est requis pour lier cet effet.");
  await actor.update({ [`flags.${MODULE_ID}.thaumaturge.thresholdChoices.${branch}:${numeric}`]: true }, { render: false });
  return ensureThresholdEffect(actor, branch, numeric, state);
}

async function ensureThresholdEffect(actor, branch, threshold, state = getState(actor)) {
  const existing = effectFor(actor, branch, threshold);
  if (existing) return existing;
  if (!state[branch].includes(threshold)) return null;
  if (Number(actor.system.ap?.value) < 1) return null;
  const uuid = EFFECTS[`${branch}:${threshold}`];
  const data = await sourceData(uuid);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.threshold`, { key: `${branch}:${threshold}`, branch, threshold, stateAtBinding: state, version: 1 });
  if (branch === "defensive" && threshold === 8) {
    const dr = defensiveDamageReduction(skillRank(actor, "focus"), skillRank(actor, "occultEd"));
    data.system.rules.push(
      { key: "ActiveEffectLike", mode: "add", path: "system.modifiers.damageReduction.physical.mod", value: dr, priority: 20, predicate: [], phase: "applyAEs" },
      { key: "ActiveEffectLike", mode: "add", path: "system.modifiers.damageReduction.special.mod", value: dr, priority: 20, predicate: [], phase: "applyAEs" },
    );
  }
  const [created] = await actor.createEmbeddedDocuments("Item", [data], { [MODULE_ID]: { reason: "bind-threshold" } });
  return created;
}

async function synchronizeThresholds(actor, { reason = "manual" } = {}) {
  if (!actor?.isOwner) return null;
  const state = getState(actor);
  const configured = choices(actor);
  const removed = [];
  const created = [];
  const updated = [];
  for (const branch of ["offensive", "defensive"]) {
    for (const threshold of [8, 14, 20]) {
      const effect = effectFor(actor, branch, threshold);
      const reached = state[branch].includes(threshold);
      if (effect && !reached) {
        await effect.delete({ [MODULE_ID]: { reason: "threshold-lost" } });
        removed.push(`${branch}:${threshold}`);
      } else if (!effect && reached && configured[`${branch}:${threshold}`]) {
        const result = await ensureThresholdEffect(actor, branch, threshold, state);
        if (result) created.push(`${branch}:${threshold}`);
      } else if (effect && reached && branch === "defensive" && threshold === 8) {
        const dr = state.defensive8?.damageReduction ?? 0;
        const rules = foundry.utils.deepClone(effect.system.rules ?? []);
        let changed = false;
        for (const rule of rules) {
          if (rule.key === "ActiveEffectLike" && String(rule.path).includes("system.modifiers.damageReduction") && Number(rule.value) !== dr) {
            rule.value = dr;
            changed = true;
          }
        }
        if (changed) {
          await effect.update({ "system.rules": rules }, { render: false });
          updated.push(`${branch}:${threshold}`);
        }
      }
    }
  }
  await actor.update({ [`flags.${MODULE_ID}.thaumaturge.thresholdState`]: state, [`flags.${MODULE_ID}.thaumaturge.thresholdSync`]: { reason, removed, created, updated, timestamp: Date.now() } }, { render: false, [MODULE_ID]: { ignoreHpAutomation: true } });
  return { state, removed, created, updated };
}

async function handleDefensiveTwenty(actor, changes, options) {
  if (options?.[MODULE_ID]?.ignoreHpAutomation || !actor?.isOwner || !effectFor(actor, "defensive", 20)) return;
  const next = foundry.utils.getProperty(changes, "system.health.value");
  if (next === undefined) return;
  const previous = Number(options?.ptu?.[actor.id]?.oldHpValue ?? actor.system.health.value);
  if (!(Number(next) < previous)) return;
  const round = canTriggerRoundEffect({
    combatId: game.combat?.id,
    round: game.combat?.round,
    lastTrigger: actor.flags?.[MODULE_ID]?.thaumaturge?.defensive20LastRound,
  });
  if (!round.allowed) return;
  const tick = Number(actor.system.health?.tick) || Math.floor(Number(actor.system.health?.total ?? actor.system.health?.max) / 10);
  const current = Number(actor.system.tempHp?.value) || 0;
  await actor.update({
    "system.tempHp.value": Math.max(current, tick),
    [`flags.${MODULE_ID}.thaumaturge.defensive20LastRound`]: round.key,
  }, { render: false, [MODULE_ID]: { ignoreHpAutomation: true } });
}

function attackContext(actor, attack) {
  const provenance = attack?.flags?.[MODULE_ID]?.runes;
  if (!provenance?.thaumaturgeAttack) return null;
  const state = getState(actor);
  return {
    attackUuid: attack.uuid,
    provenance,
    damageBaseBonus: effectFor(actor, "offensive", 8) ? 2 : 0,
    acDelta: effectFor(actor, "offensive", 8) ? 1 : 0,
    criticalRangeBonus: effectFor(actor, "offensive", 14) ? 2 : 0,
    effectRangeBonus: effectFor(actor, "offensive", 14) ? 2 : 0,
    suppressShieldReactions: Boolean(effectFor(actor, "offensive", 20)),
    state,
  };
}

function exposeApi() {
  const api = { EFFECTS, getState, bindThreshold, synchronizeThresholds, attackContext };
  game[MODULE_API] ??= {};
  game[MODULE_API].runicThresholds = api;
  const module = game.modules.get(MODULE_ID);
  if (module) { module.api ??= {}; module.api.runicThresholds = api; }
}
