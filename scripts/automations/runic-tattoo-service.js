import { allocateRestrictedRE, restrictedPools } from "./thaumaturge-core.mjs";

const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const RULE_KEY = "RunicTattooController";
const CONTROLLER_UUID = `Compendium.${MODULE_ID}.effects.Item.3a74741a5a721356`;
const TATTOO_SLOTS = Object.freeze(["main-hand", "off-hand", "body", "head", "foot"]);

Hooks.once("setup", () => {
  if (game.system.id === "ptu") registerRuleElement();
});
Hooks.once("ready", () => {
  if (game.system.id !== "ptu") return;
  registerRuleElement();
  exposeApi();
});
Hooks.on("createItem", (item, _options, userId) => {
  if (userId !== game.user.id || !item.actor) return;
  annotateRuneGrant(item).catch((error) => warn("provenance", error));
});
Hooks.on("updateActor", (actor, changes, _options, userId) => {
  if (userId !== game.user.id || !foundry.utils.hasProperty(changes, `flags.ptr1e-runic-tab`)) return;
  refreshTattooState(actor, "runic-tab-update").catch((error) => warn("equipment-refresh", error));
});
Hooks.on("preDeleteCombat", () => restoreAllOwnedTattoos("combat-delete").catch((error) => warn("restore", error)));
Hooks.on("canvasReady", () => restoreTattoosAfterSceneChange().catch((error) => warn("scene-change", error)));

function warn(scope, error) {
  console.error(`${MODULE_ID} | Runic Tattoo ${scope} failed.`, error);
}

function registerRuleElement() {
  const elements = CONFIG.PTU?.rule?.elements;
  if (!elements?.custom || elements.custom[RULE_KEY]) return;
  const Base = Object.getPrototypeOf(elements.builtin?.RollOption);
  if (!Base?.defineSchema) return;
  class RunicTattooControllerRuleElement extends Base {
    static defineSchema() { return { ...super.defineSchema() }; }
    beforePrepareData() { publishTattooOptions(this.actor); }
  }
  elements.custom[RULE_KEY] = RunicTattooControllerRuleElement;
}

function publishTattooOptions(actor) {
  if (!actor) return;
  const domain = (actor.rollOptions.all ??= {});
  for (const tattoo of getTattoos(actor, { live: true })) {
    if (!tattoo.active) continue;
    for (const assignment of tattoo.assignments ?? []) {
      if (!assignment.active) continue;
      domain[`runic:equipped:${assignment.runeItemId}`] = true;
      domain[`thaumaturge:rune:${assignment.runeItemId}`] = true;
      domain[`thaumaturge:tattoo:${tattoo.slot}`] = true;
    }
  }
}

function hasFeature(actor, slug) {
  return actor?.items?.some((item) => item.system?.slug === slug || item.flags?.[MODULE_ID]?.contentId === slug) ?? false;
}

function countFeatures(actor) {
  return actor?.items?.filter((item) => item.flags?.[MODULE_ID]?.classSlug === "thaumaturge" && item.flags?.[MODULE_ID]?.countsAsClassFeature === true).length ?? 0;
}

function getRawTattoos(actor) {
  const raw = foundry.utils.deepClone(actor?.flags?.[MODULE_ID]?.runicTattoos ?? {});
  return TATTOO_SLOTS.map((slot) => ({
    id: raw[slot]?.id ?? `tattoo-${slot}`,
    slot,
    controllerItemId: raw[slot]?.controllerItemId ?? null,
    assignments: Array.isArray(raw[slot]?.assignments) ? raw[slot].assignments : [],
    disabledUntilSceneEnd: Boolean(raw[slot]?.disabledUntilSceneEnd),
    disabledRuneIds: Array.isArray(raw[slot]?.disabledRuneIds) ? raw[slot].disabledRuneIds : [],
    configured: Boolean(raw[slot]?.configured),
  }));
}

function getRunicConfig(actor) {
  return game.ptrRunic?.getConfig?.(actor) ?? { weapons: [], torso: {}, head: {}, feet: {} };
}

function equipmentForTattoo(actor, slot) {
  const config = getRunicConfig(actor);
  if (slot === "main-hand") return config.weapons?.[0]?.itemId ?? null;
  if (slot === "off-hand") return config.weapons?.[1]?.itemId ?? null;
  if (slot === "body") return config.torso?.itemId ?? null;
  if (slot === "head") return config.head?.itemId ?? null;
  if (slot === "foot") return config.feet?.itemId ?? null;
  return null;
}

function getTattoos(actor, { live = false } = {}) {
  return getRawTattoos(actor).filter((tattoo) => tattoo.configured).map((tattoo) => {
    const equipmentItemId = live ? equipmentForTattoo(actor, tattoo.slot) : null;
    const assignments = tattoo.assignments.map((assignment) => {
      const rune = actor.items.get(assignment.runeItemId);
      const sourceRuneUuid = game[MODULE_API]?.thaumaturgeRuneMemory?.canonicalSourceUuid?.(rune) || assignment.sourceRuneUuid;
      const access = game[MODULE_API]?.thaumaturgeRuneMemory?.canUseRune?.(actor, rune)
        ?? { allowed: assignment.runeTier === "standard", reason: "memory-api-unavailable" };
      return {
        ...assignment,
        sourceRuneUuid,
        access,
        active: access.allowed && !tattoo.disabledUntilSceneEnd && !tattoo.disabledRuneIds.includes(assignment.runeItemId) && !equipmentItemId,
      };
    });
    return {
      ...tattoo,
      equipmentItemId,
      blockedByEquipment: Boolean(equipmentItemId),
      active: !tattoo.disabledUntilSceneEnd && !equipmentItemId,
      assignments,
    };
  });
}

function normalizeKeywords(item) {
  return (item?.system?.keywords ?? []).map((entry) => typeof entry === "string" ? entry : entry?.value ?? entry?.label ?? "");
}

function normalizeEffectCategory(metadata, provided) {
  if (["damaging-attack", "defensive-effect", "other"].includes(provided)) return provided;
  const keyword = String(metadata.keyword ?? "").toLowerCase();
  if (keyword.startsWith("offensive")) return "damaging-attack";
  if (keyword.startsWith("defensive")) return "defensive-effect";
  return "other";
}

async function normalizeAssignment(actor, input) {
  const requested = typeof input === "string" ? input : input?.runeItemId ?? input?.sourceRuneUuid;
  const rune = String(requested ?? "").startsWith("Compendium.")
    ? await game[MODULE_API]?.thaumaturgeRuneMemory?.ensureRuneItem?.(actor, requested)
    : actor.items.get(requested);
  const runeItemId = rune?.id;
  if (!rune || !game.ptrRunic?.isRuneItem?.(rune)) throw new Error(`Rune invalide : ${runeItemId}`);
  const access = game[MODULE_API]?.thaumaturgeRuneMemory?.canUseRune?.(actor, rune);
  if (!access?.allowed) throw new Error(access?.reason === "treasure-rune-not-memorized" ? "Cette Treasure Rune n’a pas été mémorisée." : "Cette Rune n’est pas accessible au Thaumaturge.");
  const metadata = game.ptrRunic.getRuneMetadata(rune);
  const keywords = normalizeKeywords(rune);
  const effectCategory = normalizeEffectCategory(metadata, input?.effectCategory);
  return {
    id: input?.id ?? foundry.utils.randomID(),
    runeItemId,
    sourceRuneUuid: game[MODULE_API].thaumaturgeRuneMemory.canonicalSourceUuid(rune),
    reCost: Number(metadata.slotRune) || 1,
    runeTier: keywords.includes("Standard Rune") ? "standard" : (keywords.includes("Treasure Rune") ? "treasure" : "unknown"),
    isBasicRune: String(metadata.runeCategory).toLowerCase() === "basic",
    runeCategory: metadata.runeCategory,
    primaryKeyword: metadata.keyword,
    effectCategory,
    classificationSource: input?.effectCategory ? "explicit" : "primary-keyword",
    thaumaturgeAttack: effectCategory === "damaging-attack",
  };
}

async function controllerSource() {
  const source = await fromUuid(CONTROLLER_UUID);
  if (!source) throw new Error(`Missing Tattoo controller ${CONTROLLER_UUID}`);
  const data = source.toObject();
  delete data._id;
  return data;
}

async function ensureController(actor, slot, existingId = null) {
  const existing = actor.items.get(existingId) ?? actor.items.find((item) => item.flags?.[MODULE_ID]?.tattoo?.slot === slot);
  if (existing) return existing;
  const data = await controllerSource();
  data.name = `${data.name} — ${slot}`;
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.tattoo`, { slot, version: 1 });
  const [created] = await actor.createEmbeddedDocuments("Item", [data], { [MODULE_ID]: { source: "configure-tattoo" } });
  return created;
}

async function configureTattoo(actor, slot, assignments = []) {
  if (!actor?.isOwner || !hasFeature(actor, "thaumaturge")) throw new Error("Thaumaturge et la permission Owner sont requis.");
  if (!TATTOO_SLOTS.includes(slot)) throw new Error(`Slot de Tattoo invalide : ${slot}`);
  const normalized = await Promise.all(assignments.map((input) => normalizeAssignment(actor, input)));
  const pools = restrictedPools({
    slot,
    featureCount: countFeatures(actor),
    offensiveInscription: hasFeature(actor, "thaumaturge-offensive-inscription"),
    defensiveInscription: hasFeature(actor, "thaumaturge-defensive-inscription"),
  });
  const allocation = allocateRestrictedRE({ assignments: normalized, pools });
  if (!allocation.valid) {
    const invalid = allocation.allocations.filter((entry) => !entry.valid).map((entry) => `${entry.id ?? "Rune"}: ${entry.unallocated} RE`).join(", ");
    throw new Error(`Capacité RE insuffisante ou pool restreint invalide (${invalid}).`);
  }
  const current = getRawTattoos(actor).find((entry) => entry.slot === slot);
  const controller = await ensureController(actor, slot, current?.controllerItemId);
  const tattoo = {
    id: current?.id ?? `tattoo-${slot}`,
    slot,
    configured: true,
    controllerItemId: controller.id,
    assignments: normalized.map((entry, index) => ({ ...entry, allocation: allocation.allocations[index] })),
    disabledUntilSceneEnd: false,
    disabledRuneIds: [],
    pools,
    updatedAt: Date.now(),
  };
  await actor.update({
    [`flags.${MODULE_ID}.runicTattoos.${slot}`]: tattoo,
    [`flags.${MODULE_ID}.runicTattoosSceneId`]: canvas.scene?.id ?? null,
    [`flags.${MODULE_ID}.runicTattooRevision`]: Date.now(),
  }, { render: false });
  await controller.update({ [`flags.${MODULE_ID}.tattoo`]: tattoo }, { render: false });
  return { ...tattoo, blockedByEquipment: Boolean(equipmentForTattoo(actor, slot)) };
}

async function removeTattoo(actor, slot) {
  if (!actor?.isOwner || !TATTOO_SLOTS.includes(slot)) return false;
  const tattoo = getRawTattoos(actor).find((entry) => entry.slot === slot);
  const controller = actor.items.get(tattoo?.controllerItemId);
  if (controller) await controller.delete({ [MODULE_ID]: { reason: "remove-tattoo" } });
  await actor.update({ [`flags.${MODULE_ID}.runicTattoos.-=${slot}`]: null, [`flags.${MODULE_ID}.runicTattooRevision`]: Date.now() }, { render: false });
  return true;
}

function findAssignment(actor, runeItemId) {
  for (const tattoo of getTattoos(actor, { live: true })) {
    const assignment = tattoo.assignments.find((entry) => entry.runeItemId === runeItemId);
    if (assignment) return { tattoo, assignment };
  }
  return null;
}

async function annotateRuneGrant(item) {
  const actor = item.actor;
  const runeItemId = item.flags?.ptu?.grantedBy?.id;
  if (!runeItemId || item.flags?.[MODULE_ID]?.runes?.sourceRuneUuid) return null;
  const found = findAssignment(actor, runeItemId);
  if (!found) return null;
  const controller = actor.items.get(found.tattoo.controllerItemId);
  const provenance = {
    sourceRuneUuid: found.assignment.sourceRuneUuid,
    sourceTattooUuid: controller?.uuid ?? null,
    sourceTattooId: found.tattoo.id,
    tattooSlot: found.tattoo.slot,
    reCost: found.assignment.reCost,
    runeTier: found.assignment.runeTier,
    effectCategory: found.assignment.effectCategory,
    thaumaturgeAttack: item.type === "move" && found.assignment.thaumaturgeAttack,
    version: 1,
  };
  await item.update({ [`flags.${MODULE_ID}.runes`]: provenance }, { render: false, [MODULE_ID]: { reason: "rune-provenance" } });
  return provenance;
}

async function disableRuneUntilSceneEnd(actor, runeItemId, { sourceAttackUuid = null } = {}) {
  if (!actor?.isOwner) throw new Error("Permission Owner requise.");
  const found = findAssignment(actor, runeItemId);
  if (!found || !found.assignment.active) throw new Error("La Rune source n’est pas active sur un Tattoo.");
  const disabled = [...new Set([...(found.tattoo.disabledRuneIds ?? []), runeItemId])];
  await actor.update({
    [`flags.${MODULE_ID}.runicTattoos.${found.tattoo.slot}.disabledRuneIds`]: disabled,
    [`flags.${MODULE_ID}.runicTattoos.${found.tattoo.slot}.lastStartAnew`]: { runeItemId, sourceAttackUuid, sceneId: canvas.scene?.id ?? null, timestamp: Date.now() },
    [`flags.${MODULE_ID}.runicTattooRevision`]: Date.now(),
  }, { render: false });
  return { tattooSlot: found.tattoo.slot, runeItemId, sourceRuneUuid: found.assignment.sourceRuneUuid };
}

async function restoreTattoos(actor, reason = "scene-end") {
  if (!actor?.isOwner) return false;
  const updates = {};
  for (const tattoo of getRawTattoos(actor).filter((entry) => entry.configured)) {
    updates[`flags.${MODULE_ID}.runicTattoos.${tattoo.slot}.disabledUntilSceneEnd`] = false;
    updates[`flags.${MODULE_ID}.runicTattoos.${tattoo.slot}.disabledRuneIds`] = [];
  }
  updates[`flags.${MODULE_ID}.runicTattoosSceneId`] = canvas.scene?.id ?? null;
  updates[`flags.${MODULE_ID}.runicTattooRevision`] = Date.now();
  updates[`flags.${MODULE_ID}.runicTattooLastRestore`] = { reason, timestamp: Date.now() };
  await actor.update(updates, { render: false });
  return true;
}

async function restoreAllOwnedTattoos(reason) {
  for (const actor of game.actors ?? []) {
    if (actor.isOwner && getRawTattoos(actor).some((entry) => entry.configured && entry.disabledRuneIds.length)) {
      await restoreTattoos(actor, reason);
    }
  }
}

async function restoreTattoosAfterSceneChange() {
  for (const actor of game.actors ?? []) {
    if (!actor.isOwner) continue;
    const previous = actor.flags?.[MODULE_ID]?.runicTattoosSceneId;
    const current = canvas.scene?.id ?? null;
    if (previous && previous !== current) await restoreTattoos(actor, "scene-change");
  }
}

async function refreshTattooState(actor, reason = "manual") {
  if (!actor?.isOwner || !hasFeature(actor, "thaumaturge")) return null;
  await actor.update({ [`flags.${MODULE_ID}.runicTattooRevision`]: Date.now(), [`flags.${MODULE_ID}.runicTattooRefreshReason`]: reason }, { render: false });
  return getTattoos(actor, { live: true });
}

function exposeApi() {
  const api = { TATTOO_SLOTS, getTattoos, configureTattoo, removeTattoo, findAssignment, annotateRuneGrant, disableRuneUntilSceneEnd, restoreTattoos, refreshTattooState };
  game[MODULE_API] ??= {};
  game[MODULE_API].runicTattoos = api;
  const module = game.modules.get(MODULE_ID);
  if (module) { module.api ??= {}; module.api.runicTattoos = api; }
}
