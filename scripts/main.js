const MODULE_ID = "pokemon-fg-compendia";
const RULE_KEY = "UDTClassFeatureGate";
const AUTOMATION_REVISION = "1";
const pendingActorRefreshes = new Map();

Hooks.once("setup", () => {
    if (game.system.id !== "ptu") return;
    registerClassFeatureGate();
});

Hooks.once("ready", () => {
    if (game.system.id !== "ptu") return;
    registerClassFeatureGate();
    exposeApi();
    console.log(`${MODULE_ID} | UDT Move automation ready.`);
});

Hooks.on("createItem", (item, _options, userId) => {
    if (userId !== game.user.id || !isUdtClassFeature(item)) return;
    scheduleActorRefresh(item.actor, "create-feat");
});

Hooks.on("deleteItem", (item, _options, userId) => {
    if (userId !== game.user.id || !isUdtClassFeature(item)) return;
    scheduleActorRefresh(item.actor, "delete-feat");
});

Hooks.on("updateItem", (item, changes, _options, userId) => {
    if (userId !== game.user.id || !isUdtClassFeature(item)) return;
    if (
        !foundry.utils.hasProperty(changes, "system.class") &&
        !foundry.utils.hasProperty(changes, "system.enabled") &&
        changes.name === undefined
    ) {
        return;
    }
    scheduleActorRefresh(item.actor, "update-feat");
});

Hooks.on("renderActorSheet", (application) => {
    const actor = application.actor ?? application.document;
    if (!hasClassFeatureGate(actor)) return;
    const revision = actor.getFlag?.(MODULE_ID, "udtMoveAutomationRevision");
    if (revision === AUTOMATION_REVISION) return;
    scheduleActorRefresh(actor, "actor-sheet");
});

function registerClassFeatureGate() {
    const RuleElements = CONFIG.PTU?.rule?.elements;
    if (!RuleElements?.custom || RuleElements.custom[RULE_KEY]) return;

    const BaseRuleElement = Object.getPrototypeOf(
        RuleElements.builtin?.RollOption
    );
    if (!BaseRuleElement?.defineSchema) return;

    class UDTClassFeatureGateRuleElement extends BaseRuleElement {
        constructor(source, item, options) {
            super({ priority: 1, ...source }, item, options);
        }

        static defineSchema() {
            const { fields } = foundry.data;
            return {
                ...super.defineSchema(),
                className: new fields.StringField({
                    required: true,
                    nullable: false,
                    blank: false,
                }),
                threshold: new fields.NumberField({
                    required: false,
                    nullable: false,
                    integer: true,
                    min: 1,
                    initial: 5,
                }),
                option: new fields.StringField({
                    required: true,
                    nullable: false,
                    blank: false,
                }),
            };
        }

        preCreate() {
            publishGateOption(this, { includePendingItem: true });
        }

        beforePrepareData() {
            publishGateOption(this);
        }
    }

    RuleElements.custom[RULE_KEY] = UDTClassFeatureGateRuleElement;
}

function publishGateOption(rule, { includePendingItem = false } = {}) {
    if (!rule.actor || !rule.test()) return;
    const count = countClassFeatures(
        rule.actor,
        rule.className,
        includePendingItem ? rule.item : null
    );
    const domain = (rule.actor.rollOptions.all ??= {});
    domain[rule.option] = count >= rule.threshold;
}

function countClassFeatures(actor, className, pendingItem = null) {
    const target = normalizeClassName(className);
    const ids = new Set();
    let count = 0;

    for (const item of actor.items ?? []) {
        if (!matchesClassFeature(item, target)) continue;
        ids.add(item.id);
        count += 1;
    }

    if (
        pendingItem &&
        !ids.has(pendingItem.id) &&
        matchesClassFeature(pendingItem, target)
    ) {
        count += 1;
    }
    return count;
}

function matchesClassFeature(item, normalizedClassName) {
    if (item?.type !== "feat") return false;
    const assignedClass = normalizeClassName(item.system?.class);
    const isRootClass =
        item.system?.keywords?.includes("Class") &&
        normalizeClassName(item.name) === normalizedClassName;
    return assignedClass === normalizedClassName || isRootClass;
}

function isUdtClassFeature(item) {
    return (
        item?.actor &&
        item.type === "feat" &&
        /\[UDT\]/i.test(String(item.system?.class ?? item.name ?? ""))
    );
}

function hasClassFeatureGate(actor) {
    if (!actor?.isOwner || !actor.items) return false;
    return actor.items.some((item) =>
        item.system?.rules?.some((rule) => rule.key === RULE_KEY)
    );
}

function normalizeClassName(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/\s+/g, " ");
}

function scheduleActorRefresh(actor, reason = "manual") {
    if (!actor?.isOwner || !actor.id) return;
    const key = actor.uuid ?? actor.id;
    clearTimeout(pendingActorRefreshes.get(key));
    pendingActorRefreshes.set(
        key,
        setTimeout(async () => {
            pendingActorRefreshes.delete(key);
            try {
                await actor.update(
                    {
                        [`flags.${MODULE_ID}.udtMoveAutomationRevision`]:
                            AUTOMATION_REVISION,
                        [`flags.${MODULE_ID}.udtMoveAutomationTimestamp`]:
                            Date.now(),
                    },
                    { render: false, [MODULE_ID]: { reason } }
                );
            } catch (error) {
                console.error(
                    `${MODULE_ID} | Unable to refresh UDT Move grants for ${actor.name}.`,
                    error
                );
            }
        }, 50)
    );
}

function exposeApi() {
    const module = game.modules.get(MODULE_ID);
    if (!module) return;
    module.api ??= {};
    Object.assign(module.api, {
        countClassFeatures,
        refreshUDTMoveGrants: async (actor) => {
            if (!actor?.isOwner) {
                throw new Error("The current user does not own this Actor.");
            }
            await actor.update(
                {
                    [`flags.${MODULE_ID}.udtMoveAutomationRevision`]:
                        AUTOMATION_REVISION,
                    [`flags.${MODULE_ID}.udtMoveAutomationTimestamp`]:
                        Date.now(),
                },
                { render: false, [MODULE_ID]: { reason: "api" } }
            );
            return actor;
        },
    });
}
