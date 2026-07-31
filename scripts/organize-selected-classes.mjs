import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const featsRoot = path.join(moduleRoot, "packs", "_source", "feats");
const reportPath = path.join(moduleRoot, "reports", "class-folder-organization.json");

const classFolders = [
    { name: "Glitch Bender", directory: "glitch-bender" },
    { name: "Heartless", directory: "heartless" },
    { name: "Mentor", directory: "mentor" },
    { name: "Messiah", directory: "messiah" },
    { name: "Redeemer", directory: "redeemer" },
    { name: "Signer", directory: "signer" },
    { name: "Touched", directory: "touched" },
    { name: "Usurper", directory: "usurper" },
    { name: "Hustler", directory: "hustler" },
    { name: "Mystic", directory: "mystic" },
    { name: "Capture Specialist", directory: "capture-specialist" },
    { name: "Branded", directory: "branded" },
];

function getOption(name) {
    const prefix = `--${name}=`;
    const argument = process.argv.find((value) => value.startsWith(prefix));
    return argument ? path.resolve(argument.slice(prefix.length)) : null;
}

function classesOf(document) {
    const value = document.system?.class;
    if (Array.isArray(value)) return value;
    return typeof value === "string" && value ? [value] : [];
}

function belongsToClass(document, className) {
    return document.name === className || classesOf(document).includes(className);
}

function folderId(className) {
    return createHash("sha256")
        .update(`pokemon-fg-compendia:feats:${className}`)
        .digest("hex")
        .slice(0, 16);
}

function slugify(value) {
    return String(value)
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[’']/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

async function collectJsonFiles(root) {
    const files = [];

    async function visit(directory) {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            const fullPath = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                await visit(fullPath);
            } else if (entry.isFile() && entry.name.endsWith(".json")) {
                files.push(fullPath);
            }
        }
    }

    await visit(root);
    return files;
}

async function writeJson(filePath, value) {
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function makeFolder(className) {
    return {
        type: "Item",
        folder: null,
        name: className,
        color: null,
        sorting: "a",
        description: "",
        flags: {},
        _stats: {
            coreVersion: "13.351",
            systemId: "ptu",
            systemVersion: "4.4.3.37",
            createdTime: 1785470400000,
            modifiedTime: 1785470400000,
            lastModifiedBy: "ptubuilder000000",
        },
        _id: folderId(className),
    };
}

function chooseDestination(directory, document, occupied) {
    const preferred = `${slugify(document.system?.slug || document.name) || document._id}.json`;
    let destination = path.join(directory, preferred);

    if (occupied.has(destination.toLowerCase())) {
        destination = path.join(
            directory,
            `${slugify(document.system?.slug || document.name) || "feature"}--${document._id}.json`
        );
    }

    occupied.add(destination.toLowerCase());
    return destination;
}

const sourcePath = getOption("source");
if (!sourcePath) {
    throw new Error(
        "Missing --source=<Foundry feat export>. Example: npm run organize:classes -- --source=G:\\exports\\fvtt-Item-pack-ptu-feats.json"
    );
}

const sourceBuffer = await readFile(sourcePath);
const sourceExport = JSON.parse(sourceBuffer.toString("utf8"));
if (!Array.isArray(sourceExport.items)) {
    throw new Error(`The source export does not contain an items array: ${sourcePath}`);
}

const jsonFiles = await collectJsonFiles(featsRoot);
const currentDocuments = [];
const folderNamesById = new Map();

for (const filePath of jsonFiles) {
    const document = JSON.parse(await readFile(filePath, "utf8"));
    if (path.basename(filePath) === "_folder.json") {
        if (document._id) folderNamesById.set(document._id, document.name);
        continue;
    }
    currentDocuments.push({ filePath, document });
}

const currentById = new Map(
    currentDocuments.map((entry) => [entry.document._id, entry])
);
const sourceById = new Map(sourceExport.items.map((document) => [document._id, document]));
const report = {
    source: path.basename(sourcePath),
    sourceSha256: createHash("sha256").update(sourceBuffer).digest("hex"),
    sourceDocuments: sourceExport.items.length,
    sourceFolders: Array.isArray(sourceExport.folders) ? sourceExport.folders.length : 0,
    classes: {},
    totals: { moved: 0, added: 0, documents: 0 },
};

for (const definition of classFolders) {
    const targetDirectory = path.join(featsRoot, definition.directory);
    const targetFolder = makeFolder(definition.name);
    const existingFolderName = folderNamesById.get(targetFolder._id);
    const existingFolderCollision =
        existingFolderName && existingFolderName !== definition.name;

    if (existingFolderCollision) {
        throw new Error(`Folder ID collision for ${definition.name}: ${targetFolder._id}`);
    }

    await mkdir(targetDirectory, { recursive: true });
    await writeJson(path.join(targetDirectory, "_folder.json"), targetFolder);
    folderNamesById.set(targetFolder._id, definition.name);

    const currentMatches = currentDocuments.filter(({ document }) =>
        belongsToClass(document, definition.name)
    );
    const sourceMatches = sourceExport.items.filter((document) =>
        belongsToClass(document, definition.name)
    );

    const entries = [...currentMatches];
    for (const sourceDocument of sourceMatches) {
        if (!currentById.has(sourceDocument._id)) {
            entries.push({ filePath: null, document: structuredClone(sourceDocument) });
        }
    }

    const occupied = new Set();
    for (const entry of entries) {
        const previousPath = entry.filePath;
        const document = entry.document;
        document.folder = targetFolder._id;

        let destination;
        if (
            previousPath &&
            path.dirname(previousPath).toLowerCase() === targetDirectory.toLowerCase()
        ) {
            destination = previousPath;
            occupied.add(destination.toLowerCase());
        } else {
            destination = chooseDestination(targetDirectory, document, occupied);
        }

        await writeJson(destination, document);

        if (previousPath && path.resolve(previousPath) !== path.resolve(destination)) {
            await rm(previousPath);
            report.totals.moved += 1;
        } else if (!previousPath) {
            report.totals.added += 1;
        }
    }

    const sourceOnlyIds = sourceMatches
        .filter((document) => !currentById.has(document._id))
        .map((document) => document._id);

    report.classes[definition.name] = {
        folderId: targetFolder._id,
        documents: entries.length,
        added: sourceOnlyIds.length,
        names: entries.map(({ document }) => document.name).sort(),
    };
    report.totals.documents += entries.length;
}

for (const definition of classFolders) {
    const expected = sourceExport.items.filter((document) =>
        belongsToClass(document, definition.name)
    );
    if (!expected.length) {
        throw new Error(`No source documents found for ${definition.name}`);
    }
    for (const document of expected) {
        if (!sourceById.has(document._id)) {
            throw new Error(`Missing source document ${document._id} for ${definition.name}`);
        }
    }
}

await writeJson(reportPath, report);
console.log(JSON.stringify(report, null, 2));
