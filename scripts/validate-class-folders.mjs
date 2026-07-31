import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const featsRoot = path.join(moduleRoot, "packs", "_source", "feats");

const expectedClasses = {
    "Glitch Bender": 7,
    Heartless: 5,
    Mentor: 8,
    Messiah: 5,
    Redeemer: 7,
    Signer: 5,
    Touched: 2,
    Usurper: 5,
    Hustler: 7,
    Mystic: 7,
    "Capture Specialist": 8,
    Branded: 1,
};

function classesOf(document) {
    const value = document.system?.class;
    if (Array.isArray(value)) return value;
    return typeof value === "string" && value ? [value] : [];
}

function belongsToClass(document, className) {
    return document.name === className || classesOf(document).includes(className);
}

async function collectJsonFiles(root) {
    const files = [];

    async function visit(directory) {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            const fullPath = path.join(directory, entry.name);
            if (entry.isDirectory()) await visit(fullPath);
            else if (entry.isFile() && entry.name.endsWith(".json")) files.push(fullPath);
        }
    }

    await visit(root);
    return files;
}

const files = await collectJsonFiles(featsRoot);
const folders = [];
const documents = [];

for (const filePath of files) {
    const document = JSON.parse(await readFile(filePath, "utf8"));
    const relativePath = path.relative(featsRoot, filePath);
    if (path.basename(filePath) === "_folder.json") folders.push({ relativePath, document });
    else documents.push({ relativePath, document });
}

const errors = [];
const results = {};

for (const [className, minimumCount] of Object.entries(expectedClasses)) {
    const matchingFolders = folders.filter(
        ({ document }) => document.name === className && !document.folder
    );
    if (matchingFolders.length !== 1) {
        errors.push(
            `${className}: expected one top-level folder, found ${matchingFolders.length}`
        );
        continue;
    }

    const folder = matchingFolders[0].document;
    const matchingDocuments = documents.filter(({ document }) =>
        belongsToClass(document, className)
    );
    const misplaced = matchingDocuments.filter(
        ({ document }) => document.folder !== folder._id
    );

    if (matchingDocuments.length < minimumCount) {
        errors.push(
            `${className}: expected at least ${minimumCount} documents, found ${matchingDocuments.length}`
        );
    }
    for (const entry of misplaced) {
        errors.push(
            `${className}: ${entry.document.name} is outside its folder (${entry.relativePath})`
        );
    }

    results[className] = {
        folderId: folder._id,
        documents: matchingDocuments.length,
        misplaced: misplaced.length,
    };
}

const output = {
    module: "pokemon-fg-compendia",
    classes: results,
    warnings: [],
    errors,
};

console.log(JSON.stringify(output, null, 2));
if (errors.length) process.exitCode = 1;
