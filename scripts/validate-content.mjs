import { createHash } from "node:crypto";
import { access, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ClassicLevel } from "classic-level";
import sharp from "sharp";

const MODULE_ID = "pokemon-fg-compendia";
const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(moduleRoot, "packs", "_source");
const manifest = JSON.parse(
    await readFile(path.join(moduleRoot, "module.json"), "utf8")
);

const EXPECTED = {
    abilities: { documents: 45, folders: 2 },
    books: { documents: 25, folders: 0 },
    capabilities: { documents: 30, folders: 3 },
    edges: { documents: 91, folders: 1 },
    effects: { documents: 152, folders: 12 },
    feats: { documents: 1214, folders: 128 },
    items: { documents: 411, folders: 29 },
    journals: { documents: 4, folders: 0 },
    macros: { documents: 11, folders: 0 },
    moves: { documents: 439, folders: 29 },
    "poke-edges": { documents: 44, folders: 4 },
    rolltables: { documents: 31, folders: 6 },
    runes: { documents: 224, folders: 0 },
    species: { documents: 59, folders: 2 },
};

const TYPE_TO_COLLECTION = {
    Item: "items",
    JournalEntry: "journal",
    Macro: "macros",
    RollTable: "tables",
};

const UUID_PATTERN =
    /Compendium\.([a-z0-9_-]+)\.([a-z0-9_-]+)\.(ActiveEffect|Actor|Item|JournalEntry|Macro|RollTable)\.([A-Za-z0-9]{16})/gi;
const MODULE_ASSET_PATTERN =
    /modules\/pokemon-fg-compendia\/([^"'<>?#\s)]+)/gi;
const OFFICIAL_SYSTEM_MANIFEST =
    "https://github.com/righthandofvecna/fvtt-ptr/releases/latest/download/system.json";

const errors = [];
const warnings = [];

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

if (manifest.id !== MODULE_ID) {
    errors.push(`module.json id is ${manifest.id}, expected ${MODULE_ID}`);
}
const systemRelationship = manifest.relationships?.systems?.find(
    (relationship) => relationship.id === "ptu"
);
if (!systemRelationship) {
    errors.push("module.json does not declare the ptu system relationship");
} else {
    if (systemRelationship.manifest !== OFFICIAL_SYSTEM_MANIFEST) {
        errors.push("ptu relationship does not use the official righthandofvecna manifest");
    }
    if (systemRelationship.compatibility?.minimum !== "4.4.3.37") {
        errors.push("ptu relationship minimum version must be 4.4.3.37");
    }
}

const packNames = new Set();
for (const pack of manifest.packs ?? []) {
    if (packNames.has(pack.name)) errors.push(`Duplicate manifest pack ${pack.name}`);
    packNames.add(pack.name);
    if (pack.system !== "ptu") {
        errors.push(`${pack.name} does not declare system ptu`);
    }
    for (const [role, level] of Object.entries({
        PLAYER: "OBSERVER",
        TRUSTED: "INHERIT",
        ASSISTANT: "OWNER",
    })) {
        if (pack.ownership?.[role] !== level) {
            errors.push(`${pack.name} ownership ${role} must be ${level}`);
        }
    }
    if (!TYPE_TO_COLLECTION[pack.type]) {
        errors.push(`${pack.name} has unsupported type ${pack.type}`);
    }
}
for (const expectedPack of Object.keys(EXPECTED)) {
    if (!packNames.has(expectedPack)) errors.push(`Missing manifest pack ${expectedPack}`);
}

const documentsById = new Map();
const documentsByPackAndId = new Map();
const sourceCounts = {};
const sourceObjects = [];

for (const pack of manifest.packs ?? []) {
    const directory = path.join(sourceRoot, pack.name);
    if (!(await exists(directory))) {
        errors.push(`Missing source directory ${pack.name}`);
        continue;
    }

    const folderIds = new Set();
    const documents = [];
    const folders = [];
    for (const filePath of await walkJson(directory)) {
        let value;
        try {
            value = JSON.parse(await readFile(filePath, "utf8"));
        } catch (error) {
            errors.push(`Invalid JSON ${filePath}: ${error.message}`);
            continue;
        }
        if (!value._id) {
            errors.push(`Missing _id in ${filePath}`);
            continue;
        }
        sourceObjects.push({ pack: pack.name, filePath, value });
        if (path.basename(filePath) === "_folder.json") {
            if (folderIds.has(value._id)) {
                errors.push(`Duplicate folder ID ${pack.name}.${value._id}`);
            }
            folderIds.add(value._id);
            folders.push(value);
        } else {
            documents.push(value);
            const globalLocations = documentsById.get(value._id) ?? [];
            globalLocations.push(pack.name);
            documentsById.set(value._id, globalLocations);
            documentsByPackAndId.set(`${pack.name}.${value._id}`, value);
        }
    }

    for (const folder of folders) {
        if (folder.folder && !folderIds.has(folder.folder)) {
            errors.push(
                `${pack.name} folder ${folder._id} has missing parent ${folder.folder}`
            );
        }
    }
    for (const document of documents) {
        if (document.folder && !folderIds.has(document.folder)) {
            errors.push(
                `${pack.name} document ${document._id} has missing folder ${document.folder}`
            );
        }
    }

    sourceCounts[pack.name] = {
        documents: documents.length,
        folders: folders.length,
    };
    const expected = EXPECTED[pack.name];
    if (
        expected &&
        (documents.length !== expected.documents || folders.length !== expected.folders)
    ) {
        errors.push(
            `${pack.name} count is ${documents.length}/${folders.length}; ` +
                `expected ${expected.documents}/${expected.folders}`
        );
    }
}

for (const [id, locations] of documentsById) {
    if (locations.length > 1) {
        errors.push(`Document ID ${id} occurs in packs ${locations.join(", ")}`);
    }
}

let validatedModuleReferences = 0;
let externalReferences = 0;
const checkedAssets = new Set();
for (const { pack, filePath, value } of sourceObjects) {
    for (const string of collectStrings(value)) {
        for (const match of string.matchAll(UUID_PATTERN)) {
            const [, packageId, targetPack, documentType, id] = match;
            if (packageId === MODULE_ID) {
                const target = documentsByPackAndId.get(`${targetPack}.${id}`);
                if (!target) {
                    errors.push(
                        `${pack}:${path.basename(filePath)} has missing module UUID ${match[0]}`
                    );
                } else {
                    const targetManifest = manifest.packs.find(
                        (entry) => entry.name === targetPack
                    );
                    if (targetManifest?.type !== documentType) {
                        errors.push(
                            `${pack}:${path.basename(filePath)} UUID type mismatch ${match[0]}`
                        );
                    }
                    validatedModuleReferences += 1;
                }
            } else {
                externalReferences += 1;
                const localLocations = documentsById.get(id);
                if (localLocations?.length === 1) {
                    errors.push(
                        `${pack}:${path.basename(filePath)} retains old UUID ${match[0]} ` +
                            `for local pack ${localLocations[0]}`
                    );
                }
            }
        }

        for (const match of string.matchAll(MODULE_ASSET_PATTERN)) {
            const relative = decodeURIComponent(match[1]).replaceAll("/", path.sep);
            if (relative.split(path.sep).includes("..") || path.isAbsolute(relative)) {
                errors.push(`Unsafe module asset path ${match[0]}`);
                continue;
            }
            const assetPath = path.join(moduleRoot, relative);
            if (checkedAssets.has(assetPath)) continue;
            checkedAssets.add(assetPath);
            if (!(await exists(assetPath))) {
                errors.push(`Missing module asset ${match[0]}`);
            }
        }
    }
}

const compiledCounts = {};
for (const pack of manifest.packs ?? []) {
    const collection = TYPE_TO_COLLECTION[pack.type];
    const destination = path.join(moduleRoot, pack.path);
    if (!(await exists(destination))) {
        errors.push(`Missing compiled pack ${pack.name}`);
        continue;
    }
    const options = { keyEncoding: "utf8", valueEncoding: "json" };
    const database = new ClassicLevel(destination, options);
    const documentDatabase = database.sublevel(collection, options);
    const folderDatabase = database.sublevel("folders", options);
    let documents = 0;
    let folders = 0;
    try {
        for await (const _entry of documentDatabase.iterator()) documents += 1;
        for await (const _entry of folderDatabase.iterator()) folders += 1;
    } finally {
        await database.close();
    }
    compiledCounts[pack.name] = { documents, folders };
    if (
        documents !== sourceCounts[pack.name]?.documents ||
        folders !== sourceCounts[pack.name]?.folders
    ) {
        errors.push(
            `${pack.name} compiled count ${documents}/${folders} differs from source ` +
                `${sourceCounts[pack.name]?.documents}/${sourceCounts[pack.name]?.folders}`
        );
    }
}

const spriteReportPath = path.join(
    moduleRoot,
    "reports",
    "sprite-optimization.json"
);
let spriteOptimization = null;
if (await exists(spriteReportPath)) {
    spriteOptimization = JSON.parse(await readFile(spriteReportPath, "utf8"));
    let measuredBytes = 0;
    for (const result of spriteOptimization.results ?? []) {
        const spritePath = path.join(
            moduleRoot,
            "assets",
            "ptu",
            "images",
            "sprites",
            result.file
        );
        if (!(await exists(spritePath))) {
            errors.push(`Missing optimized sprite ${result.file}`);
            continue;
        }
        const spriteStats = await stat(spritePath);
        const spriteBuffer = await readFile(spritePath);
        const metadata = await sharp(spriteBuffer).metadata();
        measuredBytes += spriteStats.size;
        if (spriteStats.size !== result.optimized.bytes) {
            errors.push(`Optimized sprite size mismatch ${result.file}`);
        }
        if (
            createHash("sha256").update(spriteBuffer).digest("hex") !==
            result.optimized.sha256
        ) {
            errors.push(`Optimized sprite hash mismatch ${result.file}`);
        }
        if (
            Math.max(metadata.width ?? 0, metadata.height ?? 0) >
            spriteOptimization.settings.maximumDimension
        ) {
            errors.push(`Optimized sprite exceeds size limit ${result.file}`);
        }
        if (result.optimized.alphaChangedPixels !== 0) {
            errors.push(`Optimized sprite changed transparency ${result.file}`);
        }
        if (
            result.optimized.encoding === "lossy" &&
            result.optimized.psnrDb < spriteOptimization.settings.minimumPsnr
        ) {
            errors.push(`Optimized sprite quality is below target ${result.file}`);
        }
    }
    if ((spriteOptimization.results ?? []).length !== 59) {
        errors.push("Sprite optimization report must contain 59 sprites");
    }
    if (measuredBytes !== spriteOptimization.totalAfter) {
        errors.push("Optimized sprite total size differs from report");
    }
}

const report = {
    module: MODULE_ID,
    sourceCounts,
    compiledCounts,
    validatedModuleReferences,
    externalReferences,
    checkedModuleAssets: checkedAssets.size,
    spriteOptimization: spriteOptimization
        ? {
              sprites: spriteOptimization.sprites,
              totalBefore: spriteOptimization.totalBefore,
              totalAfter: spriteOptimization.totalAfter,
              reductionPercent: spriteOptimization.reductionPercent,
          }
        : null,
    warnings,
    errors,
};

console.log(JSON.stringify(report, null, 2));
if (errors.length > 0) process.exitCode = 1;
