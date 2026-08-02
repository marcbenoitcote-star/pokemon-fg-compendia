const MODULE_ID = "pokemon-fg-compendia";
const MODULE_API = "pokemonFG";
const LEGACY_MODULE_ID = "ptr1e-complex-effects";
const RULE_KEY = "PsiGauge";
const FEATURE_SLUG = "psi-gauge";
const EFFECT_IDENTIFIER = "effect-psi-gauge";
const EFFECT_UUID = "Compendium.pokemon-fg-compendia.effects.Item.nAMjzhstG7H8nmxi";
const DialogV1 = foundry.appv1?.api?.Dialog ?? globalThis.Dialog;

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

const AWAKENING_CHOICES = [
  { value: "psychic-focus", label: "20 PK — Psychic Focus" },
  { value: "psychic-pressure", label: "40 PK — Psychic Pressure" },
  { value: "mental-guard", label: "60 PK — Mental Guard" },
  { value: "perfect-trajectory", label: "80 PK — Perfect Trajectory" }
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

Hooks.on("createItem", (item) => {
  if (!isPsiGaugeFeature(item) || !game.combat?.started) return;
  const combatant = game.combat.combatants?.find((entry) => entry.actor?.uuid === item.actor?.uuid);
  if (!combatant) return;
  initializeCombatant(combatant, game.combat).catch((error) => warn("create-feature", error));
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
        name: new fields.StringField({ required: false, nullable: false, blank: false, initial: "PK" }),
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
    }

    async beforeRollAsync(check) {
      if (!this.test() || !isPsychicDamagingMove(check?.item)) return;
      const state = getGaugeState(this.item) ?? normalizeState({}, normalizeRule(this.data), this.item.name);
      if (state.value < 160 || !Array.isArray(check?.contexts)) return;

      const ignoredEvasion = state.value >= 200 ? 2 : 1;
      for (const context of check.contexts) {
        const target = context?.actor;
        if (!targetHasAffliction(target)) continue;
        for (const key of ["physical", "special", "speed"]) {
          const current = Number(target.system?.evasion?.[key]);
          if (Number.isFinite(current)) target.system.evasion[key] = Math.max(0, current - ignoredEvasion);
        }
      }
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
    <p><strong>PK Meter :</strong> ${state.value}/${state.max}</p>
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
    ? `<ul class="ptr-psi-thresholds">${active.map((threshold) => `<li>${threshold.value} PK — ${escapeHtml(threshold.label)}</li>`).join("")}</ul>`
    : "<p>Aucun palier actif.</p>";
  const nextHtml = next ? `${next.value} PK — ${next.label}` : "Maximum atteint";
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
        <input type="number" min="0" step="1" value="0" data-psi-card-gain aria-label="PK gain">
        <button type="button" data-psi-card-action="manual">Ajouter ce gain</button>
      </div>`
    : "<p><em>Le gain après Psychic Attack a déjà été utilisé pendant ce round.</em></p>";

  return `<section class="ptr-psi-gauge-card">
    <h3>${escapeHtml(options.title ?? `PSI Gauge — ${actor.name}`)}</h3>
    <p><strong>PK Meter :</strong> ${state.value}/${state.max} — <strong>prochain palier :</strong> ${escapeHtml(nextHtml)}</p>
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
            content: `<section class="ptr-psi-gauge-card"><h3>PSI Gauge — ${escapeHtml(actor.name)}</h3><p>Aucun Move Psychic déclaré : aucun PK gagné.</p></section>`,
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
        if (result.current >= 100 && !result.awakening) await chooseAwakening(effect);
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
  if (!gain) throw new Error("PK gain must be a positive integer.");

  const state = getOrCreateState(effect);
  const previous = state.value;
  const current = previous >= state.max ? state.max : Math.min(state.max, previous + gain);
  const tempHpGain = previous >= 200 ? gain : previous >= 100 ? Math.floor(gain / 2) : 0;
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
    addedPk: current - previous,
    tempHpGain,
    tempHpApplied,
    crossed,
    awakening: getOrCreateState(effect).awakening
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
    <p><strong>PK Meter :</strong> ${result.previous} → ${result.current}/${getOrCreateState(getGaugeEffect(actor)).max}</p>
    ${crossed}${temp}
  </section>`;
  await message.update({ content, [`flags.${MODULE_ID}.${FLAGS.resolved}`]: true });
}

async function chooseAwakening(effect) {
  const state = getOrCreateState(effect);
  if (state.value < 100) return null;
  const content = `<form><div class="form-group"><label>Esper Awakening</label><select name="awakening">${AWAKENING_CHOICES.map((choice) => `<option value="${choice.value}">${escapeHtml(choice.label)}</option>`).join("")}</select></div><p>Le palier choisi sera doublé tant que la jauge reste à 100 PK ou plus.</p></form>`;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    new DialogV1({
      title: "PSI Gauge — Esper Awakening",
      content,
      buttons: {
        apply: {
          label: "Appliquer",
          callback: async (html) => {
            const value = html.find("[name=awakening]").val();
            if (!AWAKENING_CHOICES.some((choice) => choice.value === value)) return finish(null);
            await updateGaugeState(effect, { awakening: value });
            finish(value);
          }
        },
        cancel: {
          label: "Plus tard",
          callback: () => finish(null)
        }
      },
      default: "apply",
      close: () => finish(null)
    }).render(true);
  });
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
  const awakening = state.value >= 100 && !state.awakening
    ? `<button type="button" data-psi-sheet-action="awakening" title="Choisir Esper Awakening">100!</button>`
    : "";
  return `<div class="ptr-psi-gauge-control" data-effect-id="${escapeHtml(effectId)}">
    <button type="button" data-psi-sheet-action="adjust" data-delta="-10" title="-10 PK">−</button>
    <input type="number" min="${state.min}" max="${state.max}" step="1" value="${state.value}" data-psi-current title="PK actuels">
    <span>/ ${state.max} PK</span>
    <button type="button" data-psi-sheet-action="adjust" data-delta="10" title="+10 PK">+</button>
    <input type="number" min="0" step="1" value="0" data-psi-gain title="Gain à ajouter">
    <button type="button" data-psi-sheet-action="gain">Ajouter</button>
    ${awakening}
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
        const result = await addGauge(effect, gain, { source: "sheet" });
        if (result.current >= 100 && !result.awakening) await chooseAwakening(effect);
      } else if (action === "awakening") {
        await chooseAwakening(effect);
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
    name: String(source.name ?? "PK").trim() || "PK",
    min,
    max,
    value: clamp(integer(source.value, min), min, max),
    promptEndTurn: source.promptEndTurn !== false
  };
}

function normalizeState(source = {}, rule = {}, itemName = "Effect: PSI Gauge") {
  const config = normalizeRule(rule);
  return {
    baseName: stripMeterSuffix(source.baseName ?? itemName),
    name: config.name,
    min: config.min,
    max: config.max,
    value: clamp(integer(source.value, config.value), config.min, config.max),
    awakening: AWAKENING_CHOICES.some((choice) => choice.value === source.awakening) ? source.awakening : null,
    encounterId: source.encounterId ?? null,
    lastEndTurnPromptKey: source.lastEndTurnPromptKey ?? null
  };
}

function getGaugeRule(effect) {
  return (effect?.system?.rules ?? []).find((rule) => rule?.key === RULE_KEY) ?? null;
}

function getGaugeEffect(actor) {
  return actor?.items?.find?.((item) => item.type === "effect" && getGaugeRule(item)) ?? null;
}

function isPsiGaugeFeature(item) {
  if (item?.type !== "feat" || item.system?.enabled === false) return false;
  const identifier = item.getFlag?.(MODULE_ID, FLAGS.identifier)
    ?? foundry.utils.getProperty(item, `flags.${MODULE_ID}.${FLAGS.identifier}`);
  return identifier === FEATURE_SLUG || item.slug === FEATURE_SLUG || item.system?.slug === FEATURE_SLUG;
}

function hasPsiGaugeFeature(actor) {
  return Boolean(actor?.items?.some?.((item) => isPsiGaugeFeature(item)));
}

async function ensureGaugeEffect(actor, encounter) {
  if (!actor || !encounter?.started || closingEncounters.has(encounter.id)) return null;
  const encounterId = encounter.uuid ?? encounter.id;
  let effect = getGaugeEffect(actor);

  if (effect) {
    const state = getOrCreateState(effect);
    if (state.encounterId !== encounterId) {
      const resetState = normalizeState({ encounterId }, getGaugeRule(effect), effect._source?.name ?? effect.name);
      await effect.update({
        "system.duration.value": -1,
        "system.duration.unit": "encounter",
        "system.duration.expiry": null,
        [`flags.${MODULE_ID}.${FLAGS.identifier}`]: EFFECT_IDENTIFIER,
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
  source.flags[MODULE_ID] ??= {};
  source.flags[MODULE_ID][FLAGS.identifier] = EFFECT_IDENTIFIER;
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
  return state;
}

async function setGauge(effect, value) {
  const state = getOrCreateState(effect);
  const next = clamp(integer(value, state.value), state.min, state.max);
  await updateGaugeState(effect, { value: next });
  if (next >= 100 && !state.awakening) await chooseAwakening(effect);
  return next;
}

function publishGaugeRollOptions(actor, state) {
  if (!actor?.rollOptions?.all) return;
  actor.rollOptions.all["self:psi-gauge"] = true;
  actor.rollOptions.all[`self:psi-gauge:pk:${state.value}`] = state.value || true;
  for (const threshold of THRESHOLDS) {
    if (state.value >= threshold.value) actor.rollOptions.all[`self:psi-gauge:${threshold.value}`] = true;
  }
  if (state.awakening) actor.rollOptions.all[`self:psi-gauge:awakening:${state.awakening}`] = true;
}

function targetHasAffliction(actor) {
  return Boolean(actor?.items?.some?.((item) => item.type === "condition" && item.active !== false));
}

function isPsychicDamagingMove(move) {
  if (!move || move.type !== "move" || String(move.system?.type).toLowerCase() !== "psychic") return false;
  if (typeof move.isDamaging === "boolean") return move.isDamaging;
  const db = String(move.system?.damageBase ?? "").trim();
  return Boolean(db && db !== "--");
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
  return `${state.baseName} (${state.value} PK)`;
}

function stripMeterSuffix(name) {
  return String(name ?? "Effect: PSI Gauge").replace(/\s*\(\d+\s+(?:PK|PSI)\)$/i, "");
}

function gaugeEffectFromActor(actorOrEffect) {
  if (actorOrEffect?.documentName === "Item") return actorOrEffect;
  return getGaugeEffect(actorOrEffect);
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
      return updateGaugeState(effect, { value: 0, awakening: null, lastEndTurnPromptKey: null });
    },
    chooseAwakening: async (actor) => {
      const effect = gaugeEffectFromActor(actor);
      if (!effect) throw new Error("PSI Gauge Effect not found.");
      return chooseAwakening(effect);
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
