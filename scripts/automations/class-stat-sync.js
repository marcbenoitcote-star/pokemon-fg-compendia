const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const CLASS_CONFIG = Object.freeze({
  swashbuckler: { flag: "swashbucklerClassStat", allowed: ["atk", "spd"], fallback: "atk" },
  thaumaturge: { flag: "thaumaturgeClassStat", allowed: ["spatk", "spdef"], fallback: "spatk" },
});

const queued = new Map();

Hooks.once("ready", () => {
  if (game.system.id !== "ptu") return;
  exposeApi();
});

Hooks.on("preCreateItem", (item) => {
  const actor = item.actor;
  const meta = item.flags?.[MODULE_ID];
  const config = CLASS_CONFIG[meta?.classSlug];
  if (!actor || !config || meta.countsAsClassFeature !== true) return;

  const classStat = readClassStat(actor, meta.classSlug, item);
  item.updateSource({ [`flags.ptu.rulesSelections.${config.flag}`]: classStat });

  if (/^swashbuckler-techniques-rank-/.test(item.system?.slug ?? "")) {
    const selections = Object.entries(item.flags?.ptu?.rulesSelections ?? {})
      .filter(([key]) => /^swashbucklerTechnique\d[AB]$/.test(key))
      .map(([, value]) => value)
      .filter(Boolean);
    if (selections.length === 2 && new Set(selections).size !== 2) {
      ui.notifications.error("Techniques du Bretteur : les deux choix doivent être différents.");
      return false;
    }
  }
});

Hooks.on("createItem", (item, _options, userId) => {
  if (userId !== game.user.id || !item.actor || !item.flags?.[MODULE_ID]?.classSlug) return;
  queueSync(item.actor, "create-item");
});

Hooks.on("updateItem", (item, changes, _options, userId) => {
  if (userId !== game.user.id || !item.actor || !item.flags?.[MODULE_ID]?.classSlug) return;
  if (!foundry.utils.hasProperty(changes, "flags.ptu.rulesSelections")
    && !foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)
    && !foundry.utils.hasProperty(changes, "system.enabled")) return;
  queueSync(item.actor, "update-item");
});

Hooks.on("deleteItem", (item, _options, userId) => {
  if (userId !== game.user.id || !item.actor || !item.flags?.[MODULE_ID]?.classSlug) return;
  queueSync(item.actor, "delete-item");
});

function normalizeStat(config, value) {
  return config.allowed.includes(value) ? value : config.fallback;
}

function readClassStat(actor, classSlug, pendingItem = null) {
  const config = CLASS_CONFIG[classSlug];
  if (!config) return null;
  const root = [pendingItem, ...(actor.items ?? [])].find((item) => (
    item?.flags?.[MODULE_ID]?.classSlug === classSlug
    && item?.flags?.[MODULE_ID]?.kind === "class"
  ));
  const rootValue = root?.flags?.ptu?.rulesSelections?.[config.flag];
  if (config.allowed.includes(rootValue)) return rootValue;
  const actorValue = actor.getFlag?.(MODULE_ID, `classStats.${classSlug}`);
  return normalizeStat(config, actorValue);
}

function queueSync(actor, reason) {
  if (!actor?.isOwner || !actor.id) return;
  const key = actor.uuid ?? actor.id;
  clearTimeout(queued.get(key));
  queued.set(key, globalThis.setTimeout(() => {
    queued.delete(key);
    syncActorClassStats(actor, { reason }).catch((error) => {
      console.error(`${MODULE_ID} | Class Stat synchronization failed for ${actor.name}.`, error);
    });
  }, 60));
}

async function syncActorClassStats(actor, { reason = "manual" } = {}) {
  if (!actor?.isOwner) throw new Error("The current user does not own this Actor.");
  const actorUpdate = {};
  const itemUpdates = [];

  for (const [classSlug, config] of Object.entries(CLASS_CONFIG)) {
    const classStat = readClassStat(actor, classSlug);
    actorUpdate[`flags.${MODULE_ID}.classStats.${classSlug}`] = classStat;
    for (const item of actor.items ?? []) {
      const meta = item.flags?.[MODULE_ID];
      if (meta?.classSlug !== classSlug || meta.countsAsClassFeature !== true) continue;
      const current = item.flags?.ptu?.rulesSelections?.[config.flag];
      if (current !== classStat) {
        itemUpdates.push({ _id: item.id, [`flags.ptu.rulesSelections.${config.flag}`]: classStat });
      }
    }
  }

  actorUpdate[`flags.${MODULE_ID}.classStatSync`] = { version: 1, reason, timestamp: Date.now() };
  if (itemUpdates.length) await actor.updateEmbeddedDocuments("Item", itemUpdates, { render: false, [MODULE_ID]: { reason } });
  await actor.update(actorUpdate, { render: false, [MODULE_ID]: { reason } });
  return { actor: actor.uuid, itemUpdates: itemUpdates.length, classStats: actorUpdate };
}

function exposeApi() {
  const api = { readClassStat, syncActorClassStats };
  game[MODULE_API] ??= {};
  game[MODULE_API].classStats = api;
  const module = game.modules.get(MODULE_ID);
  if (module) {
    module.api ??= {};
    module.api.classStats = api;
  }
}
