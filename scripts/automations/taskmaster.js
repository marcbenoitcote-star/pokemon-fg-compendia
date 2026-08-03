import {
  MAX_TEMPORARY_INJURIES,
  addTemporaryInjuries,
  computeEffectiveInjuryState,
  normalizeInjuryCount,
  shouldBlockEffectHpLoss,
} from "./taskmaster-core.mjs";

const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const STATUS_MODULE_ID = "ptr1e-status-afflictions";
const RULE_KEY = "TaskmasterHardened";
const TASKMASTER_IDENTIFIER = "taskmaster-udt";
const ORDER_IDENTIFIER = "order-brutal";
const HARDENED_IDENTIFIER = "effect-hardened-udt";
const LESSONS_IDENTIFIER = "effect-lessons-rage-pain-udt";
const TASKMASTER_UUID = "Compendium.pokemon-fg-compendia.feats.Item.2AT0HKxhRpv4aRZJ";
const ORDER_UUID = "Compendium.ptu.effects.Item.eJVB4rtFCpUrukL2";
const HARDENED_UUID = "Compendium.pokemon-fg-compendia.effects.Item.6fXoGXyCZD1oEp5P";
const LESSONS_UUID = "Compendium.pokemon-fg-compendia.effects.Item.Npz8EUcFcDoecKVn";
const PATCH_MARKER = Symbol.for(`${MODULE_ID}.taskmaster.actor-patch`);
const DAMAGE_PATCH_MARKER = Symbol.for(`${MODULE_ID}.effect-hp-loss.actor-patch`);
const TICK_HEALTH_PATCH_MARKER = Symbol.for(`${MODULE_ID}.effect-hp-loss.tick-health-patch`);
const DialogV1 = foundry.appv1?.api?.Dialog ?? globalThis.Dialog;

const SETTINGS = {
  enabled: "taskmasterEnabled",
};

const pendingRecalculations = new Map();

Hooks.once("init", () => {
  if (game.system.id !== "ptu") return;
  registerSettings();
});

Hooks.once("setup", () => {
  if (game.system.id !== "ptu") return;
  registerHardenedRuleElement();
});

Hooks.once("ready", () => {
  if (game.system.id !== "ptu") return;
  registerHardenedRuleElement();
  exposeApi();
  globalThis.setTimeout(() => {
    installActorPatches();
    refreshOwnedActors();
  }, 0);
  console.log(`${MODULE_ID} | Taskmaster automation ready.`);
});

Hooks.on("renderChatMessageHTML", (message, html) => {
  activateOrderUsageCard(message, html).catch((error) => warn("order-card", error));
});

for (const hook of [
  "renderActorSheet",
  "renderPTUActorSheet",
  "renderPTUCharacterSheet",
]) {
  Hooks.on(hook, (app, html) => {
    globalThis.setTimeout(() => injectOrderSheetControls(app, html), 0);
  });
}

Hooks.on("createItem", (item, options, userId) => {
  if (!item?.actor) return;
  scheduleInjuryRecalculation(item.actor, "create-item");
  if (options?.[MODULE_ID]?.skipTaskmasterPrompt) return;
  if (userId !== game.user.id || !isOrderBrutal(item)) return;
  handleCreatedOrder(item).catch((error) => warn("created-order", error));
});

Hooks.on("updateItem", (item) => {
  if (item?.actor) scheduleInjuryRecalculation(item.actor, "update-item");
});

Hooks.on("deleteItem", (item) => {
  if (item?.actor) scheduleInjuryRecalculation(item.actor, "delete-item");
});

Hooks.on("updateActor", (actor, changes, options) => {
  if (options?.[MODULE_ID]?.skipInjuryRecalculation) return;
  if (!isRelevantActorChange(changes)) return;
  scheduleInjuryRecalculation(actor, "update-actor");
});

function registerSettings() {
  game.settings.register(MODULE_ID, SETTINGS.enabled, {
    name: "PTR_TASKMASTER.Settings.Enabled.Name",
    hint: "PTR_TASKMASTER.Settings.Enabled.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
  });
}

function registerHardenedRuleElement() {
  const RuleElements = CONFIG.PTU?.rule?.elements;
  if (!RuleElements?.custom || RuleElements.custom[RULE_KEY]) return;

  const BaseRuleElement = Object.getPrototypeOf(RuleElements.builtin?.RollOption);
  if (!BaseRuleElement?.defineSchema) return;

  class TaskmasterHardenedRuleElement extends BaseRuleElement {
    constructor(source, item, options) {
      super({ priority: 1, ...source }, item, options);
    }

    static defineSchema() {
      return { ...super.defineSchema() };
    }

    onApplyActiveEffects() {
      if (this.ignored || !this.test() || !isHardenedEffect(this.item)) return;
      publishHardenedRuntime(this.actor);
    }

    beforePrepareData() {
      if (this.ignored || !this.test() || !isHardenedEffect(this.item)) return;
      const state = publishHardenedRuntime(this.actor);
      if (state.effectiveInjuries < 5) return;
      const ImmunityData = globalThis.IWR?.ImmunityData;
      if (!ImmunityData || !Array.isArray(this.actor?.synthetics?.effectiveness)) return;
      this.actor.synthetics.effectiveness.push(() => new ImmunityData({
        type: "effect-damage",
        source: this.item.uuid,
      }));
    }
  }

  RuleElements.custom[RULE_KEY] = TaskmasterHardenedRuleElement;
}

function publishHardenedRuntime(actor) {
  const state = getEffectiveInjuryState(actor, { hasHardened: true });
  const domain = (actor.rollOptions.all ??= {});
  domain["effect:hardened"] = true;
  for (let tier = 1; tier <= 5; tier += 1) {
    const option = `effect:hardened:tier:${tier}`;
    if (state.effectiveInjuries >= tier) domain[option] = true;
    else delete domain[option];
  }

  const health = actor.system?.health;
  if (health) {
    health.temporaryInjuries = state.temporaryInjuries;
    health.effectiveInjuries = state.effectiveInjuries;
  }
  return state;
}

function installActorPatches() {
  const classes = new Set(
    Object.values(CONFIG.PTU?.Actor?.documentClasses ?? {}).filter(Boolean)
  );
  if (!classes.size && CONFIG.PTU?.Actor?.documentClass) {
    classes.add(CONFIG.PTU.Actor.documentClass);
  }

  for (const ActorClass of classes) {
    patchPrepareDerivedData(ActorClass);
    patchPrepareIwr(ActorClass);
    patchApplyDamage(ActorClass);
  }
  patchTickHealthIntegration();
}

function patchPrepareDerivedData(ActorClass) {
  const original = ActorClass?.prototype?.prepareDerivedData;
  if (!(original instanceof Function) || original[PATCH_MARKER]) return;

  const patched = function taskmasterPrepareDerivedData(...args) {
    const result = original.apply(this, args);
    if (isEffectiveInjuryRuntimeEnabled(this)) applyEffectiveHealthRuntime(this);
    return result;
  };
  patched[PATCH_MARKER] = true;
  ActorClass.prototype.prepareDerivedData = patched;
}

function patchPrepareIwr(ActorClass) {
  const original = ActorClass?.prototype?.prepareIwr;
  if (!(original instanceof Function) || original[PATCH_MARKER]) return;

  const patched = function taskmasterPrepareIwr(...args) {
    const result = original.apply(this, args);
    if (!isEffectiveInjuryRuntimeEnabled(this)) return result;
    const state = getEffectiveInjuryState(this);
    if (!(state.hasHardened || actorHasLessons(this)) || state.effectiveInjuries < 5) return result;

    for (const [type, value] of Object.entries(result?.all ?? {})) {
      if (value > 0 && value < 0.25) result.all[type] = 0.25;
    }
    for (const resistance of result?.resistances ?? []) {
      if (resistance.value > 0 && resistance.value < 0.25) resistance.value = 0.25;
    }
    return result;
  };
  patched[PATCH_MARKER] = true;
  ActorClass.prototype.prepareIwr = patched;
}

function patchApplyDamage(ActorClass) {
  const original = ActorClass?.prototype?.applyDamage;
  if (!(original instanceof Function) || original[DAMAGE_PATCH_MARKER]) return;

  const patched = async function taskmasterEffectHpLoss(params = {}) {
    if (shouldBlockEffectHpLoss({
      hasImmunity: hasDirectEffectHpLossImmunity(this),
      damage: params.damage,
      itemType: params.item?.type,
      rollOptions: params.rollOptions,
    })) {
      return 0;
    }
    return original.call(this, params);
  };
  patched[DAMAGE_PATCH_MARKER] = true;
  ActorClass.prototype.applyDamage = patched;
}

function patchTickHealthIntegration() {
  const TickHealth = CONFIG.PTU?.rule?.elements?.custom?.TickHealth;
  const original = TickHealth?.prototype?.applyTick;
  if (!(original instanceof Function) || original[TICK_HEALTH_PATCH_MARKER]) return;

  const patched = function taskmasterTickHealth(actorUpdates = {}) {
    if (hasDirectEffectHpLossImmunity(this.actor) && isHealthLossTick(this)) return;
    return original.call(this, actorUpdates);
  };
  patched[TICK_HEALTH_PATCH_MARKER] = true;
  TickHealth.prototype.applyTick = patched;
}

function isHealthLossTick(rule) {
  const resource = String(rule?.resource ?? "health").toLowerCase();
  if (!["health", "hp"].includes(resource)) return false;
  const mode = String(rule?.mode ?? "").toLowerCase();
  return ["lose", "loss", "damage", "remove", "subtract", "subtract-health"].includes(mode);
}

function hasDirectEffectHpLossImmunity(actor) {
  const lessons = actorHasLessons(actor);
  const hardened = isEnabled() && actorHasHardened(actor);
  if (!(lessons || hardened)) return false;
  return getEffectiveInjuryState(actor).effectiveInjuries >= 5;
}

function applyEffectiveHealthRuntime(actor) {
  const health = actor?.system?.health;
  if (!health) return null;
  const state = getEffectiveInjuryState(actor);

  health.temporaryInjuries = state.temporaryInjuries;
  health.effectiveInjuries = state.effectiveInjuries;
  health.max = state.maximumHealth;

  const current = Number(health.value ?? 0);
  health.percent = state.maximumHealth > 0
    ? Math.round((current / state.maximumHealth) * 100)
    : 0;
  health.totalPercent = state.baseMaximumHealth > 0
    ? Math.round((current / state.baseMaximumHealth) * 100)
    : 0;

  actor.attributes ??= {};
  actor.attributes.health ??= {};
  actor.attributes.health.max = state.maximumHealth;
  actor.attributes.health.injuries = state.effectiveInjuries;
  actor.attributes.health.temporaryInjuries = state.temporaryInjuries;
  return state;
}

function getEffectiveInjuryState(actor, overrides = {}) {
  const totalHealth = Number(actor?.system?.health?.total ?? 0);
  const tickValue = Number(actor?.system?.health?.tick);
  const hasHardened = overrides.hasHardened ?? actorHasHardened(actor);
  const healthPenaltyCap = overrides.healthPenaltyCap
    ?? (actorHasLessons(actor) ? 2 : hasHardened ? 5 : null);
  return computeEffectiveInjuryState({
    permanentInjuries: getPermanentInjuries(actor),
    temporaryInjuries: getTemporaryInjuries(actor),
    hasHardened,
    healthPenaltyCap,
    totalHealth,
    tickValue: Number.isFinite(tickValue) ? tickValue : undefined,
  });
}

function getPermanentInjuries(actor) {
  return normalizeInjuryCount(
    foundry.utils.getProperty(actor?._source, "system.health.injuries")
      ?? actor?.system?.health?.injuries
      ?? 0
  );
}

function getTemporaryInjuries(actor) {
  const integration = getTemporaryInjuryIntegration();
  if (!integration.available) return 0;
  try {
    return normalizeInjuryCount(integration.api.getTemporaryInjuries(actor));
  } catch (error) {
    warn("temporary-injury-read", error);
    return 0;
  }
}

function getTemporaryInjuryIntegration() {
  const module = game.modules.get(STATUS_MODULE_ID);
  const api = game.ptrStatus;
  const available = Boolean(
    module?.active
      && typeof api?.getTemporaryInjuries === "function"
      && typeof api?.setTemporaryInjuries === "function"
  );
  return {
    available,
    api: available ? api : null,
    maximum: MAX_TEMPORARY_INJURIES,
    version: module?.version ?? module?.metadata?.version ?? null,
  };
}

function actorHasHardened(actor) {
  return actor?.items?.some((item) => isHardenedEffect(item) && isItemActive(item)) ?? false;
}

function actorHasLessons(actor) {
  return actor?.items?.some((item) => {
    if (item?.type !== "effect" || !isItemActive(item)) return false;
    return getIdentifier(item) === LESSONS_IDENTIFIER
      || item.system?.slug === LESSONS_IDENTIFIER
      || getSourceId(item) === LESSONS_UUID;
  }) ?? false;
}

function actorHasTaskmaster(actor) {
  return actor?.items?.some((item) => {
    if (item.type !== "feat" || !isItemActive(item)) return false;
    return getIdentifier(item) === TASKMASTER_IDENTIFIER
      || item.system?.slug === TASKMASTER_IDENTIFIER
      || getSourceId(item) === TASKMASTER_UUID;
  }) ?? false;
}

function isHardenedEffect(item) {
  if (item?.type !== "effect") return false;
  return [HARDENED_IDENTIFIER, "effect-hardened"].includes(getIdentifier(item))
    || item.system?.slug === "effect-hardened"
    || getSourceId(item) === HARDENED_UUID;
}

function isOrderBrutal(item) {
  if (item?.type !== "effect") return false;
  return getIdentifier(item) === ORDER_IDENTIFIER
    || item.system?.slug === ORDER_IDENTIFIER
    || getSourceId(item) === ORDER_UUID;
}

function isItemActive(item) {
  return item?.system?.enabled !== false && item?.system?.expired !== true;
}

function getIdentifier(item) {
  return item?.getFlag?.(MODULE_ID, "identifier")
    ?? foundry.utils.getProperty(item, `flags.${MODULE_ID}.identifier`)
    ?? null;
}

function getSourceId(item) {
  return item?.sourceId ?? item?.flags?.core?.sourceId ?? null;
}

async function activateOrderUsageCard(message, html) {
  if (!isEnabled()) return;
  if (message.flags?.ptu?.context?.type !== "usage") return;
  if (!(game.user.isGM || message.author?.id === game.user.id)) return;

  const itemUuid = message.flags?.ptu?.origin?.item;
  const item = itemUuid ? await fromUuid(itemUuid) : null;
  if (!isOrderBrutal(item)) return;

  const root = unwrapHtml(html);
  if (!root || root.querySelector("[data-taskmaster-order]")) return;
  const container = root.querySelector(".message-content .dice-shadow")
    ?? root.querySelector(".message-content")
    ?? root;
  container.insertAdjacentHTML(
    "beforeend",
    `<div class="ptr-taskmaster-chat-control"><button type="button" data-taskmaster-order>${escapeHtml(localize("PTR_TASKMASTER.Chat.Open", "Taskmaster — Temporary Injuries"))}</button></div>`
  );

  const button = root.querySelector("[data-taskmaster-order]");
  button?.addEventListener("click", async (event) => {
    event.preventDefault();
    button.disabled = true;
    try {
      await launchFromUsageMessage(message, item);
    } finally {
      button.disabled = false;
    }
  });
}

async function launchFromUsageMessage(message, orderItem) {
  const trainerUuid = message.flags?.ptu?.origin?.actor;
  const trainer = trainerUuid ? await fromUuid(trainerUuid) : orderItem?.actor;
  const targets = [...(game.user.targets ?? [])];

  if (targets.length !== 1) {
    return notify("warn", localize(
      "PTR_TASKMASTER.Warning.OneTarget",
      "Sélectionnez exactement un Pokémon comme Target."
    ));
  }
  const target = targets[0]?.actor;
  return openBrutalTrainingDialog({ trainer, target, orderItem, source: "usage-message" });
}

function injectOrderSheetControls(app, html) {
  if (!isEnabled()) return;
  const trainer = app?.actor ?? app?.document ?? app?.object;
  const root = unwrapHtml(html) ?? unwrapHtml(app?.element);
  if (!root || trainer?.type !== "character" || !actorHasTaskmaster(trainer)) return;

  for (const orderItem of trainer.items.filter((item) => isOrderBrutal(item))) {
    const row = root.querySelector(`[data-item-id="${escapeCss(orderItem.id)}"]`);
    if (!row || row.querySelector(`[data-taskmaster-sheet-order="${escapeCss(orderItem.id)}"]`)) continue;
    const controls = row.querySelector(".item-controls") ?? row.querySelector(".item-info");
    if (!controls) continue;

    const button = document.createElement("a");
    button.className = "item-control ptr-taskmaster-sheet-order";
    button.dataset.taskmasterSheetOrder = orderItem.id;
    button.title = localize("PTR_TASKMASTER.Chat.Open", "Taskmaster — Temporary Injuries");
    button.innerHTML = '<i class="fas fa-user-injured"></i>';
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const targets = [...(game.user.targets ?? [])];
      if (targets.length !== 1) {
        return notify("warn", localize(
          "PTR_TASKMASTER.Warning.OneTarget",
          "Sélectionnez exactement un Pokémon comme Target."
        ));
      }
      await openBrutalTrainingDialog({
        trainer,
        target: targets[0]?.actor,
        orderItem,
        source: "trainer-sheet",
      });
    });
    controls.prepend(button);
  }
}

async function handleCreatedOrder(orderItem) {
  if (!isEnabled() || !isItemActive(orderItem)) return;
  const target = orderItem.actor;
  if (target?.type !== "pokemon") return;
  const trainer = await resolveTrainerForTarget(target, orderItem);
  if (!trainer) {
    return notify("warn", localize(
      "PTR_TASKMASTER.Warning.NoTrainer",
      "Impossible d’identifier le Dresseur de ce Pokémon."
    ));
  }
  return openBrutalTrainingDialog({ trainer, target, orderItem, source: "order-created" });
}

async function resolveTrainerForTarget(target, orderItem = null) {
  const origin = orderItem?.system?.origin;
  if (origin) {
    const document = await fromUuid(origin).catch(() => null);
    const actor = document?.documentName === "Actor" ? document : document?.actor;
    if (actor?.type === "character") return actor;
  }
  if (target?.trainer?.type === "character") return target.trainer;
  const trainerId = target?.flags?.ptu?.party?.trainer;
  return trainerId ? game.actors.get(trainerId) : null;
}

async function openBrutalTrainingDialog({ trainer, target, orderItem = null, source = "api" } = {}) {
  if (!isEnabled()) return null;
  const validation = validateTaskmasterActors(trainer, target);
  if (!validation.valid) {
    notify("warn", validation.message);
    return null;
  }

  const integration = getTemporaryInjuryIntegration();
  const current = getEffectiveInjuryState(target);
  const choices = [0, 1, 2].map((added) => {
    const temporaryInjuries = addTemporaryInjuries(
      current.temporaryInjuries,
      added,
      integration.maximum
    );
    const effectiveInjuries = Math.max(current.permanentInjuries, temporaryInjuries);
    const preview = computeEffectiveInjuryState({
      permanentInjuries: current.permanentInjuries,
      temporaryInjuries,
      hasHardened: effectiveInjuries > 0 || current.hasHardened,
      totalHealth: current.baseMaximumHealth,
      tickValue: current.tickValue,
    });
    return {
      added,
      disabled: added > 0 && !integration.available,
      selected: added === 0,
      temporaryInjuries,
      effectiveInjuries,
      maximumHealth: preview.maximumHealth,
    };
  });

  const content = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/taskmaster/brutal-training.hbs`,
    {
      trainerName: trainer.name,
      pokemonName: target.name,
      permanentInjuries: current.permanentInjuries,
      temporaryInjuries: current.temporaryInjuries,
      effectiveInjuries: current.effectiveInjuries,
      currentMaximumHealth: Number(target.system?.health?.max ?? current.maximumHealth),
      baseMaximumHealth: current.baseMaximumHealth,
      plannedMaximumHealth: choices[0].maximumHealth,
      integrationAvailable: integration.available,
      choices,
    }
  );

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    new DialogV1({
      title: localize(
        "PTR_TASKMASTER.Dialog.Title",
        "Brutal Training — Temporary Injuries"
      ),
      content,
      buttons: {
        apply: {
          label: localize("PTR_TASKMASTER.Dialog.Apply", "Appliquer"),
          callback: async (html) => {
            const root = unwrapHtml(html);
            const selected = Number(root?.querySelector("[name=temporaryInjuriesToAdd]")?.value ?? 0);
            if (![0, 1, 2].includes(selected)) return finish(null);
            const result = await applyBrutalTraining({
              trainer,
              target,
              orderItem,
              temporaryInjuriesToAdd: selected,
              source,
            });
            finish(result);
          },
        },
        cancel: {
          label: localize("PTR_TASKMASTER.Dialog.Cancel", "Annuler"),
          callback: () => finish(null),
        },
      },
      default: "apply",
      render: (html) => activateDialogPreview(html, choices),
      close: () => finish(null),
    }).render(true);
  });
}

function activateDialogPreview(html, choices) {
  const root = unwrapHtml(html);
  const select = root?.querySelector("[name=temporaryInjuriesToAdd]");
  const planned = root?.querySelector("[data-taskmaster-planned-max]");
  const plannedTemporary = root?.querySelector("[data-taskmaster-planned-temporary]");
  const plannedEffective = root?.querySelector("[data-taskmaster-planned-effective]");
  if (!select || !planned) return;

  const update = () => {
    const choice = choices.find((entry) => entry.added === Number(select.value)) ?? choices[0];
    planned.textContent = String(choice.maximumHealth);
    if (plannedTemporary) plannedTemporary.textContent = String(choice.temporaryInjuries);
    if (plannedEffective) plannedEffective.textContent = String(choice.effectiveInjuries);
  };
  select.addEventListener("change", update);
  update();
}

async function applyBrutalTraining({
  trainer,
  target,
  orderItem = null,
  temporaryInjuriesToAdd = 0,
  source = "api",
} = {}) {
  const validation = validateTaskmasterActors(trainer, target);
  if (!validation.valid) {
    notify("warn", validation.message);
    return null;
  }

  const addedChoice = normalizeInjuryCount(temporaryInjuriesToAdd);
  if (![0, 1, 2].includes(addedChoice)) {
    notify("warn", localize(
      "PTR_TASKMASTER.Warning.InvalidChoice",
      "Le choix de Temporary Injuries doit être 0, 1 ou 2."
    ));
    return null;
  }

  const integration = getTemporaryInjuryIntegration();
  if (addedChoice > 0 && !integration.available) {
    notify("warn", localize(
      "PTR_TASKMASTER.Warning.IntegrationMissing",
      "Temporary Injury est indisponible : activez PTR1e Status Afflictions."
    ));
    return null;
  }

  const appliedOrder = await ensureOrderBrutalEffect(target, orderItem, trainer);
  const before = getEffectiveInjuryState(target);
  const newTemporary = addTemporaryInjuries(
    before.temporaryInjuries,
    addedChoice,
    integration.maximum
  );
  if (integration.available && newTemporary !== before.temporaryInjuries) {
    await integration.api.setTemporaryInjuries(target, newTemporary);
  }

  target.reset?.();
  const afterTemporary = getEffectiveInjuryState(target, { hasHardened: actorHasHardened(target) });
  let hardened = findHardenedEffect(target, { activeOnly: true });
  if (afterTemporary.effectiveInjuries >= 1) {
    hardened = await ensureHardenedEffect(target, appliedOrder, trainer);
  }

  const state = await recalculateActor(target, {
    clampCurrent: true,
    forceUpdate: true,
    reason: `brutal-training:${source}`,
  });
  const result = {
    trainer,
    target,
    temporaryInjuriesAdded: newTemporary - before.temporaryInjuries,
    state,
    hardenedApplied: Boolean(hardened),
    order: appliedOrder,
  };
  await postSelfSummary(result);
  return result;
}

function validateTaskmasterActors(trainer, target) {
  if (trainer?.type !== "character") {
    return {
      valid: false,
      message: localize("PTR_TASKMASTER.Warning.InvalidTrainer", "Le Dresseur est invalide."),
    };
  }
  if (!actorHasTaskmaster(trainer)) {
    return {
      valid: false,
      message: localize(
        "PTR_TASKMASTER.Warning.NoTaskmaster",
        "Ce Dresseur ne possède pas Taskmaster [UDT]."
      ),
    };
  }
  if (target?.type !== "pokemon") {
    return {
      valid: false,
      message: localize("PTR_TASKMASTER.Warning.InvalidPokemon", "La cible doit être un Pokémon."),
    };
  }
  const party = target.flags?.ptu?.party;
  if (party?.trainer !== trainer.id || party?.boxed === true) {
    return {
      valid: false,
      message: localize(
        "PTR_TASKMASTER.Warning.NotPartyPokemon",
        "Ce Pokémon n’appartient pas à la party active de ce Dresseur."
      ),
    };
  }
  if (!(game.user.isGM || target.isOwner)) {
    return {
      valid: false,
      message: localize(
        "PTR_TASKMASTER.Warning.NoPermission",
        "Vous ne pouvez pas modifier ce Pokémon."
      ),
    };
  }
  return { valid: true, message: "" };
}

async function ensureOrderBrutalEffect(target, sourceOrder, trainer) {
  const existing = target.items.find((item) => isOrderBrutal(item));
  const source = isOrderBrutal(sourceOrder) ? sourceOrder : await fromUuid(ORDER_UUID);
  if (!source) throw new Error(`Order: Brutal source not found: ${ORDER_UUID}`);

  const duration = foundry.utils.deepClone(source.system?.duration ?? {
    value: 1,
    unit: "rounds",
    expiry: "turn-end",
  });
  const start = {
    round: game.combat?.round ?? null,
    initiative: game.combat?.combatant?.initiative ?? null,
  };

  if (existing) {
    await existing.update({
      "system.effect": source.system.effect,
      "system.snippet": source.system.snippet,
      "system.rules": foundry.utils.deepClone(source.system.rules),
      "system.duration": duration,
      "system.start": start,
      "system.enabled": true,
      "system.expired": false,
      "system.origin": trainer.uuid,
    });
    return existing;
  }

  const data = source.toObject();
  delete data._id;
  foundry.utils.setProperty(data, "flags.core.sourceId", ORDER_UUID);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.identifier`, ORDER_IDENTIFIER);
  foundry.utils.setProperty(data, "system.duration", duration);
  foundry.utils.setProperty(data, "system.origin", trainer.uuid);
  const [created] = await target.createEmbeddedDocuments("Item", [data], {
    [MODULE_ID]: { skipTaskmasterPrompt: true },
  });
  return created;
}

async function ensureHardenedEffect(target, orderItem, trainer) {
  const existing = findHardenedEffect(target);
  const source = await fromUuid(HARDENED_UUID);
  if (!source) throw new Error(`Hardened source not found: ${HARDENED_UUID}`);

  const duration = foundry.utils.deepClone(orderItem?.system?.duration ?? {
    value: 1,
    unit: "rounds",
    expiry: "turn-end",
  });
  const start = foundry.utils.deepClone(orderItem?.system?.start ?? {
    round: game.combat?.round ?? null,
    initiative: game.combat?.combatant?.initiative ?? null,
  });
  const taskmasterFlags = {
    identifier: HARDENED_IDENTIFIER,
    trainerUuid: trainer.uuid,
    orderUuid: orderItem?.uuid ?? ORDER_UUID,
  };

  if (existing) {
    await existing.update({
      "system.effect": source.system.effect,
      "system.snippet": source.system.snippet,
      "system.rules": foundry.utils.deepClone(source.system.rules),
      "system.duration": duration,
      "system.start": start,
      "system.enabled": true,
      "system.expired": false,
      [`flags.${MODULE_ID}`]: taskmasterFlags,
    });
    return existing;
  }

  const data = source.toObject();
  delete data._id;
  foundry.utils.setProperty(data, "flags.core.sourceId", HARDENED_UUID);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}`, taskmasterFlags);
  foundry.utils.setProperty(data, "system.duration", duration);
  foundry.utils.setProperty(data, "system.origin", trainer.uuid);
  const [created] = await target.createEmbeddedDocuments("Item", [data], {
    [MODULE_ID]: { skipTaskmasterPrompt: true },
  });
  return created;
}

function findHardenedEffect(actor, { activeOnly = false } = {}) {
  return actor?.items?.find((item) => (
    isHardenedEffect(item) && (!activeOnly || isItemActive(item))
  )) ?? null;
}

async function postSelfSummary(result) {
  const state = result.state;
  const content = `<section class="ptr-taskmaster-summary">
    <h3>${escapeHtml(localize("PTR_TASKMASTER.Chat.Title", "Brutal Training"))} — ${escapeHtml(result.target.name)}</h3>
    <p><strong>${escapeHtml(localize("PTR_TASKMASTER.Chat.Trainer", "Dresseur"))} :</strong> ${escapeHtml(result.trainer.name)}</p>
    <p><strong>${escapeHtml(localize("PTR_TASKMASTER.Chat.Added", "Temporary Injuries ajoutées"))} :</strong> ${result.temporaryInjuriesAdded}</p>
    <p><strong>Injury :</strong> ${state.permanentInjuries}</p>
    <p><strong>Temporary Injury :</strong> ${state.temporaryInjuries}</p>
    <p><strong>Injury effective :</strong> ${state.effectiveInjuries}</p>
    <p><strong>Hardened :</strong> ${escapeHtml(result.hardenedApplied ? localize("PTR_TASKMASTER.Chat.Applied", "appliqué") : localize("PTR_TASKMASTER.Chat.NotApplied", "non appliqué"))}</p>
    <p><strong>${escapeHtml(localize("PTR_TASKMASTER.Chat.MaximumHealth", "Maximum Health"))} :</strong> ${state.maximumHealth} / ${state.baseMaximumHealth}</p>
  </section>`;
  const whisper = Array.from(new Set([
    game.user.id,
    ...ChatMessage.getWhisperRecipients("GM").map((user) => user.id),
  ]));
  await ChatMessage.create({
    content,
    speaker: ChatMessage.getSpeaker({ actor: result.trainer }),
    whisper,
    flags: {
      [MODULE_ID]: {
        taskmasterResult: true,
        trainerUuid: result.trainer.uuid,
        targetUuid: result.target.uuid,
      },
    },
  });
}

function scheduleInjuryRecalculation(actor, reason = "hook") {
  if (!isEffectiveInjuryRuntimeEnabled(actor) || !actor?.id || !isResponsibleUpdater(actor)) return;
  const key = actor.uuid ?? actor.id;
  clearTimeout(pendingRecalculations.get(key));
  pendingRecalculations.set(key, globalThis.setTimeout(() => {
    pendingRecalculations.delete(key);
    recalculateActor(actor, { clampCurrent: true, reason }).catch((error) => {
      warn(`recalculate:${reason}`, error);
    });
  }, 25));
}

async function recalculateActor(actor, {
  clampCurrent = true,
  forceUpdate = false,
  reason = "api",
} = {}) {
  actor?.reset?.();
  const state = applyEffectiveHealthRuntime(actor) ?? getEffectiveInjuryState(actor);
  const current = Number(actor?.system?.health?.value ?? 0);
  if (
    clampCurrent
    && current > state.maximumHealth
    && (forceUpdate || isResponsibleUpdater(actor))
  ) {
    await actor.update(
      { "system.health.value": state.maximumHealth },
      {
        render: false,
        [MODULE_ID]: {
          skipInjuryRecalculation: true,
          reason,
        },
      }
    );
    actor.reset?.();
    return applyEffectiveHealthRuntime(actor) ?? getEffectiveInjuryState(actor);
  }
  return state;
}

function refreshOwnedActors() {
  for (const actor of game.actors ?? []) {
    if (actor.isOwner) scheduleInjuryRecalculation(actor, "ready");
  }
}

function isRelevantActorChange(changes) {
  const keys = Object.keys(foundry.utils.flattenObject(changes ?? {}));
  return keys.some((key) => (
    key === "system.health.injuries"
    || key === "system.health.temporaryInjuries"
    || key === `flags.${STATUS_MODULE_ID}.temporaryInjuries`
    || key.startsWith("system.stats.hp.")
    || key.startsWith("system.modifiers.baseStats.hp.")
    || key.startsWith("system.level.current")
    || key.startsWith("system.health.total")
    || key.startsWith("system.health.max")
  ));
}

function isResponsibleUpdater(actor) {
  if (actor?.primaryUpdater) return actor.primaryUpdater === game.user;
  return Boolean(actor?.isOwner);
}

function isEnabled() {
  return game.system.id === "ptu" && game.settings.get(MODULE_ID, SETTINGS.enabled);
}

function isEffectiveInjuryRuntimeEnabled(actor) {
  return isEnabled() || actorHasLessons(actor);
}

function exposeApi() {
  const api = {
    getEffectiveInjuryState,
    getTemporaryInjuryIntegration,
    hasTaskmaster: actorHasTaskmaster,
    hasHardened: actorHasHardened,
    open: openBrutalTrainingDialog,
    apply: applyBrutalTraining,
    recalculate: recalculateActor,
  };

  game[MODULE_API] ??= {};
  game[MODULE_API].taskmaster = api;
  const module = game.modules.get(MODULE_ID);
  if (module) {
    module.api ??= {};
    module.api.taskmaster = api;
  }
}

function unwrapHtml(html) {
  if (html?.jquery) return html[0];
  if (html instanceof HTMLElement) return html;
  if (html?.[0] instanceof HTMLElement) return html[0];
  return null;
}

function localize(key, fallback) {
  const value = game.i18n.localize(key);
  return value === key ? fallback : value;
}

function notify(level, message) {
  const method = ui.notifications?.[level] ?? ui.notifications?.info;
  return method?.call(ui.notifications, message);
}

function escapeHtml(value) {
  const div = document.createElement("div");
  div.textContent = String(value ?? "");
  return div.innerHTML;
}

function escapeCss(value) {
  if (globalThis.CSS?.escape) return globalThis.CSS.escape(String(value ?? ""));
  return String(value ?? "").replace(/[^A-Za-z0-9_-]/g, "\\$&");
}

function warn(scope, error) {
  console.error(`${MODULE_ID} | Taskmaster ${scope}`, error);
}
