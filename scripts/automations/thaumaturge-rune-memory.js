import {
  normalizeMemorizedTreasureRunes,
  runeAccessDecision,
  treasureMemoryCapacity,
} from "./thaumaturge-core.mjs";

const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const MEMORY_FLAG = "thaumaturgeRuneMemory";
const RUNES_PACK = `${MODULE_ID}.runes`;

Hooks.once("ready", () => {
  if (game.system.id !== "ptu") return;
  exposeApi();
});

Hooks.on("createItem", (item, _options, userId) => {
  if (userId !== game.user.id || !item.actor || !isNonClassThaumaturgeFeature(item)) return;
  const state = getMemoryState(item.actor);
  if (state.availableSlots > 0) {
    ui.notifications.info(`Thaumaturge : ${state.availableSlots} choix de Treasure Rune disponible${state.availableSlots > 1 ? "s" : ""}.`);
  }
});

function normalizeKeywords(item) {
  return (item?.system?.keywords ?? []).map((entry) => typeof entry === "string" ? entry : entry?.value ?? entry?.label ?? "");
}

function runeTier(item) {
  const keywords = normalizeKeywords(item);
  if (keywords.includes("Standard Rune")) return "standard";
  if (keywords.includes("Treasure Rune")) return "treasure";
  return "unknown";
}

function hasThaumaturge(actor) {
  return actor?.items?.some((item) => item.flags?.[MODULE_ID]?.classSlug === "thaumaturge"
    && (item.flags?.[MODULE_ID]?.kind === "class" || item.system?.slug === "thaumaturge")) ?? false;
}

function isNonClassThaumaturgeFeature(item) {
  const metadata = item?.flags?.[MODULE_ID];
  return metadata?.classSlug === "thaumaturge"
    && metadata?.kind !== "class"
    && metadata?.countsAsClassFeature === true;
}

function countNonClassFeatures(actor) {
  return actor?.items?.filter(isNonClassThaumaturgeFeature).length ?? 0;
}

function canonicalSourceUuid(item) {
  return String(
    item?.flags?.[MODULE_ID]?.runeMemoryProjection?.sourceUuid
    ?? item?.flags?.core?.sourceId
    ?? item?.uuid
    ?? "",
  ).trim();
}

function getMemoryState(actor) {
  const raw = actor?.flags?.[MODULE_ID]?.[MEMORY_FLAG] ?? {};
  const memorizedTreasureRunes = normalizeMemorizedTreasureRunes(raw.memorizedTreasureRunes);
  const nonClassFeatureCount = countNonClassFeatures(actor);
  const capacity = treasureMemoryCapacity(nonClassFeatureCount);
  return {
    version: 1,
    hasThaumaturge: hasThaumaturge(actor),
    standardRunesAvailable: hasThaumaturge(actor),
    nonClassFeatureCount,
    capacity,
    memorizedTreasureRunes,
    availableSlots: Math.max(0, capacity - memorizedTreasureRunes.length),
    overCapacity: Math.max(0, memorizedTreasureRunes.length - capacity),
  };
}

function canUseRune(actor, rune) {
  const state = getMemoryState(actor);
  return runeAccessDecision({
    hasThaumaturge: state.hasThaumaturge,
    runeTier: runeTier(rune),
    sourceRuneUuid: canonicalSourceUuid(rune),
    memorizedTreasureRunes: state.memorizedTreasureRunes,
  });
}

async function resolveTreasureRune(sourceUuid) {
  const source = String(sourceUuid ?? "").trim();
  if (!source.startsWith(`Compendium.${RUNES_PACK}.Item.`)) throw new Error("Choisissez une Treasure Rune du compendium Pokemon FG Runes.");
  const rune = await fromUuid(source);
  if (!rune || !game.ptrRunic?.isRuneItem?.(rune) || runeTier(rune) !== "treasure") throw new Error("La source choisie n’est pas une Treasure Rune valide.");
  return rune;
}

async function memorizeTreasureRune(actor, sourceUuid) {
  if (!actor?.isOwner) throw new Error("Permission Owner requise.");
  const state = getMemoryState(actor);
  if (!state.hasThaumaturge) throw new Error("La Feature de classe Thaumaturge est requise.");
  if (state.availableSlots < 1) throw new Error("Aucun choix de Treasure Rune n’est actuellement disponible.");
  const rune = await resolveTreasureRune(sourceUuid);
  const source = canonicalSourceUuid(rune);
  if (state.memorizedTreasureRunes.includes(source)) throw new Error("Cette Treasure Rune est déjà mémorisée.");
  const memorizedTreasureRunes = [...state.memorizedTreasureRunes, source];
  await actor.update({
    [`flags.${MODULE_ID}.${MEMORY_FLAG}`]: {
      version: 1,
      memorizedTreasureRunes,
      updatedAt: Date.now(),
    },
  }, { render: false, [MODULE_ID]: { reason: "memorize-treasure-rune" } });
  ui.notifications.info(`${rune.name} est désormais mémorisée par ${actor.name}. Ce choix est permanent.`);
  return { actor: actor.uuid, rune: source, state: getMemoryState(actor) };
}

async function listTreasureRunes() {
  const pack = game.packs.get(RUNES_PACK);
  if (!pack) throw new Error(`Compendium introuvable : ${RUNES_PACK}`);
  const index = await pack.getIndex({ fields: ["system.keywords"] });
  return index
    .filter((entry) => normalizeKeywords(entry).includes("Treasure Rune"))
    .map((entry) => ({ id: entry._id, name: entry.name, uuid: `Compendium.${RUNES_PACK}.Item.${entry._id}` }))
    .sort((left, right) => left.name.localeCompare(right.name, game.i18n.lang));
}

async function ensureRuneItem(actor, sourceUuid) {
  if (!actor?.isOwner) throw new Error("Permission Owner requise.");
  const requested = String(sourceUuid ?? "").trim();
  if (!requested.startsWith(`Compendium.${RUNES_PACK}.Item.`)) throw new Error("Choisissez une Rune du compendium Pokemon FG Runes.");
  const source = await fromUuid(requested);
  if (!source || !game.ptrRunic?.isRuneItem?.(source)) throw new Error("Rune source invalide.");
  const access = canUseRune(actor, source);
  if (!access.allowed) throw new Error(access.reason === "treasure-rune-not-memorized"
    ? "Cette Treasure Rune n’a pas été mémorisée."
    : "Cette Rune n’est pas accessible au Thaumaturge.");
  const canonical = canonicalSourceUuid(source);
  const existing = actor.items.find((item) => canonicalSourceUuid(item) === canonical && game.ptrRunic?.isRuneItem?.(item));
  if (existing) return existing;
  const data = source.toObject();
  delete data._id;
  data.name = `${source.name} — Mémoire`;
  foundry.utils.setProperty(data, "flags.core.sourceId", canonical);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.runeMemoryProjection`, { sourceUuid: canonical, version: 1 });
  const [created] = await actor.createEmbeddedDocuments("Item", [data], { [MODULE_ID]: { reason: "use-memorized-rune" } });
  return created;
}

async function openMemoryDialog(actor) {
  if (!actor?.isOwner) throw new Error("Sélectionnez un Actor dont vous êtes Owner.");
  const state = getMemoryState(actor);
  if (!state.hasThaumaturge) throw new Error("La Feature de classe Thaumaturge est requise.");
  if (state.availableSlots < 1) {
    ui.notifications.info(`Mémoire Thaumaturge complète : ${state.memorizedTreasureRunes.length}/${state.capacity}.`);
    return null;
  }
  const runes = (await listTreasureRunes()).filter((entry) => !state.memorizedTreasureRunes.includes(entry.uuid));
  const options = runes.map((entry) => `<option value="${escapeHtml(entry.uuid)}">${escapeHtml(entry.name)}</option>`).join("");
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (!DialogV2?.prompt) throw new Error("DialogV2 est indisponible dans cette version de Foundry.");
  const sourceUuid = await DialogV2.prompt({
    window: { title: "Mémoriser une Treasure Rune" },
    content: `<p>${escapeHtml(actor.name)} possède ${state.availableSlots} choix disponible${state.availableSlots > 1 ? "s" : ""}. Le choix est permanent.</p><div class="form-group"><label>Treasure Rune</label><select name="sourceUuid">${options}</select></div>`,
    ok: {
      label: "Mémoriser",
      callback: (_event, button) => new FormData(button.closest("form")).get("sourceUuid"),
    },
    cancel: { label: "Annuler" },
  });
  if (!sourceUuid) return null;
  return memorizeTreasureRune(actor, sourceUuid);
}

function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = String(value ?? "");
  return div.innerHTML;
}

function exposeApi() {
  const api = {
    canonicalSourceUuid,
    canUseRune,
    countNonClassFeatures,
    ensureRuneItem,
    getMemoryState,
    listTreasureRunes,
    memorizeTreasureRune,
    openMemoryDialog,
    runeTier,
  };
  game[MODULE_API] ??= {};
  game[MODULE_API].thaumaturgeRuneMemory = api;
  const module = game.modules.get(MODULE_ID);
  if (module) {
    module.api ??= {};
    module.api.thaumaturgeRuneMemory = api;
  }
}
