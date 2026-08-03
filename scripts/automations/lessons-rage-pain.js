import { computeLessonsState } from "./lessons-rage-pain-core.mjs";

const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const STATUS_MODULE_ID = "ptr1e-status-afflictions";
const RULE_KEY = "LessonsRagePain";
const FEATURE_IDENTIFIER = "lessons-in-rage-pain-udt";
const EFFECT_IDENTIFIER = "effect-lessons-rage-pain-udt";
const FEATURE_UUID = "Compendium.pokemon-fg-compendia.feats.Item.PVuxyGtAEGrZMRel";
const EFFECT_UUID = "Compendium.pokemon-fg-compendia.effects.Item.Npz8EUcFcDoecKVn";
const AUTOMATION_VERSION = 1;
const pendingRefreshes = new Map();

Hooks.once("setup", () => {
  if (game.system.id === "ptu") registerRuleElement();
});

Hooks.once("ready", () => {
  if (game.system.id !== "ptu") return;
  registerRuleElement();
  exposeApi();
  globalThis.setTimeout(() => {
    synchronizeOwnedActors().catch((error) => warn("ready-sync", error));
  }, 0);
  console.log(`${MODULE_ID} | Lessons In Rage & Pain automation ready.`);
});

Hooks.on("preCreateItem", (item) => {
  const actor = item?.actor;
  if (!actor || !isLessonsEffect(item)) return;
  const existing = getLessonsEffects(actor).find((entry) => entry.id !== item.id);
  if (!existing) return;
  globalThis.setTimeout(() => {
    synchronizeEffect(existing, { enabled: true }).catch((error) => warn("duplicate-sync", error));
  }, 0);
  notify("warn", `Lessons In Rage & Pain | ${actor.name} possède déjà cet Effect; la copie existante est conservée.`);
  return false;
});

Hooks.on("createItem", (item, options) => {
  if (!item?.actor || options?.[MODULE_ID]?.skipUdtEffectRecalculation) return;
  if (isLessonsFeature(item)) {
    globalThis.setTimeout(() => {
      ensureLessonsEffect(item.actor, item).catch((error) => warn("feature-created", error));
    }, 0);
  }
  if (isLessonsEffect(item)) scheduleRefresh(item.actor, "effect-created");
});

Hooks.on("updateItem", (item, changes, options) => {
  if (!item?.actor || options?.[MODULE_ID]?.skipUdtEffectRecalculation) return;
  if (isLessonsFeature(item)) {
    const enabled = item.system?.enabled !== false;
    globalThis.setTimeout(() => {
      ensureLessonsEffect(item.actor, item, { enabled }).catch((error) => warn("feature-updated", error));
    }, 0);
  }
  if (isLessonsEffect(item) || isLessonsFeature(item)) scheduleRefresh(item.actor, "item-updated");
});

Hooks.on("deleteItem", (item, options) => {
  if (!item?.actor || options?.[MODULE_ID]?.skipUdtEffectRecalculation) return;
  if (isLessonsFeature(item)) {
    const effect = getLessonsEffects(item.actor)[0];
    if (effect) {
      globalThis.setTimeout(() => {
        effect.update(
          { "system.enabled": false },
          { [MODULE_ID]: { skipUdtEffectRecalculation: true } }
        ).catch((error) => warn("feature-deleted", error));
      }, 0);
    }
  }
  if (isLessonsEffect(item) || isLessonsFeature(item)) scheduleRefresh(item.actor, "item-deleted");
});

function registerRuleElement() {
  const RuleElements = CONFIG.PTU?.rule?.elements;
  if (!RuleElements?.custom || RuleElements.custom[RULE_KEY]) return;
  const BaseRuleElement = Object.getPrototypeOf(RuleElements.builtin?.RollOption);
  if (!BaseRuleElement?.defineSchema) return;

  class LessonsRagePainRuleElement extends BaseRuleElement {
    constructor(source, item, options) {
      super({ priority: 1, ...source }, item, options);
    }

    static defineSchema() {
      return { ...super.defineSchema() };
    }

    onApplyActiveEffects() {
      if (this.ignored || !this.test() || !isLessonsEffect(this.item)) return;
      publishLessonsRuntime(this.actor);
    }

    beforePrepareData() {
      if (this.ignored || !this.test() || !isLessonsEffect(this.item)) return;
      const state = publishLessonsRuntime(this.actor);
      if (!state.tiers.tier5) return;
      const ImmunityData = globalThis.IWR?.ImmunityData;
      if (!ImmunityData || !Array.isArray(this.actor?.synthetics?.effectiveness)) return;
      this.actor.synthetics.effectiveness.push(() => new ImmunityData({
        type: "effect-damage",
        source: this.item.uuid,
      }));
    }
  }

  RuleElements.custom[RULE_KEY] = LessonsRagePainRuleElement;
}

function publishLessonsRuntime(actor) {
  const state = getLessonsState(actor);
  const domain = (actor.rollOptions.all ??= {});
  domain["effect:lessons-rage-pain"] = true;
  for (let tier = 1; tier <= 5; tier += 1) {
    const option = `effect:lessons-rage-pain:tier:${tier}`;
    if (state.tiers[`tier${tier}`]) domain[option] = true;
    else delete domain[option];
  }
  if (actor.system?.health) {
    actor.system.health.temporaryInjuries = state.temporaryInjuries;
    actor.system.health.effectiveInjuries = state.effectiveInjuries;
  }
  return state;
}

function getLessonsState(actor) {
  const totalHealth = Number(actor?.system?.health?.total ?? 0);
  const tickValue = Number(actor?.system?.health?.tick);
  return computeLessonsState({
    injuries: getPermanentInjuries(actor),
    temporaryInjuries: getTemporaryInjuries(actor),
    combatRank: actor?.system?.skills?.combat?.value?.total ?? 0,
    intimidateRank: actor?.system?.skills?.intimidate?.value?.total ?? 0,
    totalHealth,
    tickValue: Number.isFinite(tickValue) ? tickValue : undefined,
  });
}

function getPermanentInjuries(actor) {
  return foundry.utils.getProperty(actor?._source, "system.health.injuries")
    ?? actor?.system?.health?.injuries
    ?? 0;
}

function getTemporaryInjuries(actor) {
  const module = game.modules.get(STATUS_MODULE_ID);
  if (module?.active && typeof game.ptrStatus?.getTemporaryInjuries === "function") {
    try {
      return game.ptrStatus.getTemporaryInjuries(actor);
    } catch (error) {
      warn("temporary-injury-read", error);
    }
  }
  return actor?.system?.health?.temporaryInjuries ?? 0;
}

async function synchronizeOwnedActors() {
  for (const actor of game.actors ?? []) {
    if (!isResponsibleUpdater(actor)) continue;
    const feature = actor.items?.find((item) => isLessonsFeature(item));
    const effects = getLessonsEffects(actor);
    if (effects.length > 1) {
      const [, ...duplicates] = effects;
      await actor.deleteEmbeddedDocuments(
        "Item",
        duplicates.map((item) => item.id),
        { [MODULE_ID]: { skipUdtEffectRecalculation: true } }
      );
    }
    if (feature) await ensureLessonsEffect(actor, feature, { enabled: feature.system?.enabled !== false });
    else if (effects[0]) await synchronizeEffect(effects[0], { enabled: effects[0].system?.enabled !== false });
    scheduleRefresh(actor, "ready-sync");
  }
}

async function ensureLessonsEffect(actor, feature, { enabled = true } = {}) {
  if (!actor || !isResponsibleUpdater(actor)) return null;
  const existing = getLessonsEffects(actor)[0];
  if (existing) return synchronizeEffect(existing, { enabled, origin: feature?.uuid });

  const template = await fromUuid(EFFECT_UUID);
  if (!template || template.type !== "effect") {
    throw new Error(`Lessons In Rage & Pain controller not found at ${EFFECT_UUID}.`);
  }
  const source = template.toObject();
  delete source._id;
  source.folder = null;
  source.system.enabled = enabled;
  source.system.origin = feature?.uuid ?? FEATURE_UUID;
  foundry.utils.setProperty(source, "flags.core.sourceId", EFFECT_UUID);
  foundry.utils.setProperty(source, `flags.${MODULE_ID}.identifier`, EFFECT_IDENTIFIER);
  foundry.utils.setProperty(source, `flags.${MODULE_ID}.automationVersion`, AUTOMATION_VERSION);
  const [created] = await actor.createEmbeddedDocuments(
    "Item",
    [source],
    { [MODULE_ID]: { skipUdtEffectRecalculation: true } }
  );
  scheduleRefresh(actor, "effect-ensured");
  return created ?? null;
}

async function synchronizeEffect(effect, { enabled = true, origin = null } = {}) {
  if (!effect?.actor || !isResponsibleUpdater(effect.actor)) return effect ?? null;
  const currentVersion = Number(effect.getFlag?.(MODULE_ID, "automationVersion") ?? 0);
  const currentIdentifier = getIdentifier(effect);
  if (
    currentVersion === AUTOMATION_VERSION
    && currentIdentifier === EFFECT_IDENTIFIER
    && effect.system?.enabled === enabled
    && (!origin || effect.system?.origin === origin)
  ) return effect;

  const template = await fromUuid(EFFECT_UUID);
  if (!template) return effect;
  await effect.update({
    "name": template.name,
    "system.effect": template.system.effect,
    "system.snippet": template.system.snippet,
    "system.rules": foundry.utils.deepClone(template.system.rules),
    "system.enabled": enabled,
    "system.origin": origin ?? effect.system?.origin ?? FEATURE_UUID,
    [`flags.${MODULE_ID}.identifier`]: EFFECT_IDENTIFIER,
    [`flags.${MODULE_ID}.automationVersion`]: AUTOMATION_VERSION,
  }, { render: false, [MODULE_ID]: { skipUdtEffectRecalculation: true } });
  scheduleRefresh(effect.actor, "effect-synchronized");
  return effect;
}

function scheduleRefresh(actor, reason) {
  if (!actor?.id || !isResponsibleUpdater(actor)) return;
  const key = actor.uuid ?? actor.id;
  globalThis.clearTimeout(pendingRefreshes.get(key));
  pendingRefreshes.set(key, globalThis.setTimeout(async () => {
    pendingRefreshes.delete(key);
    actor.reset?.();
    try {
      await game[MODULE_API]?.taskmaster?.recalculate?.(actor, { reason });
    } catch (error) {
      warn(`refresh:${reason}`, error);
    }
  }, 25));
}

function getLessonsEffects(actor) {
  return actor?.items?.filter?.((item) => isLessonsEffect(item)) ?? [];
}

function isLessonsFeature(item) {
  if (item?.type !== "feat") return false;
  return getIdentifier(item) === FEATURE_IDENTIFIER
    || item.system?.slug === FEATURE_IDENTIFIER
    || item.system?.slug === "lessons-in-rage-pain"
    || getSourceId(item) === FEATURE_UUID;
}

function isLessonsEffect(item) {
  if (item?.type !== "effect") return false;
  return getIdentifier(item) === EFFECT_IDENTIFIER
    || item.system?.slug === EFFECT_IDENTIFIER
    || getSourceId(item) === EFFECT_UUID;
}

function getIdentifier(item) {
  return item?.getFlag?.(MODULE_ID, "identifier")
    ?? foundry.utils.getProperty(item, `flags.${MODULE_ID}.identifier`)
    ?? null;
}

function getSourceId(item) {
  return item?.sourceId ?? item?.flags?.core?.sourceId ?? null;
}

function isResponsibleUpdater(actor) {
  if (actor?.primaryUpdater) return actor.primaryUpdater === game.user;
  return Boolean(actor?.isOwner);
}

function exposeApi() {
  const api = {
    get: getLessonsState,
    ensure: ensureLessonsEffect,
    synchronize: synchronizeEffect,
    hasFeature: (actor) => actor?.items?.some?.((item) => isLessonsFeature(item)) ?? false,
    hasEffect: (actor) => getLessonsEffects(actor).some((item) => item.system?.enabled !== false),
  };
  game[MODULE_API] ??= {};
  game[MODULE_API].lessonsRagePain = api;
  const module = game.modules.get(MODULE_ID);
  if (module) {
    module.api ??= {};
    module.api.lessonsRagePain = api;
  }
}

function notify(level, message) {
  const method = ui.notifications?.[level] ?? ui.notifications?.info;
  return method?.call(ui.notifications, message);
}

function warn(scope, error) {
  console.error(`${MODULE_ID} | Lessons In Rage & Pain ${scope}`, error);
}
