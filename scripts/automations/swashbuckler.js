import {
  combatTurnKey,
  finisherEffects,
  finisherSwagger,
  flashyDodgeQualifies,
  isSingleTargetRange,
  panacheSubstitutionValue,
  parryOutcome,
  qualifiesForPanache,
} from "./swashbuckler-core.mjs";
import { SWASHBUCKLER_SWAGGER_RESET } from "../config/class-homebrew-decisions.mjs";

const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const PANACHE_UUID = `Compendium.${MODULE_ID}.effects.Item.279f15fb1cf728f1`;
const SWAGGER_UUID = `Compendium.${MODULE_ID}.effects.Item.e178a3c3673a6585`;
const WAY_ABILITIES = Object.freeze([
  ["Defiant", "Compendium.ptu.abilities.Item.IKiA2uqsUeMpDYji"],
  ["Gore", "Compendium.ptu.abilities.Item.jXSrmKtEcJx4Mx0E"],
  ["Moxie", "Compendium.ptu.abilities.Item.LKlXsNHcGUO0NVKe"],
  ["Tangled Feet", "Compendium.ptu.abilities.Item.MqvamCP6pJ3gnEw9"],
]);
const RALLY_UUID = "Compendium.ptu.abilities.Item.tLxxCaULW1E6NdPJ";
const PATCH = Symbol.for(`${MODULE_ID}.swashbuckler.patch`);
const pending = new Set();

Hooks.once("ready", () => {
  if (game.system.id !== "ptu") return;
  exposeApi();
  installPatches().catch((error) => warn("patches", error));
});

Hooks.on("renderChatMessageHTML", (message, html) => addReactionButtons(message, html));
Hooks.on("createChatMessage", (message, _options, userId) => {
  if (userId !== game.user.id) return;
  processAttackMessage(message).catch((error) => warn("attack-message", error));
});
Hooks.on("createItem", (item, _options, userId) => {
  if (userId !== game.user.id || item.type !== "condition" || !item.actor) return;
  processStatusAffliction(item).catch((error) => warn("status-affliction", error));
});
Hooks.on("updateActor", (actor, changes, options, userId) => {
  if (userId !== game.user.id) return;
  processHpChange(actor, changes, options).catch((error) => warn("hp-change", error));
});
Hooks.on("combatStart", () => resetSwaggerForOwnedActors("scene").catch((error) => warn("scene-reset", error)));
Hooks.on("preDeleteCombat", () => resetSwaggerForOwnedActors("scene").catch((error) => warn("scene-reset", error)));
Hooks.on("canvasReady", () => resetSwaggerAfterSceneChange().catch((error) => warn("scene-change", error)));

function warn(scope, error) {
  console.error(`${MODULE_ID} | Swashbuckler ${scope} failed.`, error);
}

function getBySlug(actor, slug) {
  return actor?.items?.find((item) => item.system?.slug === slug || item.flags?.[MODULE_ID]?.contentId === slug) ?? null;
}

function hasFeature(actor, slug) {
  return Boolean(getBySlug(actor, slug));
}

function hasClass(actor) {
  return hasFeature(actor, "swashbuckler");
}

function getPanache(actor) {
  return getBySlug(actor, "swashbuckler-panache-coat");
}

function getSwaggerEffect(actor) {
  return getBySlug(actor, "swashbuckler-defiant-swagger");
}

function getState(actor) {
  return foundry.utils.deepClone(actor.flags?.[MODULE_ID]?.swashbuckler ?? {});
}

function canModify(actor) {
  return Boolean(actor?.isOwner && game.user?.active);
}

function isResponsibleUser(actor) {
  if (!actor || !game.user?.active) return false;
  const activeGM = game.users?.activeGM;
  if (activeGM) return game.user.id === activeGM.id;
  const owners = game.users?.filter((user) => user.active && actor.testUserPermission(user, "OWNER")) ?? [];
  owners.sort((a, b) => a.id.localeCompare(b.id));
  return owners[0]?.id === game.user.id;
}

async function sourceData(uuid) {
  const source = await fromUuid(uuid);
  if (!source) throw new Error(`Missing source ${uuid}`);
  const data = source.toObject();
  delete data._id;
  return data;
}

async function gainPanache(actor, { source = "manual", naturalD20 = null, singleTarget = null } = {}) {
  if (!canModify(actor) || !hasClass(actor)) return { gained: false, reason: "ineligible" };
  const turn = combatTurnKey(game.combat);
  const state = getState(actor);
  const hasPanache = Boolean(getPanache(actor));
  const eligible = naturalD20 === null
    ? !hasPanache && !(turn && state.lastPanacheSpentTurn === turn)
    : qualifiesForPanache({ naturalD20, singleTarget, hasPanache, lastSpentTurn: state.lastPanacheSpentTurn, currentTurn: turn });
  if (!eligible) return { gained: false, reason: hasPanache ? "already-present" : "same-turn-lock" };
  const [created] = await actor.createEmbeddedDocuments("Item", [await sourceData(PANACHE_UUID)], { [MODULE_ID]: { source } });
  await actor.update({ [`flags.${MODULE_ID}.swashbuckler.lastPanacheGain`]: { source, naturalD20, turn, timestamp: Date.now() } }, { render: false });
  await actor.update({ [`flags.${MODULE_ID}.swashbuckler.sceneId`]: canvas.scene?.id ?? null }, { render: false });
  return { gained: Boolean(created), item: created ?? null };
}

async function ensureSwaggerEffect(actor, value) {
  let effect = getSwaggerEffect(actor);
  if (!effect) {
    const data = await sourceData(SWAGGER_UUID);
    data.system.value ??= { isValued: true, value: 0, autoIncrement: false };
    data.system.value.value = value;
    [effect] = await actor.createEmbeddedDocuments("Item", [data], { [MODULE_ID]: { source: "swagger" } });
  } else if (Number(effect.system?.value?.value) !== value) {
    await effect.update({ "system.value.value": value }, { render: false });
  }
  return effect;
}

async function spendPanache(actor, { source = "manual" } = {}) {
  if (!canModify(actor)) throw new Error("The current user cannot modify this Actor.");
  const coat = getPanache(actor);
  if (!coat) return { spent: false, reason: "no-panache" };
  const turn = combatTurnKey(game.combat);
  const previous = Number(getState(actor).swagger) || 0;
  const swagger = previous + 1;
  await coat.delete({ [MODULE_ID]: { source } });
  await actor.update({
    [`flags.${MODULE_ID}.swashbuckler.swagger`]: swagger,
    [`flags.${MODULE_ID}.swashbuckler.lastPanacheSpentTurn`]: turn,
    [`flags.${MODULE_ID}.swashbuckler.lastSpendSource`]: source,
    [`flags.${MODULE_ID}.swashbuckler.swaggerResetPolicy`]: SWASHBUCKLER_SWAGGER_RESET,
    [`flags.${MODULE_ID}.swashbuckler.sceneId`]: canvas.scene?.id ?? null,
  }, { render: false });
  await ensureSwaggerEffect(actor, swagger);
  await postCard(actor, `<p><strong>${escapeHtml(actor.name)}</strong> dépense son Manteau de Panache et atteint <strong>${swagger} Prestance de Défi</strong>.</p>`);
  return { spent: true, swagger, turn };
}

async function resetSwagger(actor, { reason = "scene" } = {}) {
  if (!canModify(actor) || !hasClass(actor)) return false;
  const effect = getSwaggerEffect(actor);
  if (effect) await effect.delete({ [MODULE_ID]: { reason } });
  await actor.update({
    [`flags.${MODULE_ID}.swashbuckler.swagger`]: 0,
    [`flags.${MODULE_ID}.swashbuckler.lastPanacheSpentTurn`]: null,
    [`flags.${MODULE_ID}.swashbuckler.parryTargets`]: {},
    [`flags.${MODULE_ID}.swashbuckler.sceneId`]: canvas.scene?.id ?? null,
    [`flags.${MODULE_ID}.swashbuckler.lastReset`]: { reason, sceneId: canvas?.scene?.id ?? null, timestamp: Date.now() },
  }, { render: false });
  return true;
}

async function resetSwaggerForOwnedActors(reason) {
  for (const actor of game.actors ?? []) {
    if (hasClass(actor) && isResponsibleUser(actor)) await resetSwagger(actor, { reason });
  }
}

async function resetSwaggerAfterSceneChange() {
  const sceneId = canvas.scene?.id ?? null;
  for (const actor of game.actors ?? []) {
    if (!hasClass(actor) || !isResponsibleUser(actor)) continue;
    const previous = getState(actor).sceneId;
    if (previous && previous !== sceneId) await resetSwagger(actor, { reason: "scene" });
  }
}

async function confirmAction(title, content) {
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2?.confirm) return DialogV2.confirm({ window: { title }, content });
  if (globalThis.Dialog?.confirm) return Dialog.confirm({ title, content });
  ui.notifications.warn(`${title} : utilisez le bouton/API manuel; le dialogue Foundry est indisponible.`);
  return false;
}

function injectSubstitution(actor, domains, value, label) {
  const added = [];
  for (const domain of domains ?? []) {
    const list = (actor.synthetics.rollSubstitutions[domain] ??= []);
    const substitution = { slug: "swashbuckler-panache", label, value, effectType: "substitution", ignored: false };
    list.push(substitution);
    added.push([list, substitution]);
  }
  return () => {
    for (const [list, substitution] of added) {
      const index = list.indexOf(substitution);
      if (index >= 0) list.splice(index, 1);
    }
  };
}

async function installPatches() {
  const [{ StatisticCheck }, { PTUMove }] = await Promise.all([
    import("/systems/ptu/src/module/system/statistic/index.js"),
    import("/systems/ptu/src/module/item/move/document.js"),
  ]);
  patchStatisticCheck(StatisticCheck);
  patchMoveRoll(PTUMove);
}

function patchStatisticCheck(StatisticCheck) {
  const original = StatisticCheck?.prototype?.roll;
  if (!(original instanceof Function) || original[PATCH]) return;
  const patched = async function (args = {}) {
    const actor = this.parent?.actor;
    const isSave = (args.slug || this.slug || this.parent?.slug) === "save-check";
    const isSkill = this.type === "skill-check";
    const kind = isSave ? "save" : (isSkill ? "skill" : null);
    if (isSkill) return original.call(this, args);
    const value = panacheSubstitutionValue(kind, { inCombat: Boolean(game.combat?.started) });
    if (!value || !getPanache(actor) || !canModify(actor)) return original.call(this, args);
    const accepted = await confirmAction("Manteau de Panache", `Dépenser le Manteau pour traiter le d20 comme <strong>${value}</strong> ?`);
    if (!accepted) return original.call(this, args);
    const spent = await spendPanache(actor, { source: `${kind}-check` });
    if (!spent.spent) return original.call(this, args);
    const remove = injectSubstitution(actor, this.domains, value, "Manteau de Panache");
    try { return await original.call(this, args); }
    finally { remove(); }
  };
  patched[PATCH] = true;
  StatisticCheck.prototype.roll = patched;
}

function patchMoveRoll(PTUMove) {
  const original = PTUMove?.prototype?.roll;
  if (!(original instanceof Function) || original[PATCH]) return;
  const patched = async function (params = {}) {
    const actor = this.actor;
    const targets = params.targets ?? [...game.user.targets];
    let remove = () => {};
    if (getPanache(actor) && canModify(actor)) {
      const accepted = await confirmAction("Manteau de Panache", "Dépenser le Manteau pour traiter le d20 d’Accuracy comme <strong>10</strong> ?");
      if (accepted) {
        const spent = await spendPanache(actor, { source: "accuracy-roll" });
        if (spent.spent) remove = injectSubstitution(actor, this.selectors, 10, "Manteau de Panache");
      }
    }
    let result;
    try { result = await original.call(this, params); }
    finally { remove(); }
    if (result && hasClass(actor)) {
      await gainPanache(actor, {
        source: "effect-range-13",
        naturalD20: result.rollResult,
        singleTarget: isSingleTargetRange(this.system?.range, targets.length),
      });
    }
    return result;
  };
  patched[PATCH] = true;
  PTUMove.prototype.roll = patched;
}

async function processAttackMessage(message) {
  if (message.flags?.ptu?.context?.type !== "attack-roll") return;
  const targets = message.flags.ptu.context.targets ?? [];
  const origin = await fromUuid(message.flags.ptu.attack?.actor ?? "");
  const attacker = origin?.actor ?? origin;

  for (const target of targets) {
    const actor = await fromUuid(target.actor ?? "");
    if (!actor) continue;
    const total = Number(message.rolls?.[0]?.total ?? message.flags.ptu.context.rollResult);
    const dc = Number(target.dc?.value ?? target.dc);
    if (target.outcome === "miss" && hasFeature(actor, "swashbuckler-technique-flashy-dodge")
      && flashyDodgeQualifies({ attackTotal: total, dc, damaging: true })) {
      await gainPanache(actor, { source: "flashy-dodge" });
    }

    if (target.outcome === "crit-hit" && getPanache(actor) && isResponsibleUser(actor)) {
      const useHumbling = hasFeature(actor, "swashbuckler-technique-humbling-reassessment")
        && await confirmAction("Réévaluation Humiliante", `Dépenser le Manteau de ${escapeHtml(actor.name)} pour transformer ce Critical Hit en coup normal ?`);
      await spendPanache(actor, { source: useHumbling ? "humbling-critical" : "critical-hit" });
      if (useHumbling) {
        const updated = structuredClone(targets);
        const entry = updated.find((candidate) => candidate.actor === target.actor);
        if (entry) entry.outcome = "hit";
        await message.update({ "flags.ptu.context.targets": updated, [`flags.${MODULE_ID}.humblingReassessment`]: { actorUuid: actor.uuid, type: "critical", timestamp: Date.now() } });
      }
    }
  }

  if (attacker && hasFeature(attacker, "swashbuckler-technique-outnumbered-but-never-outmatched")) {
    const sourceToken = canvas.tokens?.get(message.flags.ptu.context.token) ?? attacker.getActiveTokens?.()[0];
    for (const target of targets.filter((entry) => ["hit", "crit-hit"].includes(entry.outcome))) {
      const targetToken = (await fromUuid(target.token ?? ""))?.object ?? null;
      if (sourceToken && targetToken?.canFlank?.(sourceToken)) {
        await gainPanache(attacker, { source: "outnumbered-but-never-outmatched" });
        break;
      }
    }
  }
}

async function processStatusAffliction(item) {
  const actor = item.actor;
  if (!isResponsibleUser(actor) || !getPanache(actor)) return;
  const useHumbling = hasFeature(actor, "swashbuckler-technique-humbling-reassessment")
    && await confirmAction("Réévaluation Humiliante", `Dépenser le Manteau pour annuler ${escapeHtml(item.name)} ?`);
  await spendPanache(actor, { source: useHumbling ? "humbling-status" : "status-affliction" });
  if (useHumbling && actor.items.has(item.id)) await item.delete({ [MODULE_ID]: { reason: "humbling-reassessment" } });
}

async function processHpChange(actor, changes, options) {
  if (options?.[MODULE_ID]?.ignoreHpAutomation || !isResponsibleUser(actor)) return;
  const next = foundry.utils.getProperty(changes, "system.health.value");
  if (next === undefined) return;
  const previous = Number(options?.ptu?.[actor.id]?.oldHpValue ?? actor.system.health.value);
  const maximum = Number(actor.system.health.max);
  if (hasFeature(actor, "swashbuckler-technique-bruised-ego") && previous - Number(next) >= maximum / 2) {
    await gainPanache(actor, { source: "bruised-ego" });
  }
}

function unwrapHtml(html) {
  return html?.querySelector ? html : html?.[0] ?? null;
}

function addReactionButtons(message, html) {
  if (message.flags?.ptu?.context?.type !== "attack-roll") return;
  const root = unwrapHtml(html);
  const messageContent = root?.querySelector?.(".message-content");
  if (!messageContent || messageContent.querySelector("[data-sw-action]")) return;
  const targets = message.flags.ptu.context.targets ?? [];
  for (const target of targets) {
    fromUuid(target.actor ?? "").then((actor) => {
      if (!actor || !canModify(actor) || !getPanache(actor)) return;
      const buttons = [];
      if (hasFeature(actor, "swashbuckler-technique-duelists-parry") && ["hit", "crit-hit"].includes(target.outcome)) {
        buttons.push(["parry", "Parade du Duelliste"]);
      }
      if (!buttons.length) return;
      const wrapper = document.createElement("div");
      wrapper.className = "pokemon-fg-class-actions";
      for (const [action, label] of buttons) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.swAction = action;
        button.dataset.actorUuid = actor.uuid;
        button.textContent = label;
        button.addEventListener("click", (event) => handleReactionButton(event, message, target).catch((error) => warn(action, error)));
        wrapper.append(button);
      }
      messageContent.append(wrapper);
    }).catch((error) => warn("render-button", error));
  }
}

async function handleReactionButton(event, message, target) {
  event.preventDefault();
  const key = `${message.id}:${target.actor}:parry`;
  if (pending.has(key)) return;
  pending.add(key);
  try {
    const actor = await fromUuid(event.currentTarget.dataset.actorUuid);
    if (!actor || !getPanache(actor) || Number(actor.system.ap?.value) < 2) throw new Error("Panache ou AP insuffisants.");
    const sceneId = canvas.scene?.id ?? "no-scene";
    const used = actor.flags?.[MODULE_ID]?.swashbuckler?.parryTargets?.[sceneId] ?? [];
    const attackerUuid = message.flags.ptu.attack?.actor;
    if (used.includes(attackerUuid)) throw new Error("Cette créature a déjà été affectée par Parade pendant cette Scène.");
    const attacker = await fromUuid(attackerUuid ?? "");
    const defenderToken = (await fromUuid(target.token ?? ""))?.object ?? actor.getActiveTokens?.()[0];
    const attackerToken = attacker?.getActiveTokens?.()[0] ?? attacker?.actor?.getActiveTokens?.()[0];
    if (!defenderToken || !attackerToken || defenderToken.distanceTo(attackerToken) > 1) throw new Error("L’ennemi déclencheur n’est pas adjacent.");
    const total = Number(message.rolls?.[0]?.total ?? message.flags.ptu.context.rollResult);
    const dc = Number(target.dc?.value ?? target.dc);
    const outcome = parryOutcome({ total, dc });
    await actor.update({
      "system.ap.value": Number(actor.system.ap.value) - 2,
      [`flags.${MODULE_ID}.swashbuckler.parryTargets.${sceneId}`]: [...used, attackerUuid],
    }, { render: false });
    await spendPanache(actor, { source: "duelists-parry" });
    if (!outcome.hit) {
      const updated = structuredClone(message.flags.ptu.context.targets ?? []);
      const entry = updated.find((candidate) => candidate.actor === target.actor);
      if (entry) entry.outcome = "miss";
      await message.update({ "flags.ptu.context.targets": updated, [`flags.${MODULE_ID}.duelistsParry`]: { actorUuid: actor.uuid, adjustedTotal: outcome.adjustedTotal } });
    }
    ui.notifications.info(`Parade du Duelliste : total ajusté ${outcome.adjustedTotal}, ${outcome.hit ? "l’attaque touche encore" : "l’attaque rate"}.`);
  } finally { pending.delete(key); }
}

async function chooseSecondAbility(actor, uuid = null) {
  if (!canModify(actor) || !hasFeature(actor, "swashbuckler-way")) throw new Error("Voie du Bretteur est requise.");
  const count = actor.items.filter((item) => item.flags?.[MODULE_ID]?.classSlug === "swashbuckler" && item.flags?.[MODULE_ID]?.countsAsClassFeature).length;
  if (count < 5) throw new Error("Cinq Features de Bretteur sont requises.");
  const ownedSourceIds = new Set(actor.items.map((item) => item.flags?.core?.sourceId).filter(Boolean));
  const available = WAY_ABILITIES.filter(([, abilityUuid]) => !ownedSourceIds.has(abilityUuid));
  if (!uuid) return { available: available.map(([name, sourceUuid]) => ({ name, sourceUuid })) };
  const selected = uuid;
  if (!available.some(([, abilityUuid]) => abilityUuid === selected)) throw new Error("Ability invalide ou déjà possédée.");
  const [created] = await actor.createEmbeddedDocuments("Item", [await sourceData(selected)], { [MODULE_ID]: { source: "swashbuckler-second-ability" } });
  await created?.update({ [`flags.${MODULE_ID}.swashbucklerWayChoice`]: { ordinal: 2, sourceUuid: selected } }, { render: false });
  return created;
}

async function useRallyWithoutFrequency(actor) {
  if (!canModify(actor) || !hasFeature(actor, "swashbuckler-technique-one-for-all")) throw new Error("Un pour Tous est requis.");
  if (!getPanache(actor) || Number(actor.system.ap?.value) < 2) throw new Error("Panache ou AP insuffisants.");
  const rally = actor.items.find((item) => item.flags?.core?.sourceId === RALLY_UUID || item.system?.slug === "rally");
  if (!rally) throw new Error("Rally est introuvable.");
  const used = rally.flags?.ptu?.used ?? 0;
  const eot = rally.flags?.ptu?.eot ?? 0;
  await actor.update({ "system.ap.value": Number(actor.system.ap.value) - 2 }, { render: false });
  await spendPanache(actor, { source: "one-for-all" });
  await rally.update({ "flags.ptu.used": 0, "flags.ptu.eot": 0 }, { render: false });
  try { return await rally.use(); }
  finally { await rally.update({ "flags.ptu.used": used, "flags.ptu.eot": eot }, { render: false }); }
}

async function prepareFinisher(actor, attack, { targetCount = 1, hitConfirmed = true } = {}) {
  if (!canModify(actor) || !getPanache(actor) || !hasFeature(actor, "swashbuckler-execute-finisher")) throw new Error("Finisher indisponible.");
  const feature = getBySlug(actor, "swashbuckler-execute-finisher");
  if (Number(feature.flags?.ptu?.used) >= 1) throw new Error("La Frequency Scene du Finisher est épuisée.");
  const keywords = (attack?.system?.keywords ?? []).map((entry) => typeof entry === "string" ? entry : entry?.value ?? entry?.label ?? "");
  const weaponAttack = keywords.some((entry) => /weapon/i.test(String(entry)));
  if (!hitConfirmed || !attack?.isDamaging || !weaponAttack || !isSingleTargetRange(attack.system?.range, targetCount)) {
    throw new Error("Le Finisher exige un hit confirmé avec une Single-Target Damaging Weapon Attack.");
  }
  const before = Number(getState(actor).swagger) || 0;
  const spend = await spendPanache(actor, { source: "execute-finisher" });
  await feature.update({ "flags.ptu.used": Number(feature.flags?.ptu?.used ?? 0) + 1 }, { render: false });
  const evaluated = finisherSwagger({ swaggerBeforeSpend: before });
  const effects = finisherEffects(evaluated);
  const context = { attackUuid: attack?.uuid ?? null, swagger: evaluated, effects, sceneId: canvas.scene?.id ?? null, timestamp: Date.now() };
  await actor.update({ [`flags.${MODULE_ID}.swashbuckler.pendingFinisher`]: context }, { render: false });
  await postCard(actor, `<p><strong>Finisher préparé à ${evaluated} Prestance.</strong> Paliers actifs : ${escapeHtml(Object.entries(effects).filter(([, value]) => value === true).map(([key]) => key).join(", ") || "aucun")}.</p><p>Le contexte est temporaire; appliquez/validez les effets sur l’attaque déclencheuse avant les dégâts.</p>`);
  return { ...spend, context };
}

async function postCard(actor, content) {
  return ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: `<section class="pokemon-fg-class-card">${content}</section>` });
}

function escapeHtml(value) {
  const span = document.createElement("span");
  span.textContent = String(value ?? "");
  return span.innerHTML;
}

function exposeApi() {
  const api = {
    getState,
    gainPanache,
    spendPanache,
    resetSwagger,
    chooseSecondAbility,
    useRallyWithoutFrequency,
    prepareFinisher,
    recordPaddedEgo: (actor) => gainPanache(actor, { source: "padded-ego-manual" }),
    recordBuckleAndSwash: (actor) => postCard(actor, "<p>En garde et à l’abordage : résolvez l’Interrupt puis appliquez Blinded si l’attaque touche.</p>"),
  };
  game[MODULE_API] ??= {};
  game[MODULE_API].swashbuckler = api;
  const module = game.modules.get(MODULE_ID);
  if (module) { module.api ??= {}; module.api.swashbuckler = api; }
}
