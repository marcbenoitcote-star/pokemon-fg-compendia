import { createHash } from "node:crypto";
import { access, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(moduleRoot, "packs", "_source");
const reportPath = path.join(moduleRoot, "reports", "additional-pack-import.json");
const projectRoot = path.dirname(moduleRoot);
const manifest = JSON.parse(await readFile(path.join(moduleRoot, "module.json"), "utf8"));

function getOption(name, fallback) {
    const prefix = `--${name}=`;
    const argument = process.argv.find((value) => value.startsWith(prefix));
    return path.resolve(argument ? argument.slice(prefix.length) : fallback);
}

const inputs = {
    books: getOption(
        "books",
        "E:\\Téléchargement Internet\\Year of monster\\fvtt-Item-pack-ptu-book.json"
    ),
    runes: getOption(
        "runes",
        path.join(
            projectRoot,
            "rune-compendium-completion",
            "outputs",
            "fvtt-Item-pack-ptu-rune-rule-elements.json"
        )
    ),
};

function assertInside(parent, target, label) {
    const relative = path.relative(path.resolve(parent), path.resolve(target));
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error(`${label} is outside the intended directory: ${target}`);
    }
}

async function exists(target) {
    try {
        await access(target);
        return true;
    } catch {
        return false;
    }
}

function slugify(value) {
    const slug = String(value ?? "")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/gi, " ")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "-");
    return slug || "entry";
}

function cleanFlags(value) {
    if (!value || typeof value !== "object") return;
    delete value.importSource;
    delete value.exportSource;
    delete value.core?.sourceId;
    if (value.core && Object.keys(value.core).length === 0) delete value.core;
}

function cleanDocument(value) {
    const copy = structuredClone(value);
    delete copy._key;
    cleanFlags(copy.flags);
    if (copy.ownership) copy.ownership = { default: 0 };
    delete copy._stats?.compendiumSource;
    if (copy._stats?.lastModifiedBy) {
        copy._stats.lastModifiedBy = "ptubuilder000000";
    }
    return copy;
}

async function walkJson(directory) {
    const files = [];
    if (!(await exists(directory))) return files;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...(await walkJson(entryPath)));
        else if (entry.isFile() && entry.name.endsWith(".json")) files.push(entryPath);
    }
    return files;
}

async function collectLocalDocuments() {
    const documents = new Map();
    const packTypes = new Map(
        (manifest.packs ?? []).map((pack) => [pack.name, pack.type])
    );
    for (const filePath of await walkJson(sourceRoot)) {
        if (path.basename(filePath) === "_folder.json") continue;
        const relative = path.relative(sourceRoot, filePath);
        const pack = relative.split(path.sep)[0];
        if (!packTypes.has(pack)) continue;
        const document = JSON.parse(await readFile(filePath, "utf8"));
        if (!document._id) continue;
        const existing = documents.get(document._id);
        if (existing && existing.pack !== pack) {
            throw new Error(`Document ID ${document._id} occurs in ${existing.pack} and ${pack}`);
        }
        documents.set(document._id, { pack, documentType: packTypes.get(pack) });
    }
    return documents;
}

const localDocuments = await collectLocalDocuments();

function rewriteCompendiumReferences(value, counter) {
    if (typeof value === "string") {
        return value.replace(
            /Compendium\.([a-z0-9_-]+)\.([a-z0-9_-]+)\.(ActiveEffect|Actor|Item|JournalEntry|Macro|RollTable)\.([A-Za-z0-9]{16})/gi,
            (match, _packageId, _pack, _documentType, id) => {
                const local = localDocuments.get(id);
                if (!local) return match;
                const expected =
                    `Compendium.${manifest.id}.${local.pack}.` +
                    `${local.documentType}.${id}`;
                if (match === expected) return match;
                counter.count += 1;
                return expected;
            }
        );
    }
    if (Array.isArray(value)) {
        return value.map((entry) => rewriteCompendiumReferences(entry, counter));
    }
    if (value && typeof value === "object") {
        return Object.fromEntries(
            Object.entries(value).map(([key, entry]) => [
                key,
                rewriteCompendiumReferences(entry, counter),
            ])
        );
    }
    return value;
}

function normalizeForgeSystemAssets(value, counter) {
    if (typeof value === "string") {
        return value.replace(
            /^https:\/\/assets\.forge-vtt\.com\/[^/]+\/(systems\/ptu\/.*)$/i,
            (_match, systemPath) => {
                counter.count += 1;
                return systemPath;
            }
        );
    }
    if (Array.isArray(value)) {
        return value.map((entry) => normalizeForgeSystemAssets(entry, counter));
    }
    if (value && typeof value === "object") {
        return Object.fromEntries(
            Object.entries(value).map(([key, entry]) => [
                key,
                normalizeForgeSystemAssets(entry, counter),
            ])
        );
    }
    return value;
}

async function importPack(pack, inputPath) {
    if (!(await exists(inputPath))) {
        throw new Error(`Missing ${pack} export: ${inputPath}`);
    }

    const raw = await readFile(inputPath, "utf8");
    const exportData = JSON.parse(raw);
    if (exportData.type !== "Item") {
        throw new Error(`${pack} export type is ${exportData.type}, expected Item`);
    }
    if ((exportData.folders ?? []).length !== 0) {
        throw new Error(`${pack} export unexpectedly contains folders`);
    }

    const documents = exportData.items ?? [];
    const ids = new Set();
    for (const document of documents) {
        if (!/^[A-Za-z0-9]{16}$/.test(document._id ?? "")) {
            throw new Error(`${pack} document ${document.name} has an invalid _id`);
        }
        if (ids.has(document._id)) {
            throw new Error(`${pack} export contains duplicate ID ${document._id}`);
        }
        ids.add(document._id);
    }

    const assetCounter = { count: 0 };
    const referenceCounter = { count: 0 };
    const cleaned = documents
        .map((document) =>
            rewriteCompendiumReferences(
                normalizeForgeSystemAssets(cleanDocument(document), assetCounter),
                referenceCounter
            )
        )
        .sort((left, right) => left._id.localeCompare(right._id));
    const fileNameCounts = new Map();
    for (const document of cleaned) {
        const baseName = slugify(document.name);
        fileNameCounts.set(baseName, (fileNameCounts.get(baseName) ?? 0) + 1);
    }

    const destinationRoot = path.join(sourceRoot, pack);
    assertInside(sourceRoot, destinationRoot, `${pack} source pack`);
    await rm(destinationRoot, { recursive: true, force: true });
    await mkdir(destinationRoot, { recursive: true });
    for (const document of cleaned) {
        const baseName = slugify(document.name);
        const fileName = fileNameCounts.get(baseName) > 1
            ? `${baseName}--${document._id}.json`
            : `${baseName}.json`;
        await writeFile(
            path.join(destinationRoot, fileName),
            `${JSON.stringify(document, null, 2)}\n`
        );
    }

    const ruleCounts = cleaned.map((document) => document.system?.rules?.length ?? 0);
    return {
        source: path.basename(inputPath),
        sourceSha256: createHash("sha256").update(raw).digest("hex"),
        documents: cleaned.length,
        uniqueNames: new Set(cleaned.map((document) => document.name)).size,
        uniqueSlugs: new Set(cleaned.map((document) => document.system?.slug)).size,
        automatedDocuments: ruleCounts.filter((count) => count > 0).length,
        ruleElements: ruleCounts.reduce((total, count) => total + count, 0),
        normalizedForgeAssetUrls: assetCounter.count,
        rewrittenCompendiumReferences: referenceCounter.count,
    };
}

const report = {};
for (const [pack, inputPath] of Object.entries(inputs)) {
    report[pack] = await importPack(pack, inputPath);
}
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
