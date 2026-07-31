import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ClassicLevel } from "classic-level";

const MODULE_ID = "pokemon-fg-compendia";
const OFFICIAL_VERSION = "4.4.3.37";
const OFFICIAL_MANIFEST =
    "https://github.com/righthandofvecna/fvtt-ptr/releases/latest/download/system.json";
const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.dirname(moduleRoot);
const sourceRoot = path.join(moduleRoot, "packs", "_source");
const defaultOfficialRoot = path.join(
    projectRoot,
    `official-righthandofvecna-${OFFICIAL_VERSION}`,
    "system"
);
const rootArgument = process.argv.find((value) =>
    value.startsWith("--official-root=")
);
const officialRoot = path.resolve(
    rootArgument?.slice("--official-root=".length) ?? defaultOfficialRoot
);

const TYPE_TO_COLLECTION = {
    Item: "items",
    JournalEntry: "journal",
    Macro: "macros",
    RollTable: "tables",
};
const UUID_PATTERN =
    /Compendium\.([a-z0-9_-]+)\.([a-z0-9_-]+)\.(ActiveEffect|Actor|Item|JournalEntry|Macro|RollTable)\.([A-Za-z0-9]{16})/gi;
const SYSTEM_ASSET_PATTERN =
    /(?<![A-Za-z0-9._-])\/?systems\/ptu\/([^"'<>?#\s)]+\.(?:webp|png|jpe?g|gif|svg))/gi;

async function exists(target) {
    try {
        await access(target);
        return true;
    } catch {
        return false;
    }
}

async function walkJson(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...(await walkJson(entryPath)));
        else if (entry.isFile() && entry.name.endsWith(".json")) files.push(entryPath);
    }
    return files;
}

function collectStrings(value, results = []) {
    if (typeof value === "string") results.push(value);
    else if (Array.isArray(value)) {
        for (const entry of value) collectStrings(entry, results);
    } else if (value && typeof value === "object") {
        for (const entry of Object.values(value)) collectStrings(entry, results);
    }
    return results;
}

const errors = [];
const warnings = [];
const officialManifestPath = path.join(officialRoot, "system.json");
if (!(await exists(officialManifestPath))) {
    throw new Error(`Missing official system manifest: ${officialManifestPath}`);
}
const officialManifest = JSON.parse(
    await readFile(officialManifestPath, "utf8")
);
if (officialManifest.id !== "ptu") errors.push("Official system id is not ptu");
if (officialManifest.version !== OFFICIAL_VERSION) {
    errors.push(
        `Official system version is ${officialManifest.version}, expected ${OFFICIAL_VERSION}`
    );
}
if (officialManifest.manifest !== OFFICIAL_MANIFEST) {
    errors.push("Official system manifest URL does not match righthandofvecna");
}

const moduleManifest = JSON.parse(
    await readFile(path.join(moduleRoot, "module.json"), "utf8")
);
const relationship = moduleManifest.relationships?.systems?.find(
    (entry) => entry.id === "ptu"
);
if (relationship?.manifest !== OFFICIAL_MANIFEST) {
    errors.push("Module relationship does not point to the official system");
}
if (relationship?.compatibility?.minimum !== OFFICIAL_VERSION) {
    errors.push("Module relationship does not require the official minimum version");
}

const officialIds = new Map();
for (const pack of officialManifest.packs ?? []) {
    const collection = TYPE_TO_COLLECTION[pack.type];
    if (!collection) continue;
    const packPath = path.join(officialRoot, pack.path ?? `packs/${pack.name}`);
    if (!(await exists(packPath))) {
        errors.push(`Missing official pack ${pack.name}`);
        continue;
    }
    const options = { keyEncoding: "utf8", valueEncoding: "json" };
    const database = new ClassicLevel(packPath, options);
    const documents = database.sublevel(collection, options);
    const ids = new Set();
    try {
        for await (const [id] of documents.iterator()) ids.add(id);
    } finally {
        await database.close();
    }
    officialIds.set(pack.name, { type: pack.type, ids });
}

const unresolvedReferences = new Map();
const unresolvedAssets = new Set();
let resolvedOfficialReferences = 0;
let checkedOfficialAssets = 0;
for (const pack of moduleManifest.packs ?? []) {
    for (const filePath of await walkJson(path.join(sourceRoot, pack.name))) {
        const value = JSON.parse(await readFile(filePath, "utf8"));
        for (const string of collectStrings(value)) {
            for (const match of string.matchAll(UUID_PATTERN)) {
                const [, packageId, targetPack, documentType, id] = match;
                if (packageId === MODULE_ID || packageId !== "ptu") continue;
                const officialPack = officialIds.get(targetPack);
                if (
                    officialPack &&
                    officialPack.type === documentType &&
                    officialPack.ids.has(id)
                ) {
                    resolvedOfficialReferences += 1;
                    continue;
                }
                const key = match[0];
                unresolvedReferences.set(
                    key,
                    (unresolvedReferences.get(key) ?? 0) + 1
                );
            }

            for (const match of string.matchAll(SYSTEM_ASSET_PATTERN)) {
                const relative = decodeURIComponent(match[1]).replaceAll(
                    "/",
                    path.sep
                );
                if (
                    relative.split(path.sep).includes("..") ||
                    path.isAbsolute(relative)
                ) {
                    unresolvedAssets.add(match[0]);
                    continue;
                }
                const candidates = [
                    path.join(officialRoot, relative),
                    path.join(officialRoot, "static", relative),
                ];
                if (
                    await Promise.any(
                        candidates.map(async (candidate) => {
                            if (!(await exists(candidate))) throw new Error();
                            return candidate;
                        })
                    ).catch(() => null)
                ) {
                    checkedOfficialAssets += 1;
                } else {
                    unresolvedAssets.add(match[0]);
                }
            }
        }
    }
}

if (unresolvedReferences.size > 0) {
    for (const [uuid, occurrences] of unresolvedReferences) {
        errors.push(`Missing official UUID ${uuid} (${occurrences} occurrence(s))`);
    }
}
if (unresolvedAssets.size > 0) {
    for (const asset of unresolvedAssets) {
        errors.push(`Missing official system asset ${asset}`);
    }
}

const report = {
    module: MODULE_ID,
    officialSystem: {
        root: officialRoot,
        version: officialManifest.version,
        packs: officialIds.size,
    },
    resolvedOfficialReferences,
    unresolvedOfficialReferences: unresolvedReferences.size,
    checkedOfficialAssets,
    unresolvedOfficialAssets: unresolvedAssets.size,
    warnings,
    errors,
};
console.log(JSON.stringify(report, null, 2));
if (errors.length > 0) process.exitCode = 1;
