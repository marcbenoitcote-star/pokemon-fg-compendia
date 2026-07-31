import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ClassicLevel } from "classic-level";

const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(moduleRoot, "packs", "_source");
const manifest = JSON.parse(
    await readFile(path.join(moduleRoot, "module.json"), "utf8")
);

const TYPE_TO_COLLECTION = {
    ActiveEffect: "effects",
    Actor: "actors",
    Item: "items",
    JournalEntry: "journal",
    Macro: "macros",
    RollTable: "tables",
};

const COLLECTION_TO_EMBEDDED = {
    actors: "items",
    items: "effects",
    journal: "pages",
    tables: "results",
};

function assertInside(parent, target, label) {
    const relative = path.relative(path.resolve(parent), path.resolve(target));
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error(`${label} is outside the intended module directory: ${target}`);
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

function cleanPackEntry(value, { embedded = false } = {}) {
    delete value._key;
    if (value.ownership) value.ownership = { default: embedded ? -1 : 0 };
    delete value._stats?.compendiumSource;
    if (value._stats?.lastModifiedBy) {
        value._stats.lastModifiedBy = "ptubuilder000000";
    }
    delete value.flags?.core?.sourceId;
    delete value.flags?.importSource;
    delete value.flags?.exportSource;
    if (value.flags) {
        for (const [key, contents] of Object.entries(value.flags)) {
            if (
                contents &&
                typeof contents === "object" &&
                Object.keys(contents).length === 0
            ) {
                delete value.flags[key];
            }
        }
    }
}

const selectedPack = process.argv[2];
const packs = manifest.packs.filter(
    (pack) => !selectedPack || pack.name === selectedPack
);
if (selectedPack && packs.length === 0) {
    throw new Error(`Unknown pack ${selectedPack}`);
}

const results = [];
for (const pack of packs) {
    const collection = TYPE_TO_COLLECTION[pack.type];
    if (!collection) throw new Error(`Unsupported pack type ${pack.type}`);
    const embeddedKey = COLLECTION_TO_EMBEDDED[collection] ?? null;
    const source = path.join(sourceRoot, pack.name);
    const destination = path.join(moduleRoot, pack.path);
    assertInside(moduleRoot, source, "Pack source");
    assertInside(moduleRoot, destination, "Compiled pack");

    await rm(destination, { recursive: true, force: true });
    await mkdir(destination, { recursive: true });

    const options = { keyEncoding: "utf8", valueEncoding: "json" };
    const database = new ClassicLevel(destination, options);
    const documentsDatabase = database.sublevel(collection, options);
    const foldersDatabase = database.sublevel("folders", options);
    const embeddedDatabase = embeddedKey
        ? database.sublevel(`${collection}.${embeddedKey}`, options)
        : null;
    const documentsBatch = documentsDatabase.batch();
    const foldersBatch = foldersDatabase.batch();
    const embeddedBatch = embeddedDatabase?.batch();

    let documents = 0;
    let folders = 0;
    let embeddedDocuments = 0;
    for (const filePath of await walkJson(source)) {
        const document = JSON.parse(await readFile(filePath, "utf8"));
        if (!document._id) throw new Error(`Missing _id in ${filePath}`);
        if (path.basename(filePath) === "_folder.json") {
            cleanPackEntry(document);
            foldersBatch.put(document._id, document);
            folders += 1;
            continue;
        }

        cleanPackEntry(document);
        if (
            embeddedKey &&
            embeddedBatch &&
            Array.isArray(document[embeddedKey])
        ) {
            const seen = new Set();
            document[embeddedKey] = document[embeddedKey]
                .filter((embeddedDocument) => {
                    if (!embeddedDocument?._id || seen.has(embeddedDocument._id)) {
                        return false;
                    }
                    seen.add(embeddedDocument._id);
                    return true;
                })
                .map((embeddedDocument) => {
                    cleanPackEntry(embeddedDocument, { embedded: true });
                    embeddedBatch.put(
                        `${document._id}.${embeddedDocument._id}`,
                        embeddedDocument
                    );
                    embeddedDocuments += 1;
                    return embeddedDocument._id;
                });
        }
        documentsBatch.put(document._id, document);
        documents += 1;
    }

    await documentsBatch.write();
    await embeddedBatch?.write();
    await foldersBatch.write();
    await database.close();
    results.push({
        pack: pack.name,
        type: pack.type,
        documents,
        folders,
        embeddedDocuments,
    });
}

console.log(JSON.stringify(results, null, 2));
