import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(moduleRoot, "packs", "_source");
const manifest = JSON.parse(
    await readFile(path.join(moduleRoot, "module.json"), "utf8")
);

const BUILT_IN_KEYS = new Set([
    "ActionPoint",
    "ActiveEffectLike",
    "ApplyEffect",
    "ChoiceSet",
    "Effectiveness",
    "EphemeralEffect",
    "FlatModifier",
    "GrantItem",
    "HealOnDamageDealt",
    "InstantChange",
    "Reminder",
    "RollOption",
    "TempHP",
    "TemporarySpecies",
    "TokenImage",
    "TokenLight",
    "TokenName",
    "TypeOverwrite",
]);
const MODULE_CUSTOM_KEYS = new Set([
    "LessonsRagePain",
    "PsiGauge",
    "TaskmasterHardened",
    "UDTClassFeatureGate",
    "RunicTattooController",
]);
const CUSTOM_DEPENDENCIES = new Map([
    ["RunicTypeDR", "ptr1e-runic-tab"],
    ["StageCounter", "ptr1e-status-afflictions"],
    ["TickHealth", "ptr1e-tick-health"],
]);
const CHANGE_MODES = new Set([
    "add",
    "downgrade",
    "multiply",
    "override",
    "remove",
    "subtract",
    "upgrade",
]);
const CHANGE_PHASES = new Set([
    "afterDerived",
    "applyAEs",
    "beforeDerived",
    "beforeRoll",
]);
const BASE_STATS = new Set(["hp", "atk", "def", "spatk", "spdef", "spd"]);
const BINARY_OPERATORS = new Set(["eq", "gt", "gte", "lt", "lte"]);
const COMPENDIUM_UUID =
    /^Compendium\.[a-z0-9_-]+\.[a-z0-9_-]+\.(?:Actor|Item|JournalEntry|Macro|RollTable)\.[A-Za-z0-9]{16}$/i;
const DYNAMIC_SELECTION_UUID =
    /^\{item\|flags\.ptu\.rulesSelections\.([^{}]+)\}$/;
const WORLD_ITEM_UUID = /^Item\.[A-Za-z0-9]{16}$/;
const DYNAMIC_SELECTION_REFERENCE =
    /\{item\|flags\.ptu\.rulesSelections\.([^{}]+)\}/g;

async function walkJson(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...(await walkJson(entryPath)));
        else if (entry.isFile() && entry.name.endsWith(".json")) files.push(entryPath);
    }
    return files;
}

function dromedarySlug(value) {
    const words = String(value)
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .replace(/[^A-Za-z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    return words
        .map((word, index) => {
            const lower = word.toLowerCase();
            return index === 0
                ? lower
                : lower.charAt(0).toUpperCase() + lower.slice(1);
        })
        .join("");
}

function resolvedChoiceFlag(rule, document) {
    if (typeof rule.flag === "string" && rule.flag.startsWith("{")) return rule.flag;
    const raw =
        typeof rule.flag === "string" && rule.flag.length > 0
            ? rule.flag
            : dromedarySlug(document.name);
    return raw.replace(/[^-a-z0-9]/gi, "");
}

function isStatement(statement) {
    if (typeof statement === "string") return statement.length > 0;
    if (!statement || typeof statement !== "object" || Array.isArray(statement)) {
        return false;
    }

    const entries = Object.entries(statement);
    if (entries.length === 1 && BINARY_OPERATORS.has(entries[0][0])) {
        const operands = entries[0][1];
        return (
            Array.isArray(operands) &&
            operands.length === 2 &&
            typeof operands[0] === "string" &&
            ["string", "number"].includes(typeof operands[1])
        );
    }
    if (
        entries.length === 1 &&
        ["and", "nand", "nor", "or"].includes(entries[0][0])
    ) {
        return (
            Array.isArray(entries[0][1]) &&
            entries[0][1].every((entry) => isStatement(entry))
        );
    }
    if (entries.length === 1 && entries[0][0] === "not") {
        return Boolean(entries[0][1]) && isStatement(entries[0][1]);
    }
    if (entries.length === 2 && "if" in statement && "then" in statement) {
        return isStatement(statement.if) && isStatement(statement.then);
    }
    return false;
}

function isPredicate(predicate) {
    if (predicate === undefined) return true;
    const statements = Array.isArray(predicate) ? predicate : [predicate];
    return statements.every((statement) => isStatement(statement));
}

function collectStrings(value, result = []) {
    if (typeof value === "string") result.push(value);
    else if (Array.isArray(value)) {
        for (const entry of value) collectStrings(entry, result);
    } else if (value && typeof value === "object") {
        for (const entry of Object.values(value)) collectStrings(entry, result);
    }
    return result;
}

function hasSelector(rule) {
    const selectors = Array.isArray(rule.selectors)
        ? rule.selectors
        : [rule.selectors];
    return selectors.some(
        (selector) => typeof selector === "string" && selector.trim().length > 0
    );
}

function reference(filePath, document, index, message) {
    return `${path.relative(moduleRoot, filePath)} :: ${document.name} :: rule ${index + 1}: ${message}`;
}

const errors = [];
const warnings = [];
const counts = {
    documents: 0,
    documentsWithRules: 0,
    rules: 0,
    byKey: {},
};
const declaredIntegrationModules = new Set(
    [
        ...(manifest.relationships?.requires ?? []),
        ...(manifest.relationships?.recommends ?? []),
    ].map((relationship) => relationship.id)
);

for (const pack of manifest.packs ?? []) {
    const packRoot = path.join(sourceRoot, pack.name);
    for (const filePath of await walkJson(packRoot)) {
        const document = JSON.parse(await readFile(filePath, "utf8"));
        counts.documents += 1;
        const rules = document.system?.rules;
        if (!Array.isArray(rules) || rules.length === 0) continue;

        counts.documentsWithRules += 1;
        const choiceFlags = new Set(
            rules
                .filter((rule) => rule.key === "ChoiceSet")
                .map((rule) => resolvedChoiceFlag(rule, document))
        );
        const seededSelectionFlags = new Set(
            Object.keys(document.flags?.ptu?.rulesSelections ?? {})
        );

        for (let index = 0; index < rules.length; index += 1) {
            const rule = rules[index];
            counts.rules += 1;
            counts.byKey[rule.key] = (counts.byKey[rule.key] ?? 0) + 1;

            const dependency = CUSTOM_DEPENDENCIES.get(rule.key);
            if (
                !BUILT_IN_KEYS.has(rule.key) &&
                !MODULE_CUSTOM_KEYS.has(rule.key) &&
                !dependency
            ) {
                errors.push(reference(filePath, document, index, `unknown key "${rule.key}"`));
            }
            if (dependency && !declaredIntegrationModules.has(dependency)) {
                errors.push(
                    reference(
                        filePath,
                        document,
                        index,
                        `custom key "${rule.key}" must declare module "${dependency}"`
                    )
                );
            }
            if (!isPredicate(rule.predicate)) {
                errors.push(reference(filePath, document, index, "invalid predicate"));
            }

            if (rule.key === "UDTClassFeatureGate") {
                if (
                    typeof rule.className !== "string" ||
                    rule.className.trim().length === 0
                ) {
                    errors.push(reference(filePath, document, index, "missing className"));
                }
                if (
                    !Number.isInteger(rule.threshold) ||
                    rule.threshold < 1
                ) {
                    errors.push(reference(filePath, document, index, "invalid threshold"));
                }
                if (
                    typeof rule.option !== "string" ||
                    !/^udt:[a-z0-9:-]+$/.test(rule.option)
                ) {
                    errors.push(reference(filePath, document, index, "invalid gate option"));
                }
            }

            if (rule.key === "ActiveEffectLike") {
                if (typeof rule.path !== "string" || rule.path.trim().length === 0) {
                    errors.push(reference(filePath, document, index, "empty path"));
                }
                if (!CHANGE_MODES.has(rule.mode)) {
                    errors.push(
                        reference(filePath, document, index, `invalid mode "${rule.mode}"`)
                    );
                }
                if (rule.phase && !CHANGE_PHASES.has(rule.phase)) {
                    errors.push(
                        reference(filePath, document, index, `invalid phase "${rule.phase}"`)
                    );
                }
                if (
                    typeof rule.value === "string" &&
                    (rule.value.trim().length === 0 ||
                        rule.value.startsWith("system.modifiers.baseStats."))
                ) {
                    errors.push(reference(filePath, document, index, "inactive value"));
                }
            }

            if (["ApplyEffect", "EphemeralEffect", "FlatModifier"].includes(rule.key)) {
                if (!hasSelector(rule)) {
                    errors.push(reference(filePath, document, index, "no selector"));
                }
            }

            if (rule.key === "GrantItem") {
                if ("allowDuplicate" in rule) {
                    errors.push(
                        reference(
                            filePath,
                            document,
                            index,
                            "use runtime field allowduplicate, not allowDuplicate"
                        )
                    );
                }
                if (
                    "allowduplicate" in rule &&
                    typeof rule.allowduplicate !== "boolean"
                ) {
                    errors.push(
                        reference(filePath, document, index, "allowduplicate must be boolean")
                    );
                }
                if (typeof rule.uuid !== "string" || rule.uuid.trim().length === 0) {
                    errors.push(reference(filePath, document, index, "missing uuid"));
                } else {
                    const dynamic = DYNAMIC_SELECTION_UUID.exec(rule.uuid);
                    if (
                        !COMPENDIUM_UUID.test(rule.uuid) &&
                        !WORLD_ITEM_UUID.test(rule.uuid) &&
                        !dynamic
                    ) {
                        errors.push(
                            reference(filePath, document, index, `malformed uuid "${rule.uuid}"`)
                        );
                    }
                    if (WORLD_ITEM_UUID.test(rule.uuid)) {
                        errors.push(
                            reference(filePath, document, index, `non-portable uuid "${rule.uuid}"`)
                        );
                    }
                    if (dynamic && !choiceFlags.has(dynamic[1]) && !seededSelectionFlags.has(dynamic[1])) {
                        errors.push(
                            reference(
                                filePath,
                                document,
                                index,
                                `selection "${dynamic[1]}" has no matching ChoiceSet`
                            )
                        );
                    }
                }
            }

            if (rule.key === "ChoiceSet" && Array.isArray(rule.choices)) {
                if (rule.choices.length === 0) {
                    errors.push(reference(filePath, document, index, "empty choices"));
                }
                const seen = new Set();
                for (const [choiceIndex, choice] of rule.choices.entries()) {
                    if (!choice || !Object.hasOwn(choice, "value")) {
                        errors.push(
                            reference(
                                filePath,
                                document,
                                index,
                                `choice ${choiceIndex + 1} has no value`
                            )
                        );
                        continue;
                    }
                    if (!isPredicate(choice.predicate)) {
                        errors.push(
                            reference(
                                filePath,
                                document,
                                index,
                                `choice ${choiceIndex + 1} has invalid predicate`
                            )
                        );
                    }
                    if (WORLD_ITEM_UUID.test(choice.value)) {
                        errors.push(
                            reference(
                                filePath,
                                document,
                                index,
                                `choice ${choiceIndex + 1} uses non-portable uuid "${choice.value}"`
                            )
                        );
                    }
                    const serialized = JSON.stringify(choice.value);
                    if (seen.has(serialized)) {
                        errors.push(
                            reference(
                                filePath,
                                document,
                                index,
                                `choice ${choiceIndex + 1} duplicates value ${serialized}`
                            )
                        );
                    }
                    seen.add(serialized);
                }
            }

            for (const value of collectStrings(rule)) {
                for (const match of value.matchAll(DYNAMIC_SELECTION_REFERENCE)) {
                    if (!choiceFlags.has(match[1]) && !seededSelectionFlags.has(match[1])) {
                        errors.push(
                            reference(
                                filePath,
                                document,
                                index,
                                `selection "${match[1]}" has no matching ChoiceSet`
                            )
                        );
                    }
                }
            }
        }

        for (const choice of rules.filter(
            (rule) => rule.key === "ChoiceSet" && Array.isArray(rule.choices)
        )) {
            const flag = resolvedChoiceFlag(choice, document);
            const changesBaseStat = rules.some(
                (rule) =>
                    rule.key === "ActiveEffectLike" &&
                    typeof rule.path === "string" &&
                    rule.path.includes("system.modifiers.baseStats.") &&
                    rule.path.includes(`rulesSelections.${flag}`)
            );
            if (
                changesBaseStat &&
                choice.choices.some((entry) => !BASE_STATS.has(entry.value))
            ) {
                errors.push(
                    `${path.relative(moduleRoot, filePath)} :: ${document.name}: ChoiceSet "${flag}" contains an invalid base-stat value`
                );
            }
        }
    }
}

const report = {
    module: manifest.id,
    counts,
    customDependencies: [...CUSTOM_DEPENDENCIES.entries()].map(
        ([key, moduleId]) => ({
            key,
            moduleId,
            declared: declaredIntegrationModules.has(moduleId),
        })
    ),
    moduleCustomKeys: [...MODULE_CUSTOM_KEYS],
    warnings,
    errors,
};

console.log(JSON.stringify(report, null, 2));
if (errors.length > 0) process.exitCode = 1;
