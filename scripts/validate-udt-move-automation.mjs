import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_ID = "pokemon-fg-compendia";
const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(moduleRoot, "packs", "_source");
const featRoot = path.join(sourceRoot, "feats");
const effectRoot = path.join(sourceRoot, "effects", "udt-move-automation");
const report = JSON.parse(
    await readFile(
        path.join(moduleRoot, "reports", "udt-move-grant-audit.json"),
        "utf8"
    )
);
const manifest = JSON.parse(
    await readFile(path.join(moduleRoot, "module.json"), "utf8")
);

async function walkJson(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...(await walkJson(entryPath)));
        else if (entry.isFile() && entry.name.endsWith(".json")) files.push(entryPath);
    }
    return files;
}

function collectPredicateStrings(value, result = []) {
    if (typeof value === "string") result.push(value);
    else if (Array.isArray(value)) {
        for (const entry of value) collectPredicateStrings(entry, result);
    } else if (value && typeof value === "object") {
        for (const entry of Object.values(value)) {
            collectPredicateStrings(entry, result);
        }
    }
    return result;
}

const errors = [];
const warnings = [];
const runtimeModule = "scripts/main.js";
if (!(manifest.esmodules ?? []).includes(runtimeModule)) {
    errors.push(`module.json does not include ${runtimeModule}`);
}
const runtimeSource = await readFile(
    path.join(moduleRoot, runtimeModule),
    "utf8"
);
for (const requiredText of [
    "UDTClassFeatureGate",
    "beforePrepareData",
    "preCreate",
    "refreshUDTMoveGrants",
]) {
    if (!runtimeSource.includes(requiredText)) {
        errors.push(`Runtime module is missing ${requiredText}`);
    }
}

if (report.applyRequested !== true) {
    errors.push("UDT Move audit report was not generated in apply mode");
}
if (report.errors?.length) {
    errors.push(...report.errors.map((error) => `Generator error: ${error}`));
}
if (report.gatedFeatures !== 31 || report.automationEffects !== 31) {
    errors.push(
        `Expected 31 gated Features/effects, found ` +
        `${report.gatedFeatures}/${report.automationEffects}`
    );
}
if (report.permanentMoveFeatures?.length !== 6) {
    errors.push(
        `Expected 6 permanent Move Features, found ` +
        `${report.permanentMoveFeatures?.length ?? 0}`
    );
}
if (report.manualMoveFeatures?.length !== 32) {
    errors.push(
        `Expected 32 manual/targeted Move Features, found ` +
        `${report.manualMoveFeatures?.length ?? 0}`
    );
}
if (report.warnings?.length !== 9) {
    errors.push(
        `Expected 9 missing Move-definition warnings, found ` +
        `${report.warnings?.length ?? 0}`
    );
}

const featDocuments = new Map();
for (const filePath of await walkJson(featRoot)) {
    if (path.basename(filePath) === "_folder.json") continue;
    const document = JSON.parse(await readFile(filePath, "utf8"));
    featDocuments.set(
        path.relative(moduleRoot, filePath).replaceAll("\\", "/"),
        document
    );
}

const effectDocuments = new Map();
for (const filePath of await walkJson(effectRoot)) {
    if (path.basename(filePath) === "_folder.json") continue;
    const document = JSON.parse(await readFile(filePath, "utf8"));
    effectDocuments.set(document._id, document);
}
if (effectDocuments.size !== 31) {
    errors.push(`Expected 31 automation effect documents, found ${effectDocuments.size}`);
}

for (const featureEntry of report.features ?? []) {
    const document = featDocuments.get(featureEntry.source);
    if (!document) {
        errors.push(`Missing gated Feature source ${featureEntry.source}`);
        continue;
    }
    const rules = document.system?.rules ?? [];
    const gateRules = rules.filter(
        (rule) => rule.key === "UDTClassFeatureGate"
    );
    if (gateRules.length !== 1) {
        errors.push(`${document.name} has ${gateRules.length} gate rules`);
        continue;
    }
    const gate = gateRules[0];
    if (
        gate.className !== featureEntry.className ||
        gate.threshold !== 5 ||
        !gate.option
    ) {
        errors.push(`${document.name} has an invalid class Feature gate`);
    }
    const effectGrant = rules.find(
        (rule) =>
            rule.key === "GrantItem" &&
            rule.uuid ===
                `Compendium.${MODULE_ID}.effects.Item.${featureEntry.effectId}`
    );
    if (
        !effectGrant ||
        effectGrant.reevaluateOnUpdate !== true ||
        !collectPredicateStrings(effectGrant.predicate).includes(gate.option)
    ) {
        errors.push(`${document.name} has an invalid deferred effect GrantItem`);
    }

    const effect = effectDocuments.get(featureEntry.effectId);
    if (!effect) {
        errors.push(`${document.name} is missing automation effect ${featureEntry.effectId}`);
    } else if (
        effect.flags?.[MODULE_ID]?.sourceFeatureId !== document._id ||
        effect.flags?.[MODULE_ID]?.udtMoveAutomation !== true
    ) {
        errors.push(`${effect.name} has invalid source Feature flags`);
    }
}

for (const entry of report.permanentMoveFeatures ?? []) {
    const document = featDocuments.get(entry.source);
    if (!document) {
        errors.push(`Missing permanent Move Feature source ${entry.source}`);
        continue;
    }
    const generatedRules = (document.system?.rules ?? []).filter(
        (rule) =>
            String(rule.flag ?? "").startsWith("udtMovepermanent") ||
            String(rule.flag ?? "").startsWith("udtPermanentMove")
    );
    if (generatedRules.length === 0) {
        errors.push(`${document.name} has no generated permanent Move rules`);
    }
}

const knownFeatOptions = new Set(
    [...featDocuments.values()]
        .filter((document) => document.system?.slug)
        .map((document) => `feat:${document.system.slug}`)
);
const automationDocuments = [
    ...report.features.flatMap((entry) => {
        const feature = featDocuments.get(entry.source);
        const effect = effectDocuments.get(entry.effectId);
        return [feature, effect].filter(Boolean);
    }),
];
for (const document of automationDocuments) {
    for (const rule of document.system?.rules ?? []) {
        if (rule.key !== "ChoiceSet" || !Array.isArray(rule.choices)) continue;
        for (const choice of rule.choices) {
            for (const option of collectPredicateStrings(choice.predicate)) {
                if (
                    option.startsWith("feat:") &&
                    !knownFeatOptions.has(option)
                ) {
                    errors.push(
                        `${document.name} references unknown path option ${option}`
                    );
                }
            }
        }
    }
}

const result = {
    module: MODULE_ID,
    gatedFeatures: report.gatedFeatures,
    automationEffects: effectDocuments.size,
    permanentMoveFeatures: report.permanentMoveFeatures?.length ?? 0,
    manualMoveFeatures: report.manualMoveFeatures?.length ?? 0,
    missingMoveDefinitions: report.warnings?.length ?? 0,
    warnings,
    errors,
};
console.log(JSON.stringify(result, null, 2));
if (errors.length > 0) process.exitCode = 1;
