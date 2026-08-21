import { crossedHalfHp, drawPowerEffectiveness, startAnewDamageBase, twoTicks } from "./thaumaturge-core.mjs";

const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const pending = new Set();

Hooks.once("ready", () => {
  if (game.system.id !== "ptu") return;
  exposeApi();
});
Hooks.on("updateActor", (actor, changes, options, userId) => {
  if (userId !== game.user.id) return;
  processHpThreshold(actor, changes, options).catch((error) => warn("emergency-restoration", error));
});
Hooks.on("renderChatMessageHTML", (message, html) => activateEmergencyCard(message, html));

function warn(scope, error) {
  console.error(`${MODULE_ID} | Thaumaturge ${scope} failed.`, error);
}

function hasFeature(actor, slug) {
  return actor?.items?.some((item) => item.system?.slug === slug || item.flags?.[MODULE_ID]?.contentId === slug) ?? false;
}

function getFeature(actor, slug) {
  return actor?.items?.find((item) => item.system?.slug === slug || item.flags?.[MODULE_ID]?.contentId === slug) ?? null;
}

function isResponsibleUser(actor) {
  const activeGM = game.users?.activeGM;
  if (activeGM) return activeGM.id === game.user.id;
  const owners = game.users?.filter((user) => user.active && actor.testUserPermission(user, "OWNER")) ?? [];
  owners.sort((a, b) => a.id.localeCompare(b.id));
  return owners[0]?.id === game.user.id;
}

function eligibleRuneGrants(actor, { spentOnly = false } = {}) {
  return actor.items.filter((item) => {
    const provenance = item.flags?.[MODULE_ID]?.runes;
    if (!provenance?.sourceRuneUuid || !["move", "ability"].includes(item.type)) return false;
    const assignment = game[MODULE_API]?.runicTattoos?.findAssignment?.(actor, item.flags?.ptu?.grantedBy?.id);
    if (!assignment?.assignment?.active) return false;
    if (!spentOnly) return true;
    return Number(item.flags?.ptu?.used) > 0 || Number(item.flags?.ptu?.eot) > 0;
  });
}

async function restoreFrequency(actor, itemId) {
  if (!actor?.isOwner) throw new Error("Permission Owner requise.");
  const item = actor.items.get(itemId);
  if (!item || !eligibleRuneGrants(actor, { spentOnly: true }).some((entry) => entry.id === item.id)) throw new Error("Attack/Ability runique invalide ou sans Frequency dépensée.");
  const used = Math.max(0, Number(item.flags?.ptu?.used) || 0);
  const eot = Math.max(0, Number(item.flags?.ptu?.eot) || 0);
  await item.update({ "flags.ptu.used": Math.max(0, used - 1), "flags.ptu.eot": Math.max(0, eot - 1) }, { render: false });
  return item;
}

async function processHpThreshold(actor, changes, options) {
  if (options?.[MODULE_ID]?.ignoreHpAutomation || !isResponsibleUser(actor) || !hasFeature(actor, "thaumaturge-emergency-restoration")) return;
  const next = foundry.utils.getProperty(changes, "system.health.value");
  if (next === undefined) return;
  const before = Number(options?.ptu?.[actor.id]?.oldHpValue ?? actor.system.health.value);
  const max = Number(actor.system.health.max);
  if (!crossedHalfHp({ before, after: Number(next), max })) return;
  await triggerEmergencyRestoration(actor, { hpAfter: Number(next) });
}

async function triggerEmergencyRestoration(actor, { hpAfter = actor.system.health.value } = {}) {
  const sceneId = canvas.scene?.id ?? "no-scene";
  const feature = getFeature(actor, "thaumaturge-emergency-restoration");
  if (!feature || Number(feature.flags?.ptu?.used) >= 1) return { triggered: false, reason: "frequency" };
  const tick = Number(actor.system.health.tick) || Math.floor(Number(actor.system.health.total ?? actor.system.health.max) / 10);
  const healed = twoTicks(hpAfter, actor.system.health.max, tick);
  await actor.update({
    "system.health.value": healed,
    [`flags.${MODULE_ID}.thaumaturge.emergencyRestoration`]: { sceneId, hpAfter, healed, timestamp: Date.now() },
  }, { render: false, [MODULE_ID]: { ignoreHpAutomation: true } });
  await feature.update({ "flags.ptu.used": Number(feature.flags?.ptu?.used ?? 0) + 1 }, { render: false });
  const eligible = eligibleRuneGrants(actor, { spentOnly: true });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<section class="pokemon-fg-emergency-card"><h3>Restauration d’Urgence — ${escapeHtml(actor.name)}</h3><p>2 Ticks récupérés (${hpAfter} → ${healed} HP).</p>${eligible.length ? `<p>Choisissez une Frequency runique à restaurer :</p><div>${eligible.map((item) => `<button type="button" data-thaum-restore="${item.id}">${escapeHtml(item.name)}</button>`).join("")}</div>` : "<p>Aucune Frequency runique dépensée; le soin reste appliqué.</p>"}</section>`,
    flags: { [MODULE_ID]: { emergencyRestoration: { actorUuid: actor.uuid, eligibleItemIds: eligible.map((item) => item.id), resolved: eligible.length === 0 } } },
  });
  return { triggered: true, healed, eligible: eligible.map((item) => item.id) };
}

function unwrapHtml(html) {
  return html?.querySelector ? html : html?.[0] ?? null;
}

function activateEmergencyCard(message, html) {
  const data = message.flags?.[MODULE_ID]?.emergencyRestoration;
  if (!data || data.resolved) return;
  const root = unwrapHtml(html);
  for (const button of root?.querySelectorAll?.("[data-thaum-restore]") ?? []) {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      const key = `${message.id}:${button.dataset.thaumRestore}`;
      if (pending.has(key)) return;
      pending.add(key);
      try {
        const actor = await fromUuid(data.actorUuid);
        if (!actor || !data.eligibleItemIds.includes(button.dataset.thaumRestore)) throw new Error("Choix de Frequency invalide.");
        const item = await restoreFrequency(actor, button.dataset.thaumRestore);
        await message.update({
          content: `<section class="pokemon-fg-emergency-card"><h3>Restauration d’Urgence — ${escapeHtml(actor.name)}</h3><p>2 Ticks récupérés et une utilisation de <strong>${escapeHtml(item.name)}</strong> restaurée.</p></section>`,
          [`flags.${MODULE_ID}.emergencyRestoration.resolved`]: true,
          [`flags.${MODULE_ID}.emergencyRestoration.restoredItemId`]: item.id,
        });
      } catch (error) {
        ui.notifications.error(error.message);
      } finally { pending.delete(key); }
    });
  }
}

function runeProvenance(attack) {
  return attack?.flags?.[MODULE_ID]?.runes ?? null;
}

function physicalToSpecialContext(actor, attack) {
  const provenance = runeProvenance(attack);
  if (!hasFeature(actor, "thaumaturge-offensive-inscription") || !provenance?.thaumaturgeAttack || attack.system?.category !== "Physical") return null;
  return {
    attackUuid: attack.uuid,
    originalCategory: "Physical",
    category: "Special",
    attackStat: "spatk",
    defenseStat: "spdef",
    type: attack.system.type,
    damageBase: attack.system.damageBase,
    keywords: foundry.utils.deepClone(attack.system.keywords ?? []),
    provenance,
  };
}

function drawPowerContext(actor, attack, effectiveness = null) {
  if (!hasFeature(actor, "thaumaturge-draw-power") || !runeProvenance(attack)?.thaumaturgeAttack) return null;
  const damaging = Boolean(attack.isDamaging ?? (attack.system?.category !== "Status"));
  return damaging
    ? { attackUuid: attack.uuid, mode: "damaging", originalEffectiveness: effectiveness, effectiveness: drawPowerEffectiveness(effectiveness) }
    : { attackUuid: attack.uuid, mode: "status-repeat", frequencyBypassCount: 1, requiresNewLegalTargets: true };
}

async function startAnew(actor, attack) {
  if (!actor?.isOwner || !hasFeature(actor, "thaumaturge-start-anew")) throw new Error("Recommencer à Neuf est requis.");
  const provenance = runeProvenance(attack);
  const runeItemId = attack.flags?.ptu?.grantedBy?.id;
  if (!provenance?.sourceRuneUuid || !runeItemId) throw new Error("Provenance Rune → Attack manquante.");
  const feature = getFeature(actor, "thaumaturge-start-anew");
  if (Number(feature.flags?.ptu?.used) >= 2) throw new Error("La Frequency Scene x2 est épuisée.");
  const disabled = await game[MODULE_API].runicTattoos.disableRuneUntilSceneEnd(actor, runeItemId, { sourceAttackUuid: attack.uuid });
  await feature.update({ "flags.ptu.used": Number(feature.flags?.ptu?.used ?? 0) + 1 }, { render: false });
  const keywords = (attack.system?.keywords ?? []).map((entry) => typeof entry === "string" ? entry : entry?.value ?? entry?.label ?? "");
  const context = {
    attackUuid: attack.uuid,
    sourceRuneUuid: provenance.sourceRuneUuid,
    tattooSlot: disabled.tattooSlot,
    damageBase: startAnewDamageBase(attack.system?.damageBase),
    addKeyword: keywords.some((entry) => String(entry).toLowerCase() === "smite") ? null : "Smite",
    cannotMiss: keywords.some((entry) => String(entry).toLowerCase() === "smite"),
    criticalRangeBonus: 3,
    effectRangeBonus: 3,
    sceneId: canvas.scene?.id ?? null,
    timestamp: Date.now(),
  };
  await actor.update({ [`flags.${MODULE_ID}.thaumaturge.pendingStartAnew`]: context }, { render: false });
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<section class="pokemon-fg-class-card"><h3>Recommencer à Neuf</h3><p>Rune ${escapeHtml(provenance.sourceRuneUuid)} désactivée jusqu’à la fin de la Scène.</p><p>Contexte : DB ${context.damageBase}; ${context.cannotMiss ? "ne peut pas rater (Smite déjà présent)" : "ajouter Smite"}; +3 Critical Range; +3 Effect Range.</p></section>` });
  return context;
}

function craftingCapability(actor) {
  return {
    available: false,
    reason: "Aucun moteur de crafting transactionnel compatible n’est exposé par PTR 4.4.3.37 ou Pokémon FG. La réduction de moitié ne modifie jamais directement l’argent.",
    actorUuid: actor?.uuid ?? null,
    requirements: ["Thaumaturge", "Rune fabriquée", "Tattoo personnel valide", "transaction atomique"],
  };
}

function escapeHtml(value) {
  const span = document.createElement("span");
  span.textContent = String(value ?? "");
  return span.innerHTML;
}

function exposeApi() {
  const api = {
    eligibleRuneGrants,
    restoreFrequency,
    triggerEmergencyRestoration,
    physicalToSpecialContext,
    drawPowerContext,
    startAnew,
    craftingCapability,
  };
  game[MODULE_API] ??= {};
  game[MODULE_API].thaumaturge = api;
  const module = game.modules.get(MODULE_ID);
  if (module) { module.api ??= {}; module.api.thaumaturge = api; }
}

