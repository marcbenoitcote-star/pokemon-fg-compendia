import {
  computePsiGain,
  computePsiTierState,
  reducePsychicResistance,
} from "./psi-gauge-core.mjs";

const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const LEGACY_MODULE_ID = "ptr1e-complex-effects";
const RULE_KEY = "PsiGauge";
const FEATURE_SLUG = "psi-gauge";
const FEATURE_IDENTIFIER = "psi-gauge-udt";
const LEGACY_FEATURE_IDENTIFIER = "psi-gauge";
const EFFECT_IDENTIFIER = "effect-psi-gauge-udt";
const LEGACY_EFFECT_IDENTIFIER = "effect-psi-gauge";
const FEATURE_UUID = "Compendium.pokemon-fg-compendia.feats.Item.GduuKlrtgOdcwXUQ";
const LEGACY_FEATURE_UUID = "Compendium.pokemon-fg-compendia.feats.Item.t4KfvsAped2gFhzy";
const EFFECT_UUID = "Compendium.pokemon-fg-compendia.effects.Item.nAMjzhstG7H8nmxi";
const OVERFLOW_EFFECT_UUID = "Compendium.pokemon-fg-compendia.effects.Item.PsiOvflwDbf00001";
const RESISTANCE_BREAK_EFFECT_UUID = "Compendium.pokemon-fg-compendia.effects.Item.PsiResBreak00001";
const OVERFLOW_EFFECT_IDENTIFIER = "effect-psychic-overflow-debuff";
const RESISTANCE_BREAK_EFFECT_IDENTIFIER = "effect-transcendent-esper-resistance-break";
const AUTOMATION_VERSION = 3;
const PATCH_MARKER = Symbol.for(`${MODULE_ID}.psi-gauge.system-patch`);
const CREATE_ITEMS_PATCH_MARKER = Symbol.for(`${MODULE_ID}.psi-gauge.create-items-patch`);
const EVASION_RESTORE = Symbol.for(`${MODULE_ID}.psi-gauge.evasion-restore`);

const FLAGS = {
  gauge: "gauge",
  resolved: "resolved",
  source: "source",
  actorUuid: "actorUuid",
  effectId: "effectId",
  promptKey: "promptKey",
  identifier: "identifier"
};

const SETTINGS = {
  enabled: "psiGaugeEnabled",
  endTurnPrompt: "psiGaugeEndTurnPrompt",
  tempHp: "psiGaugeTempHp"
};

const THRESHOLDS = [
  { value: 20, slug: "psychic-focus", label: "Psychic Focus" },
  { value: 40, slug: "psychic-pressure", label: "Psychic Pressure" },
  { value: 60, slug: "mental-guard", label: "Mental Guard" },
  { value: 80, slug: "perfect-trajectory", label: "Perfect Trajectory" },
  { value: 100, slug: "esper-awakening", label: "Esper Awakening" },
  { value: 120, slug: "psychic-overflow", label: "Psychic Overflow" },
  { value: 140, slug: "distorted-perception", label: "Distorted Perception" },
  { value: 160, slug: "psychic-lock-on", label: "Psychic Lock-On" },
  { value: 180, slug: "mind-rend", label: "Mind Rend" },
  { value: 200, slug: "transcendent-esper", label: "Transcendent Esper" }
];

const pendingActions = new Set();
const closingEncounters = new Set();

Hooks.once("init", () => {
  if (game.system.id !== "ptu") return;
  registerSettings();
});

Hooks.once("setup", () => {
  if (game.system.id !== "ptu") return;
  registerRuleElement();
  registerRuleForm();
});

Hooks.once("ready", () => {
  if (game.system.id !== "ptu") return;
  registerRuleElement();
  registerRuleForm();
  registerSheetHooks();
  registerSheetListeners();
  exposeApi();
  installSystemPatches().catch((error) => warn("system-patches", error));
  initializeActiveEncounters().catch((error) => warn("active-encounters", error));
  console.log(`${MODULE_ID} | PSI Gauge automation ready.`);
});

Hooks.on("ptu.endTurn", (combatant, encounter, userId) => {
  handleEndTurn(combatant, encounter, userId).catch((error) => warn("end-turn", error));
});

Hooks.on("renderChatMessageHTML", (message, html) => {
  activateGaugeCard(message, html);
});

Hooks.on("combatStart", (encounter) => {
  initializeEncounter(encounter).catch((error) => warn("combat-start", error));
});

Hooks.on("createCombatant", (combatant) => {
  const encounter = combatant?.parent;
  if (!encounter?.started) return;
  initializeCombatant(combatant, encounter).catch((error) => warn("create-combatant", error));
});

Hooks.on("preCreateItem", (item) => {
  const actor = item?.actor;
  if (!actor || !isPsiGaugeEffect(item)) return;
  const existing = getGaugeEffects(actor).find((entry) => entry.id !== item.id);
  if (!existing) return;
  globalThis.setTimeout(() => {
    synchronizeGaugeEffect(existing).catch((error) => warn("duplicate-effect", error));
  }, 0);
  ui.notifications.warn(`PSI Gauge | ${actor.name} possède déjà le contrôleur; la copie existante est conservée.`);
  return false;
});

Hooks.on("preCreateItem", (item) => {
  if (!isPsychicOverflowEffect(item)) return;
  const incoming = getPsiOverflowFlag(item);
  if (!incoming?.sourceActorUuid || !incoming?.sourceItemUuid) return;
  const existing = getPsychicOverflowEffects(item.actor).find((effect) => {
    const flag = getPsiOverflowFlag(effect);
    return flag?.sourceActorUuid === incoming.sourceActorUuid
      && flag?.sourceItemUuid === incoming.sourceItemUuid;
  });
  if (!existing) return;
  globalThis.setTimeout(() => {
    refreshPsychicOverflowEffect(existing, item).catch((error) => warn("psychic-overflow-refresh", error));
  }, 0);
  return false;
});

Hooks.on("createItem", (item) => {
  if (!isPsiGaugeFeature(item) || !game.combat?.started) return;
  const combatant = game.combat.combatants?.find((entry) => entry.actor?.uuid === item.actor?.uuid);
  if (!combatant) return;
  initializeCombatant(combatant, game.combat).catch((error) => warn("create-feature", error));
});

Hooks.on("updateItem", (item) => {
  if (!isPsiGaugeFeatureDocument(item)) return;
  if (!game.combat?.started || !item.actor) return;
  if (item.system?.enabled === false) {
    removeGaugeEffects(item.actor).catch((error) => warn("unbind-feature", error));
    return;
  }
  const combatant = game.combat.combatants?.find((entry) => entry.actor?.uuid === item.actor.uuid);
  if (combatant) initializeCombatant(combatant, game.combat).catch((error) => warn("update-feature", error));
});

Hooks.on("deleteItem", (item) => {
  if (!isPsiGaugeFeatureDocument(item) || !item.actor) return;
  removeGaugeEffects(item.actor).catch((error) => warn("delete-feature", error));
});

Hooks.on("preDeleteCombat", (encounter) => {
  if (encounter?.id) closingEncounters.add(encounter.id);
});

Hooks.on("deleteCombat", (encounter) => {
  window.setTimeout(() => closingEncounters.delete(encounter?.id), 1000);
});

function registerSettings() {
  game.settings.register(MODULE_ID, SETTINGS.enabled, {
    name: "PTR_PSI.Settings.Enabled.Name",
    hint: "PTR_PSI.Settings.Enabled.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, SETTINGS.endTurnPrompt, {
    name: "PTR_PSI.Settings.EndTurn.Name",
    hint: "PTR_PSI.Settings.EndTurn.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MODULE_ID, SETTINGS.tempHp, {
    name: "PTR_PSI.Settings.TempHP.Name",
    hint: "PTR_PSI.Settings.TempHP.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });
}

function registerRuleElement() {
  const RuleElements = CONFIG.PTU?.rule?.elements;
  if (!RuleElements?.custom || RuleElements.custom[RULE_KEY]) return;

  const BaseRuleElement = Object.getPrototypeOf(RuleElements.builtin?.RollOption);
  if (!BaseRuleElement?.defineSchema) return;

  class PsiGaugeRuleElement extends BaseRuleElement {
    constructor(source, item, options) {
      super({ priority: 1, ...source }, item, options);
    }

    static defineSchema() {
      const { fields } = foundry.data;
      return {
        ...super.defineSchema(),
        name: new fields.StringField({ required: false, nullable: false, blank: false, initial: "PSI" }),
        min: new fields.NumberField({ required: false, nullable: false, integer: true, initial: 0 }),
        max: new fields.NumberField({ required: false, nullable: false, integer: true, initial: 200 }),
        value: new fields.NumberField({ required: false, nullable: false, integer: true, initial: 0 }),
        promptEndTurn: new fields.BooleanField({ required: false, nullable: false, initial: true })
      };
    }

    preCreate({ itemSource, ruleSource }) {
      if (itemSource?.type !== "effect") return;
      const rule = normalizeRule(ruleSource ?? this.data);
      const state = normalizeState({}, rule, itemSource.name);
      foundry.utils.setProperty(itemSource, `flags.${MODULE_ID}.${FLAGS.gauge}`, state);
    }

    onApplyActiveEffects() {
      if (this.item?.type !== "effect" || !this.test()) return;
      const state = applyGaugeRuntime(this.item, this.data);
      publishGaugeRollOptions(this.actor, state);
    }

    beforePrepareData() {
      if (this.item?.type !== "effect" || !this.test()) return;
      const state = applyGaugeRuntime(this.item, this.data);
      publishGaugeRollOptions(this.actor, state);
      registerPsychicOverflowApplyEffect(this.actor, this.item, state);
    }

    async beforeRollAsync(check) {
      if (
        !this.test()
        || !isPsychicMove(check?.item)
        || !check?.selectors?.includes?.("attack-roll")
      ) return;
      const state = normalizeState(
        getGaugeState(this.item) ?? {},
        normalizeRule(this.data),
        this.item.name
      );
      const tiers = getPsiTierState(this.actor, state.value);
      if (!tiers.tier160 || !Array.isArray(check?.contexts) || check[EVASION_RESTORE]) return;

      const restore = new Map();
      for (const context of check.contexts) {
        const target = context?.actor;
        if (!targetHasAffliction(target)) continue;
        const original = {};
        for (const key of ["physical", "special", "speed"]) {
          const current = Number(target.system?.evasion?.[key]);
          if (!Number.isFinite(current)) continue;
          original[key] = current;
          target.system.evasion[key] = Math.max(0, current - tiers.ignoredEvasion);
        }
        if (Object.keys(original).length) restore.set(target, original);
      }
      if (restore.size) check[EVASION_RESTORE] = restore;
    }

    async afterRollAsync(check) {
      const restore = check?.[EVASION_RESTORE];
      if (!(restore instanceof Map)) return;
      for (const [target, values] of restore) {
        for (const [key, value] of Object.entries(values)) {
          if (target.system?.evasion) target.system.evasion[key] = value;
        }
      }
      delete check[EVASION_RESTORE];
    }
  }

  RuleElements.custom[RULE_KEY] = PsiGaugeRuleElement;
}

async function registerRuleForm() {
  try {
    const forms = await import("/systems/ptu/src/module/item/sheet/rule-elements/index.js");
    if (!forms?.RULE_ELEMENT_FORMS || forms.RULE_ELEMENT_FORMS[RULE_KEY]) return;

    class PsiGaugeForm extends forms.RuleElementForm {
      get template() {
        return `modules/${MODULE_ID}/templates/item/rules/psi-gauge.hbs`;
      }

      _updateObject(rule) {
        const config = normalizeRule(rule);
        Object.assign(rule, config);
      }
    }

    forms.RULE_ELEMENT_FORMS[RULE_KEY] = PsiGaugeForm;
  } catch (error) {
    warn("rule-form", error);
  }
}

async function initializeActiveEncounters() {
  for (const encounter of game.combats ?? []) {
    if (encounter.started && !closingEncounters.has(encounter.id)) await initializeEncounter(encounter);
  }
}

async function initializeEncounter(encounter) {
  if (!isEnabled() || !encounter?.started || closingEncounters.has(encounter.id)) return;
  for (const combatant of encounter.combatants ?? []) await initializeCombatant(combatant, encounter);
}

async function initializeCombatant(combatant, encounter) {
  const actor = combatant?.actor;
  if (!actor || !hasPsiGaugeFeature(actor) || !isResponsibleUser(actor)) return null;
  return ensureGaugeEffect(actor, encounter);
}

async function handleEndTurn(combatant, encounter, userId) {
  if (!isEnabled() || !game.settings.get(MODULE_ID, SETTINGS.endTurnPrompt)) return;
  if (userId && game.user.id !== userId) return;
  if (!encounter?.started || closingEncounters.has(encounter.id)) return;

  const actor = combatant?.actor;
  if (!userId && !isResponsibleUser(actor)) return;
  if (!actor || !canModify(actor)) return;
  if (!hasPsiGaugeFeature(actor)) return;
  const effect = await ensureGaugeEffect(actor, encounter);
  if (!effect?.enabled) return;

  const rule = getGaugeRule(effect);
  if (rule?.promptEndTurn === false) return;

  const promptKey = endTurnKey(combatant, encounter);
  const state = getOrCreateState(effect);
  if (state.lastEndTurnPromptKey === promptKey) return;

  await updateGaugeState(effect, { lastEndTurnPromptKey: promptKey });
  await createGaugePrompt(actor, effect, {
    source: "end-turn",
    promptKey,
    title: `PSI Gauge — fin du tour de ${actor.name}`,
    question: true
  });
}

async function createGaugePrompt(actor, effect, options) {
  const state = getOrCreateState(effect);
  const whisper = getPrivateRecipients(actor);
  const content = options.question
    ? buildGaugeQuestionCard(actor, state, options)
    : buildGaugeCard(actor, state, options);
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    whisper,
    content,
    flags: {
      [MODULE_ID]: {
        [FLAGS.actorUuid]: actor.uuid,
        [FLAGS.effectId]: effect.id,
        [FLAGS.source]: options.source,
        [FLAGS.promptKey]: options.promptKey,
        [FLAGS.resolved]: false
      }
    }
  });
}

function buildGaugeQuestionCard(actor, state, options = {}) {
  return `<section class="ptr-psi-gauge-card">
    <h3>${escapeHtml(options.title ?? `PSI Gauge — ${actor.name}`)}</h3>
    <p><strong>PSI Gauge :</strong> ${state.value}/${state.max}</p>
    <p>Avez-vous utilisé un Move Psychic pendant ce tour&nbsp;?</p>
    <div class="ptr-psi-actions">
      <button type="button" data-psi-card-action="psychic-yes">Oui</button>
      <button type="button" data-psi-card-action="psychic-no">Non</button>
    </div>
  </section>`;
}

function buildGaugeCard(actor, state, options = {}) {
  const next = THRESHOLDS.find((threshold) => threshold.value > state.value);
  const active = THRESHOLDS.filter((threshold) => threshold.value <= state.value);
  const canGain = options.canGain !== false;
  const activeHtml = active.length
    ? `<ul class="ptr-psi-thresholds">${active.map((threshold) => `<li>${threshold.value} PSI — ${escapeHtml(threshold.label)}</li>`).join("")}</ul>`
    : "<p>Aucun palier actif.</p>";
  const nextHtml = next ? `${next.value} PSI — ${next.label}` : "Maximum atteint";
  const targetHtml = options.hitTargets?.length
    ? `<p><strong>Cibles touchées :</strong> ${options.hitTargets.map(escapeHtml).join(", ")}</p>`
    : "";
  const reminderHtml = options.reminders?.length
    ? `<div class="ptr-psi-manual"><strong>Effets contextuels à appliquer/confirmer :</strong><ul>${options.reminders.map((text) => `<li>${escapeHtml(text)}</li>`).join("")}</ul></div>`
    : "";
  const gainHtml = canGain
    ? `<div class="ptr-psi-actions">
        <button type="button" data-psi-card-action="roll" data-skill="focus">Roll Focus</button>
        <button type="button" data-psi-card-action="roll" data-skill="occultEd">Roll Occult Education</button>
        <input type="number" min="0" step="1" value="0" data-psi-card-gain aria-label="Gain de PSI">
        <button type="button" data-psi-card-action="manual">Ajouter ce gain</button>
      </div>`
    : "<p><em>Le gain après Psychic Attack a déjà été utilisé pendant ce round.</em></p>";

  return `<section class="ptr-psi-gauge-card">
    <h3>${escapeHtml(options.title ?? `PSI Gauge — ${actor.name}`)}</h3>
    <p><strong>PSI Gauge :</strong> ${state.value}/${state.max} — <strong>prochain palier :</strong> ${escapeHtml(nextHtml)}</p>
    ${targetHtml}
    ${activeHtml}
    ${reminderHtml}
    ${gainHtml}
  </section>`;
}

function activateGaugeCard(message, html) {
  const root = unwrapHtml(html);
  const card = root?.querySelector?.(".ptr-psi-gauge-card");
  if (!card || message.getFlag(MODULE_ID, FLAGS.resolved)) return;

  for (const button of card.querySelectorAll("[data-psi-card-action]")) {
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      const actionKey = `${message.id}:${button.dataset.psiCardAction}`;
      if (pendingActions.has(actionKey)) return;
      pendingActions.add(actionKey);
      disableCard(card, true);

      try {
        const actor = await fromUuid(message.getFlag(MODULE_ID, FLAGS.actorUuid));
        const effect = actor?.items?.get(message.getFlag(MODULE_ID, FLAGS.effectId));
        if (!actor || !effect || !canModify(actor)) throw new Error("Actor or PSI Gauge Effect unavailable.");

        const source = message.getFlag(MODULE_ID, FLAGS.source);
        const promptKey = message.getFlag(MODULE_ID, FLAGS.promptKey);
        const action = button.dataset.psiCardAction;

        if (action === "psychic-no") {
          await message.update({
            content: `<section class="ptr-psi-gauge-card"><h3>PSI Gauge — ${escapeHtml(actor.name)}</h3><p>Aucun Move Psychic déclaré : aucun PSI gagné.</p></section>`,
            [`flags.${MODULE_ID}.${FLAGS.resolved}`]: true
          });
          return;
        }

        if (action === "psychic-yes") {
          await message.update({
            content: buildGaugeCard(actor, getOrCreateState(effect), {
              source,
              promptKey,
              title: `PSI Gauge — choisissez le gain de ${actor.name}`
            })
          });
          return;
        }

        if (!["roll", "manual"].includes(action)) return;
        let gain;
        if (action === "roll") {
          gain = await rollGaugeSkill(actor, button.dataset.skill);
          if (gain === null) return;
        } else {
          gain = positiveInteger(card.querySelector("[data-psi-card-gain]")?.value);
        }

        if (gain <= 0) {
          ui.notifications.warn("PSI Gauge | Le gain doit être supérieur à 0.");
          return;
        }

        const result = await addGauge(effect, gain, { source, promptKey });
        await resolveGaugeCard(message, actor, result);
      } catch (error) {
        warn("card-action", error);
        ui.notifications.error(`PSI Gauge | ${error.message}`);
      } finally {
        pendingActions.delete(actionKey);
        disableCard(card, false);
      }
    });
  }
}

async function rollGaugeSkill(actor, skill) {
  const roll = actor.attributes?.skills?.[skill]?.roll;
  if (typeof roll !== "function") throw new Error(`Skill ${skill} is not available on ${actor.name}.`);
  const result = await roll.call(actor.attributes.skills[skill]);
  if (!result) return null;
  const total = Number(result.rolls?.[0]?.total);
  if (!Number.isFinite(total)) throw new Error("Unable to read the skill-check total.");
  return Math.max(0, Math.trunc(total));
}

async function addGauge(effect, rawGain, context = {}) {
  const gain = positiveInteger(rawGain);
  if (!gain) throw new Error("PSI gain must be a positive integer.");

  const state = getOrCreateState(effect);
  const calculation = computePsiGain({ previous: state.value, gain, maximum: state.max });
  const { previous, current } = calculation;
  const tempHpGain = calculation.temporaryHpGain;
  const crossed = THRESHOLDS.filter((threshold) => threshold.value > previous && threshold.value <= current);
  const updates = { value: current };
  await updateGaugeState(effect, updates);

  let tempHpApplied = 0;
  if (tempHpGain > 0 && game.settings.get(MODULE_ID, SETTINGS.tempHp)) {
    tempHpApplied = await applyTemporaryHp(effect.actor, tempHpGain);
  }

  return {
    previous,
    current,
    gain,
    addedPsi: calculation.addedPsi,
    // Conservé pour les macros créées avant la migration PK -> PSI.
    addedPk: calculation.addedPsi,
    tempHpGain,
    tempHpApplied,
    crossed
  };
}

async function applyTemporaryHp(actor, amount) {
  const current = Number(actor.system?.tempHp?.value ?? 0);
  const next = Math.max(current, Math.max(0, Math.trunc(amount)));
  if (next === current) return 0;
  await actor.update({
    "system.tempHp.value": next,
    "system.tempHp.max": Math.max(Number(actor.system?.tempHp?.max ?? 0), next),
    "system.tempHp.source": MODULE_ID
  });
  return next - current;
}

async function resolveGaugeCard(message, actor, result) {
  const crossed = result.crossed.length
    ? `<p><strong>Nouveaux paliers :</strong> ${result.crossed.map((threshold) => `${threshold.value} — ${escapeHtml(threshold.label)}`).join(", ")}</p>`
    : "";
  const temp = result.tempHpGain > 0
    ? `<p><strong>Temporary HP :</strong> ${result.tempHpGain} proposés, ${result.tempHpApplied} effectivement ajoutés.</p>`
    : "";
  const content = `<section class="ptr-psi-gauge-card">
    <h3>PSI Gauge — ${escapeHtml(actor.name)}</h3>
    <p><strong>Gain confirmé :</strong> ${result.gain}</p>
    <p><strong>PSI Gauge :</strong> ${result.previous} → ${result.current}/${getOrCreateState(getGaugeEffect(actor)).max}</p>
    ${crossed}${temp}
  </section>`;
  await message.update({ content, [`flags.${MODULE_ID}.${FLAGS.resolved}`]: true });
}

function registerSheetHooks() {
  for (const hook of ["renderActorSheet", "renderPTUActorSheet", "renderPTUCharacterSheet", "renderPTUPokemonSheet"]) {
    Hooks.on(hook, (app, html) => window.setTimeout(() => injectGaugeControl(app, html), 0));
  }
}

function injectGaugeControl(app, html) {
  if (!isEnabled()) return;
  const root = unwrapHtml(html) ?? unwrapHtml(app?.element);
  const actor = app?.actor ?? app?.document ?? app?.object;
  if (!root || actor?.documentName !== "Actor") return;
  const effect = getGaugeEffect(actor);
  if (!effect) return;

  const state = applyGaugeRuntime(effect, getGaugeRule(effect));
  const row = root.querySelector(`li.effect-item[data-item-id="${escapeCss(effect.id)}"], li.item.effect-item[data-item-id="${escapeCss(effect.id)}"]`);
  if (!row) return;

  const name = row.querySelector(".item-name h4");
  if (name) name.textContent = formatEffectName(state);

  const existing = row.querySelector(".ptr-psi-gauge-control");
  const controls = buildGaugeControl(state, effect.id);
  if (existing) {
    existing.outerHTML = controls;
    return;
  }

  const itemControls = row.querySelector(".item-info .item-controls");
  if (itemControls) itemControls.insertAdjacentHTML("beforebegin", controls);
  else row.querySelector(".item-info")?.insertAdjacentHTML("beforeend", controls);
}

function buildGaugeControl(state, effectId) {
  return `<div class="ptr-psi-gauge-control" data-effect-id="${escapeHtml(effectId)}">
    <button type="button" data-psi-sheet-action="adjust" data-delta="-10" title="-10 PSI">−</button>
    <input type="number" min="${state.min}" max="${state.max}" step="1" value="${state.value}" data-psi-current title="PSI actuels">
    <span>/ ${state.max} PSI</span>
    <button type="button" data-psi-sheet-action="adjust" data-delta="10" title="+10 PSI">+</button>
    <input type="number" min="0" step="1" value="0" data-psi-gain title="Gain à ajouter">
    <button type="button" data-psi-sheet-action="gain">Ajouter</button>
  </div>`;
}

function registerSheetListeners() {
  document.addEventListener("click", async (event) => {
    const button = event.target?.closest?.("[data-psi-sheet-action]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();

    try {
      const { effect, control } = gaugeEffectFromControl(button);
      if (!effect || !canModify(effect.actor)) return;
      const action = button.dataset.psiSheetAction;
      if (action === "adjust") {
        const state = getOrCreateState(effect);
        await setGauge(effect, state.value + Number(button.dataset.delta ?? 0));
      } else if (action === "gain") {
        const gain = positiveInteger(control?.querySelector("[data-psi-gain]")?.value);
        if (!gain) return ui.notifications.warn("PSI Gauge | Le gain doit être supérieur à 0.");
        await addGauge(effect, gain, { source: "sheet" });
      }
      effect.actor?.sheet?.render(false);
    } catch (error) {
      warn("sheet-click", error);
    }
  }, true);

  document.addEventListener("change", async (event) => {
    const input = event.target?.closest?.("[data-psi-current]");
    if (!input) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      const { effect } = gaugeEffectFromControl(input);
      if (!effect || !canModify(effect.actor)) return;
      await setGauge(effect, input.value);
      effect.actor?.sheet?.render(false);
    } catch (error) {
      warn("sheet-change", error);
    }
  }, true);
}

function gaugeEffectFromControl(element) {
  const control = element.closest(".ptr-psi-gauge-control");
  const root = element.closest(".app.sheet.actor, .window-app.sheet.actor, .ptu.sheet.actor");
  const appId = root?.dataset?.appid ?? root?.closest?.("[data-appid]")?.dataset?.appid;
  const app = appId ? ui.windows?.[appId] : null;
  const actor = app?.actor ?? app?.document ?? app?.object;
  return { control, effect: actor?.items?.get?.(control?.dataset?.effectId) ?? null };
}

function normalizeRule(source = {}) {
  const min = integer(source.min, 0);
  const max = Math.max(min, integer(source.max, 200));
  return {
    name: String(source.name ?? "PSI").trim() || "PSI",
    min,
    max,
    value: clamp(integer(source.value, min), min, max),
    promptEndTurn: source.promptEndTurn !== false
  };
}

function normalizeState(source = {}, rule = {}, itemName = "Effect: Psi Gauge [UDT]") {
  const config = normalizeRule(rule);
  return {
    baseName: stripMeterSuffix(source.baseName ?? itemName),
    name: config.name,
    min: config.min,
    max: config.max,
    value: clamp(integer(source.value, config.value), config.min, config.max),
    encounterId: source.encounterId ?? null,
    lastEndTurnPromptKey: source.lastEndTurnPromptKey ?? null
  };
}

function getGaugeRule(effect) {
  return (effect?.system?.rules ?? []).find((rule) => rule?.key === RULE_KEY) ?? null;
}

function getGaugeEffect(actor) {
  return getGaugeEffects(actor)[0] ?? null;
}

function getGaugeEffects(actor) {
  return actor?.items?.filter?.((item) => isPsiGaugeEffect(item)) ?? [];
}

function isPsiGaugeFeatureDocument(item) {
  if (item?.type !== "feat") return false;
  const identifier = item.getFlag?.(MODULE_ID, FLAGS.identifier)
    ?? foundry.utils.getProperty(item, `flags.${MODULE_ID}.${FLAGS.identifier}`);
  return [FEATURE_IDENTIFIER, LEGACY_FEATURE_IDENTIFIER].includes(identifier)
    || item.slug === FEATURE_SLUG
    || item.system?.slug === FEATURE_SLUG
    || [FEATURE_UUID, LEGACY_FEATURE_UUID].includes(getSourceId(item));
}

function isPsiGaugeFeature(item) {
  return isPsiGaugeFeatureDocument(item) && item.system?.enabled !== false;
}

function isPsiGaugeEffect(item) {
  if (item?.type !== "effect") return false;
  const identifier = item.getFlag?.(MODULE_ID, FLAGS.identifier)
    ?? foundry.utils.getProperty(item, `flags.${MODULE_ID}.${FLAGS.identifier}`);
  return [EFFECT_IDENTIFIER, LEGACY_EFFECT_IDENTIFIER].includes(identifier)
    || [EFFECT_IDENTIFIER, LEGACY_EFFECT_IDENTIFIER].includes(item.system?.slug)
    || getSourceId(item) === EFFECT_UUID
    || Boolean(getGaugeRule(item));
}

function hasPsiGaugeFeature(actor) {
  return Boolean(actor?.items?.some?.((item) => isPsiGaugeFeature(item)));
}

async function ensureGaugeEffect(actor, encounter) {
  if (!actor || !encounter?.started || closingEncounters.has(encounter.id)) return null;
  const encounterId = encounter.uuid ?? encounter.id;
  const effects = getGaugeEffects(actor);
  let effect = effects[0] ?? null;
  if (effects.length > 1 && canModify(actor)) {
    await actor.deleteEmbeddedDocuments("Item", effects.slice(1).map((item) => item.id), {
      [MODULE_ID]: { reason: "deduplicate-controller" }
    });
  }

  if (effect) {
    effect = await synchronizeGaugeEffect(effect);
    const state = getOrCreateState(effect);
    if (state.encounterId !== encounterId) {
      const resetState = normalizeState({ encounterId }, getGaugeRule(effect), effect._source?.name ?? effect.name);
      await effect.update({
        "system.duration.value": -1,
        "system.duration.unit": "encounter",
        "system.duration.expiry": null,
        [`flags.${MODULE_ID}.${FLAGS.identifier}`]: EFFECT_IDENTIFIER,
        [`flags.${MODULE_ID}.automationVersion`]: AUTOMATION_VERSION,
        [`flags.${MODULE_ID}.${FLAGS.gauge}`]: resetState
      }, { render: false, [MODULE_ID]: { reason: "encounter-start" } });
    }
    return effect;
  }

  const feature = actor.items?.find?.((item) => isPsiGaugeFeature(item));
  if (!feature || !canModify(actor)) return null;
  const template = await fromUuid(EFFECT_UUID);
  if (!template || template.type !== "effect") {
    throw new Error(`PSI Gauge controller not found at ${EFFECT_UUID}.`);
  }

  const source = template.toObject();
  delete source._id;
  source.folder = null;
  source.system.duration = { value: -1, unit: "encounter", expiry: null };
  source.system.origin = feature.uuid;
  source.flags ??= {};
  source.flags.core ??= {};
  source.flags.core.sourceId = EFFECT_UUID;
  source.flags[MODULE_ID] ??= {};
  source.flags[MODULE_ID][FLAGS.identifier] = EFFECT_IDENTIFIER;
  source.flags[MODULE_ID].automationVersion = AUTOMATION_VERSION;
  source.flags[MODULE_ID][FLAGS.gauge] = normalizeState(
    { encounterId },
    getGaugeRule(source),
    source.name
  );

  [effect] = await actor.createEmbeddedDocuments("Item", [source], {
    [MODULE_ID]: { reason: "encounter-start" }
  });
  return effect ?? null;
}

async function synchronizeGaugeEffect(effect) {
  if (!effect?.actor || !canModify(effect.actor)) return effect ?? null;
  const version = Number(effect.getFlag?.(MODULE_ID, "automationVersion") ?? 0);
  const identifier = effect.getFlag?.(MODULE_ID, FLAGS.identifier)
    ?? foundry.utils.getProperty(effect, `flags.${MODULE_ID}.${FLAGS.identifier}`);
  if (version === AUTOMATION_VERSION && identifier === EFFECT_IDENTIFIER) return effect;
  const template = await fromUuid(EFFECT_UUID);
  if (!template || template.type !== "effect") return effect;
  await effect.update({
    name: template.name,
    "system.effect": template.system.effect,
    "system.snippet": template.system.snippet,
    "system.rules": foundry.utils.deepClone(template.system.rules),
    "system.slug": template.system.slug,
    [`flags.${MODULE_ID}.${FLAGS.identifier}`]: EFFECT_IDENTIFIER,
    [`flags.${MODULE_ID}.automationVersion`]: AUTOMATION_VERSION,
  }, { render: false, [MODULE_ID]: { reason: "controller-migration" } });
  return effect;
}

async function removeGaugeEffects(actor) {
  if (!actor || !canModify(actor)) return;
  const ids = getGaugeEffects(actor).map((item) => item.id);
  if (ids.length) await actor.deleteEmbeddedDocuments("Item", ids, {
    [MODULE_ID]: { reason: "psi-gauge-unbound" }
  });
}

function getGaugeState(effect) {
  return effect?.getFlag?.(MODULE_ID, FLAGS.gauge)
    ?? foundry.utils.getProperty(effect, `flags.${MODULE_ID}.${FLAGS.gauge}`)
    ?? effect?.getFlag?.(LEGACY_MODULE_ID, FLAGS.gauge)
    ?? foundry.utils.getProperty(effect, `flags.${LEGACY_MODULE_ID}.${FLAGS.gauge}`)
    ?? null;
}

function getOrCreateState(effect) {
  return normalizeState(getGaugeState(effect) ?? {}, getGaugeRule(effect) ?? {}, effect?._source?.name ?? effect?.name);
}

function applyGaugeRuntime(effect, rule) {
  const state = normalizeState(getGaugeState(effect) ?? {}, rule ?? {}, effect?._source?.name ?? effect?.name);
  effect.flags ??= {};
  effect.flags[MODULE_ID] ??= {};
  effect.flags[MODULE_ID][FLAGS.gauge] = state;
  effect.name = formatEffectName(state);
  return state;
}

async function updateGaugeState(effect, changes = {}) {
  const state = { ...getOrCreateState(effect), ...changes };
  state.value = clamp(integer(state.value, 0), state.min, state.max);
  await effect.setFlag(MODULE_ID, FLAGS.gauge, state);
  if (Object.hasOwn(changes, "value")) {
    await synchronizePsychicOverflowPenalties(effect.actor, state.value);
  }
  return state;
}

async function setGauge(effect, value) {
  const state = getOrCreateState(effect);
  const next = clamp(integer(value, state.value), state.min, state.max);
  await updateGaugeState(effect, { value: next });
  return next;
}

function publishGaugeRollOptions(actor, state) {
  if (!actor?.rollOptions?.all) return;
  actor.rollOptions.all["self:psi-gauge"] = true;
  actor.rollOptions.all[`self:psi-gauge:psi:${state.value}`] = state.value || true;
  // Alias historique pour les prédicats de la première version.
  actor.rollOptions.all[`self:psi-gauge:pk:${state.value}`] = state.value || true;
  for (const threshold of THRESHOLDS) {
    const option = `self:psi-gauge:${threshold.value}`;
    if (state.value >= threshold.value) actor.rollOptions.all[option] = true;
    else delete actor.rollOptions.all[option];
  }
}

function getPsiTierState(actor, psi) {
  return computePsiTierState({
    psi,
    focusRank: actor?.system?.skills?.focus?.value?.total ?? 0,
    occultEducationRank: actor?.system?.skills?.occultEd?.value?.total ?? 0,
  });
}

function registerPsychicOverflowApplyEffect(actor, gaugeEffect, state) {
  if (!actor?.synthetics?.applyEffects || state.value < 120) return;

  const construct = async (options = {}) => {
    const move = options.resolvables?.move;
    if (!isPsychicMove(move)) return null;

    const liveGauge = getGaugeEffect(actor) ?? gaugeEffect;
    const liveState = getPsiTierState(actor, getOrCreateState(liveGauge).value);
    if (!liveState.tier120 || liveState.saveCheckPenalty <= 0) return null;

    let template = null;
    try {
      template = await fromUuid(OVERFLOW_EFFECT_UUID);
    } catch (error) {
      warn("psychic-overflow-template", error);
      return null;
    }
    if (!template || template.type !== "effect") {
      warn("psychic-overflow-template", new Error(`Missing ${OVERFLOW_EFFECT_UUID}.`));
      return null;
    }

    const penalty = liveState.saveCheckPenalty;
    const source = template.toObject();
    delete source._id;
    source.folder = null;
    source.name = `Effect: Psychic Overflow Debuff (-${penalty})`;
    source.system.origin = gaugeEffect.uuid;
    source.system.effect = `Psychic Overflow:\nSave Checks directly related to ${move.name} or one of its effects suffer a -${penalty} penalty. Applied by ${actor.name}.`;
    source.system.duration = { value: -1, unit: "encounter", expiry: null };
    source.system.badge = null;
    source.flags ??= {};
    source.flags.core ??= {};
    source.flags.core.sourceId = OVERFLOW_EFFECT_UUID;
    source.flags[MODULE_ID] ??= {};
    source.flags[MODULE_ID].identifier = OVERFLOW_EFFECT_IDENTIFIER;
    source.flags[MODULE_ID].automationVersion = AUTOMATION_VERSION;
    source.flags[MODULE_ID].psiOverflow = {
      sourceActorUuid: actor.uuid,
      sourceItemUuid: move.uuid,
      sourceItemSlug: move.slug ?? move.system?.slug ?? null,
      sourceItemName: move.name,
      penalty,
      encounterId: game.combat?.uuid ?? game.combat?.id ?? null,
    };
    Object.defineProperty(source, "slug", {
      value: source.system.slug,
      enumerable: false,
      configurable: true,
    });
    return source;
  };

  for (const selector of ["psychic-apply-effects", "psychic-damage-received"]) {
    const synthetics = (actor.synthetics.applyEffects[selector] ??= { target: [], origin: [] });
    synthetics.target.push(construct);
  }
}

function targetHasAffliction(actor) {
  return Boolean(actor?.items?.some?.((item) => item.type === "condition" && item.active !== false));
}

function isPsychicMove(move) {
  return Boolean(move?.type === "move" && String(move.system?.type).toLowerCase() === "psychic");
}

function isPsychicDamagingMove(move) {
  if (!isPsychicMove(move)) return false;
  if (typeof move.isDamaging === "boolean") return move.isDamaging;
  const db = String(move.system?.damageBase ?? "").trim();
  return Boolean(db && db !== "--");
}

async function installSystemPatches() {
  const [{ StatisticCheck }, { PTUModifier }] = await Promise.all([
    import("/systems/ptu/src/module/system/statistic/index.js"),
    import("/systems/ptu/src/module/actor/modifiers.js"),
  ]);
  patchSaveChecks(StatisticCheck, PTUModifier);

  const classes = new Set(
    Object.values(CONFIG.PTU?.Actor?.documentClasses ?? {}).filter(Boolean)
  );
  if (!classes.size && CONFIG.PTU?.Actor?.documentClass) classes.add(CONFIG.PTU.Actor.documentClass);
  for (const ActorClass of classes) {
    patchCreateEmbeddedItems(ActorClass);
    patchApplyDamage(ActorClass);
  }
}

function patchSaveChecks(StatisticCheck, PTUModifier) {
  const original = StatisticCheck?.prototype?.roll;
  if (!(original instanceof Function) || original[PATCH_MARKER]) return;

  const patched = async function psiOverflowSaveCheck(args = {}) {
    if (this.type !== "save-check") return original.call(this, args);
    const actor = this.parent?.actor;
    const slugOption = this.extraRollOptions?.find?.((option) => option.startsWith("condition:save:"));
    const conditionSlug = slugOption?.replace("condition:save:", "") ?? null;
    if (!actor || !conditionSlug) return original.call(this, args);

    const relatedSources = actor.items
      .filter((item) => (
        ["condition", "effect"].includes(item.type)
        && (item.slug === conditionSlug || item.system?.slug === conditionSlug)
      ))
      .flatMap((item) => foundry.utils.getProperty(item, `flags.${MODULE_ID}.psiOverflowRelated`) ?? []);
    if (!relatedSources.length) return original.call(this, args);

    const penalties = getPsychicOverflowEffects(actor)
      .map((effect) => getPsiOverflowFlag(effect))
      .filter((flag) => relatedSources.some((source) => (
        source.sourceActorUuid === flag?.sourceActorUuid
        && source.sourceItemUuid === flag?.sourceItemUuid
      )))
      .map((flag) => {
        const sourceActor = flag?.sourceActorUuid ? fromUuidSync(flag.sourceActorUuid) : null;
        if (!sourceActor) return Number(flag?.penalty) || 0;
        const sourceGauge = getGaugeEffect(sourceActor);
        if (!sourceGauge) return 0;
        return getPsiTierState(sourceActor, getOrCreateState(sourceGauge).value).saveCheckPenalty;
      });
    const penalty = Math.max(0, ...penalties);
    if (!penalty) return original.call(this, args);

    const modifier = new PTUModifier({
      slug: "psi-gauge-psychic-overflow",
      label: "PSI Gauge — Psychic Overflow",
      modifier: -penalty,
    });
    return original.call(this, {
      ...args,
      modifiers: [...(args.modifiers ?? []), modifier],
    });
  };
  patched[PATCH_MARKER] = true;
  StatisticCheck.prototype.roll = patched;
}

function patchCreateEmbeddedItems(ActorClass) {
  const original = ActorClass?.prototype?.createEmbeddedDocuments;
  if (!(original instanceof Function) || original[CREATE_ITEMS_PATCH_MARKER]) return;

  const patched = async function psiGaugeCreateEmbeddedDocuments(embeddedName, documents = [], context = {}) {
    if (embeddedName !== "Item" || !Array.isArray(documents) || documents.length === 0) {
      return original.call(this, embeddedName, documents, context);
    }

    const sources = documents.map((source) => foundry.utils.deepClone(source));
    const overflowSources = sources
      .filter((source) => isPsychicOverflowSource(source))
      .map((source) => getPsiOverflowFlag(source))
      .filter((flag) => flag?.sourceActorUuid && flag?.sourceItemUuid);

    if (overflowSources.length) {
      for (const source of sources) {
        if (!["condition", "effect"].includes(source?.type) || isPsychicOverflowSource(source)) continue;
        const related = foundry.utils.getProperty(source, `flags.${MODULE_ID}.psiOverflowRelated`) ?? [];
        for (const overflow of overflowSources) {
          if (related.some((entry) => (
            entry.sourceActorUuid === overflow.sourceActorUuid
            && entry.sourceItemUuid === overflow.sourceItemUuid
          ))) continue;
          related.push({
            sourceActorUuid: overflow.sourceActorUuid,
            sourceItemUuid: overflow.sourceItemUuid,
          });
        }
        foundry.utils.setProperty(source, `flags.${MODULE_ID}.psiOverflowRelated`, related);

        if (source.type === "condition") {
          const sourceSlug = source.system?.slug;
          const existing = this.items?.find?.((item) => (
            item.type === "condition"
            && sourceSlug
            && (item.slug === sourceSlug || item.system?.slug === sourceSlug)
          ));
          if (existing) {
            const existingRelated = foundry.utils.deepClone(
              foundry.utils.getProperty(existing, `flags.${MODULE_ID}.psiOverflowRelated`) ?? []
            );
            for (const relation of related) {
              if (existingRelated.some((entry) => (
                entry.sourceActorUuid === relation.sourceActorUuid
                && entry.sourceItemUuid === relation.sourceItemUuid
              ))) continue;
              existingRelated.push(relation);
            }
            await existing.update({
              [`flags.${MODULE_ID}.psiOverflowRelated`]: existingRelated,
            }, { render: false, [MODULE_ID]: { reason: "psychic-overflow-related-condition" } });
          }
        }
      }
    }

    return original.call(this, embeddedName, sources, context);
  };
  patched[CREATE_ITEMS_PATCH_MARKER] = true;
  ActorClass.prototype.createEmbeddedDocuments = patched;
}

function patchApplyDamage(ActorClass) {
  const original = ActorClass?.prototype?.applyDamage;
  if (!(original instanceof Function) || original[PATCH_MARKER]) return;

  const patched = async function psiGaugeApplyDamage(params = {}) {
    const sourceActor = params.item?.actor;
    const sourceEffect = getGaugeEffect(sourceActor);
    const isPsychicRoll = (
      isPsychicDamagingMove(params.item)
      && params.damage
      && typeof params.damage === "object"
      && sourceEffect
    );
    if (!isPsychicRoll) return original.call(this, params);

    const tiers = getPsiTierState(sourceActor, getOrCreateState(sourceEffect).value);
    let resistanceEffect = null;
    let resistanceProvider = null;
    const currentPsychicEffectiveness = Number(this.iwr?.getRealValue?.("psychic") ?? 1);
    if (
      tiers.reducePsychicResistance
      && reducePsychicResistance(currentPsychicEffectiveness) !== currentPsychicEffectiveness
    ) {
      try {
        resistanceEffect = await createResistanceBreakEffect(this, sourceEffect, sourceActor, params.item);
      } catch (error) {
        warn("transcendent-esper-create", error);
      }
      const effectivenessWithEffect = Number(this.iwr?.getRealValue?.("psychic") ?? currentPsychicEffectiveness);
      if (
        effectivenessWithEffect === currentPsychicEffectiveness
        && globalThis.IWR?.WeaknessData
        && Array.isArray(this.synthetics?.effectiveness)
      ) {
        resistanceProvider = () => new globalThis.IWR.WeaknessData({
          type: "psychic",
          value: 2,
          source: resistanceEffect?.uuid ?? sourceEffect.uuid,
        });
        this.synthetics.effectiveness.push(resistanceProvider);
      }
    }

    let applied;
    try {
      applied = await original.call(this, params);
    } finally {
      if (resistanceProvider) {
        const index = this.synthetics.effectiveness.indexOf(resistanceProvider);
        if (index >= 0) this.synthetics.effectiveness.splice(index, 1);
      }
      if (resistanceEffect?.parent) {
        try {
          await resistanceEffect.parent.deleteEmbeddedDocuments("Item", [resistanceEffect.id], {
            render: false,
            [MODULE_ID]: { reason: "transcendent-esper-resolved" },
          });
        } catch (error) {
          warn("transcendent-esper-cleanup", error);
        }
      }
    }

    if (Number(applied) > 0 && tiers.mindRendHpLoss > 0) {
      await applyMindRendHpLoss(this, tiers.mindRendHpLoss, sourceActor, params.item);
    }

    return applied;
  };
  patched[PATCH_MARKER] = true;
  ActorClass.prototype.applyDamage = patched;
}

function getPsiOverflowFlag(itemOrSource) {
  return itemOrSource?.getFlag?.(MODULE_ID, "psiOverflow")
    ?? foundry.utils.getProperty(itemOrSource, `flags.${MODULE_ID}.psiOverflow`)
    ?? null;
}

function isPsychicOverflowSource(itemOrSource) {
  const identifier = itemOrSource?.getFlag?.(MODULE_ID, FLAGS.identifier)
    ?? foundry.utils.getProperty(itemOrSource, `flags.${MODULE_ID}.${FLAGS.identifier}`);
  return identifier === OVERFLOW_EFFECT_IDENTIFIER
    || itemOrSource?.system?.slug === OVERFLOW_EFFECT_IDENTIFIER
    || getSourceId(itemOrSource) === OVERFLOW_EFFECT_UUID;
}

function isPsychicOverflowEffect(item) {
  return item?.type === "effect" && isPsychicOverflowSource(item);
}

function getPsychicOverflowEffects(actor) {
  return actor?.items?.filter?.((item) => isPsychicOverflowEffect(item)) ?? [];
}

async function refreshPsychicOverflowEffect(existing, incoming) {
  const incomingFlag = getPsiOverflowFlag(incoming);
  const currentFlag = getPsiOverflowFlag(existing);
  if (!incomingFlag || Number(incomingFlag.penalty) < Number(currentFlag?.penalty ?? 0)) return existing;
  await existing.update({
    name: incoming.name,
    "system.effect": incoming.system?.effect,
    "system.duration": foundry.utils.deepClone(incoming.system?.duration),
    [`flags.${MODULE_ID}.psiOverflow`]: foundry.utils.deepClone(incomingFlag),
    [`flags.${MODULE_ID}.automationVersion`]: AUTOMATION_VERSION,
  }, { render: false, [MODULE_ID]: { reason: "psychic-overflow-refresh" } });
  return existing;
}

async function synchronizePsychicOverflowPenalties(sourceActor, psi) {
  if (!sourceActor || !game.actors?.contents) return;
  const penalty = getPsiTierState(sourceActor, psi).saveCheckPenalty;
  for (const target of game.actors.contents) {
    if (!canModify(target)) continue;
    const matching = getPsychicOverflowEffects(target).filter((effect) => (
      getPsiOverflowFlag(effect)?.sourceActorUuid === sourceActor.uuid
    ));
    if (!matching.length) continue;

    if (!penalty) {
      await target.deleteEmbeddedDocuments("Item", matching.map((effect) => effect.id), {
        render: false,
        [MODULE_ID]: { reason: "psychic-overflow-inactive" },
      });
      continue;
    }

    for (const effect of matching) {
      const flag = foundry.utils.deepClone(getPsiOverflowFlag(effect));
      if (!flag || Number(flag.penalty) === penalty) continue;
      flag.penalty = penalty;
      await effect.update({
        name: `Effect: Psychic Overflow Debuff (-${penalty})`,
        "system.effect": `Psychic Overflow:\nSave Checks directly related to ${flag.sourceItemName ?? "the source Psychic Move"} or one of its effects suffer a -${penalty} penalty. Applied by ${sourceActor.name}.`,
        [`flags.${MODULE_ID}.psiOverflow`]: flag,
        [`flags.${MODULE_ID}.automationVersion`]: AUTOMATION_VERSION,
      }, { render: false, [MODULE_ID]: { reason: "psychic-overflow-tier-change" } });
    }
  }
}

async function createResistanceBreakEffect(target, gaugeEffect, sourceActor, move) {
  const template = await fromUuid(RESISTANCE_BREAK_EFFECT_UUID);
  if (!template || template.type !== "effect") {
    throw new Error(`Transcendent Esper effect not found at ${RESISTANCE_BREAK_EFFECT_UUID}.`);
  }

  const source = template.toObject();
  delete source._id;
  source.folder = null;
  source.system.origin = gaugeEffect.uuid;
  source.flags ??= {};
  source.flags.core ??= {};
  source.flags.core.sourceId = RESISTANCE_BREAK_EFFECT_UUID;
  source.flags[MODULE_ID] ??= {};
  source.flags[MODULE_ID].identifier = RESISTANCE_BREAK_EFFECT_IDENTIFIER;
  source.flags[MODULE_ID].automationVersion = AUTOMATION_VERSION;
  source.flags[MODULE_ID].transcendentEsper = {
    sourceActorUuid: sourceActor?.uuid ?? null,
    sourceItemUuid: move?.uuid ?? null,
  };

  const [effect] = await target.createEmbeddedDocuments("Item", [source], {
    render: false,
    [MODULE_ID]: { reason: "transcendent-esper-damage-resolution" },
  });
  return effect ?? null;
}

async function applyMindRendHpLoss(target, amount, sourceActor, move) {
  if (!target || amount <= 0 || isImmuneToEffectHpLoss(target)) return 0;
  const delta = target.calculateHealthDelta?.(amount);
  if (!delta?.updates || !Object.keys(delta.updates).length) return 0;
  await target.update(delta.updates, {
    [MODULE_ID]: {
      skipUdtEffectRecalculation: true,
      source: "psi-gauge-mind-rend",
      sourceActorUuid: sourceActor?.uuid ?? null,
      sourceItemUuid: move?.uuid ?? null,
    },
  });
  return Number(delta.totalApplied ?? 0);
}

function isImmuneToEffectHpLoss(actor) {
  if (actor.system?.modifiers?.immuneToEffectDamage === true) return true;
  const options = ["damage", "damage:component:effect"];
  return actor.iwr?.immunities?.some?.((immunity) => immunity.test(options)) ?? false;
}

function endTurnKey(combatant, encounter) {
  return `${encounter?.uuid ?? encounter?.id ?? "combat"}:${encounter?.round ?? 0}:${encounter?.turn ?? 0}:${combatant?.id ?? "combatant"}`;
}

function getPrivateRecipients(actor) {
  const ids = new Set(ChatMessage.getWhisperRecipients("GM").map((user) => user.id));
  const ownerLevel = CONST.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  for (const user of game.users ?? []) {
    if (user.active && actor.testUserPermission?.(user, ownerLevel)) ids.add(user.id);
  }
  return Array.from(ids);
}

function canModify(actor) {
  return Boolean(game.user.isGM || actor?.isOwner);
}

function isResponsibleUser(actor) {
  if (!actor) return false;
  const ownerLevel = CONST.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  const owners = Array.from(game.users ?? [])
    .filter((user) => user.active && !user.isGM && actor.testUserPermission?.(user, ownerLevel))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (owners.length) return owners[0].id === game.user.id;
  const gms = Array.from(game.users ?? []).filter((user) => user.active && user.isGM).sort((a, b) => a.id.localeCompare(b.id));
  return gms[0]?.id === game.user.id;
}

function isEnabled() {
  return game.system.id === "ptu" && game.settings.get(MODULE_ID, SETTINGS.enabled);
}

function formatEffectName(state) {
  return `${state.baseName} (${state.value} PSI)`;
}

function stripMeterSuffix(name) {
  return String(name ?? "Effect: Psi Gauge [UDT]").replace(/\s*\(\d+\s+(?:PK|PSI)\)$/i, "");
}

function gaugeEffectFromActor(actorOrEffect) {
  if (actorOrEffect?.documentName === "Item") return actorOrEffect;
  return getGaugeEffect(actorOrEffect);
}

function getSourceId(item) {
  return item?.sourceId ?? item?.flags?.core?.sourceId ?? null;
}

function exposeApi() {
  const api = {
    get: (actor) => {
      const effect = gaugeEffectFromActor(actor);
      return effect ? getOrCreateState(effect) : null;
    },
    set: async (actor, value) => {
      const effect = gaugeEffectFromActor(actor);
      if (!effect) throw new Error("PSI Gauge Effect not found.");
      return setGauge(effect, value);
    },
    add: async (actor, value, options = {}) => {
      const effect = gaugeEffectFromActor(actor);
      if (!effect) throw new Error("PSI Gauge Effect not found.");
      return addGauge(effect, value, { source: "api", ...options });
    },
    reset: async (actor) => {
      const effect = gaugeEffectFromActor(actor);
      if (!effect) throw new Error("PSI Gauge Effect not found.");
      return updateGaugeState(effect, { value: 0, lastEndTurnPromptKey: null });
    },
    prompt: async (actor) => {
      const effect = gaugeEffectFromActor(actor);
      if (!effect) throw new Error("PSI Gauge Effect not found.");
      return createGaugePrompt(effect.actor, effect, {
        source: "api",
        promptKey: `api:${Date.now()}`,
        question: true
      });
    }
  };

  game[MODULE_API] ??= {};
  game[MODULE_API].psiGauge = api;
  game.ptrComplexEffects ??= {};
  game.ptrComplexEffects.psiGauge = api;

  const module = game.modules.get(MODULE_ID);
  if (module) {
    module.api ??= {};
    module.api.psiGauge = api;
  }
}

function unwrapHtml(html) {
  if (html?.jquery) return html[0];
  if (html instanceof HTMLElement) return html;
  if (html?.[0] instanceof HTMLElement) return html[0];
  return null;
}

function disableCard(card, disabled) {
  for (const control of card.querySelectorAll("button, input")) control.disabled = disabled;
}

function escapeHtml(value) {
  const element = document.createElement("div");
  element.textContent = String(value ?? "");
  return element.innerHTML;
}

function escapeCss(value) {
  return globalThis.CSS?.escape ? CSS.escape(String(value ?? "")) : String(value ?? "").replace(/["\\]/g, "\\$&");
}

function integer(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

function positiveInteger(value) {
  return Math.max(0, integer(value, 0));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function warn(scope, error) {
  console.warn(`${MODULE_ID} | ${scope}`, error);
}
