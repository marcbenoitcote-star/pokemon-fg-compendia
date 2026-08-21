import { createHash } from "node:crypto";
import {
    access,
    cp,
    mkdir,
    readFile,
    readdir,
    rm,
    stat,
    writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_ID = "pokemon-fg-compendia";
const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = path.join(moduleRoot, "packs", "_source");
const assetRoot = path.join(moduleRoot, "assets", "ptu");
const reportRoot = path.join(moduleRoot, "reports");

const PACK_TYPES = new Map([
    ["abilities", "Item"],
    ["books", "Item"],
    ["capabilities", "Item"],
    ["edges", "Item"],
    ["effects", "Item"],
    ["feats", "Item"],
    ["items", "Item"],
    ["journals", "JournalEntry"],
    ["macros", "Macro"],
    ["moves", "Item"],
    ["poke-edges", "Item"],
    ["rolltables", "RollTable"],
    ["runes", "Item"],
    ["species", "Item"],
]);

const ITEM_TYPE_PACKS = new Map([
    ["ability", "abilities"],
    ["capability", "capabilities"],
    ["condition", "effects"],
    ["edge", "edges"],
    ["effect", "effects"],
    ["pokeedge", "poke-edges"],
    ["species", "species"],
]);

const MIXED_WRAPPERS = new Map([
    ["PTR Ability", "abilities"],
    ["PTR Capabilities", "capabilities"],
    ["PTR Edge", "edges"],
    ["PTR Effects", "effects"],
    ["PTR Poke Edges", "poke-edges"],
    ["PTR Species", "species"],
]);

const LEGACY_UUID_REPLACEMENTS = new Map([
    [
        "Compendium.ptu.journals.JournalEntry.s1YUfOQAthLIQcyB",
        `Compendium.${MODULE_ID}.journals.JournalEntry.J4Ck0PpnMEnuX6Ri`,
    ],
    [
        "Compendium.ptu.moves.Item.DRbgw0eV6F1Dwt8s",
        `Compendium.${MODULE_ID}.moves.Item.YQop7srTB4Y9HXby`,
    ],
    [
        "Compendium.ptu.effects.Item.Fo1R9XuhY86iNDS3",
        `Compendium.${MODULE_ID}.effects.Item.Kf3ppOD8azbINWYI`,
    ],
    [
        "Compendium.ptu.effects.Item.zLTR70jozSjQ0rEQ",
        `Compendium.${MODULE_ID}.effects.Item.rpEJUZ4473WwmMFj`,
    ],
    [
        "Compendium.ptu.effects.Item.8hrggS6uF7Yw2ZSA",
        `Compendium.${MODULE_ID}.effects.Item.aLM0VRFHgTW83VVb`,
    ],
    [
        "Compendium.ptu.effects.Item.CxZ1EhXWMxv5LNsE",
        `Compendium.${MODULE_ID}.effects.Item.YQpWsKKQvkIO166i`,
    ],
    [
        "Compendium.ptu.abilities.Item.iYJf2zf0hH8wA6oh",
        `Compendium.${MODULE_ID}.abilities.Item.Goz1Rqatjh5n9Urf`,
    ],
    [
        "Compendium.ptu.abilities.Item.BhmXv3i1BPtAynFv",
        `Compendium.${MODULE_ID}.abilities.Item.3wARvbgIsw9No73c`,
    ],
    [
        "Compendium.ptu.capabilities.Item.XLC3GiG90uGbuvNg",
        `Compendium.${MODULE_ID}.capabilities.Item.logAsUHRFDbV5X4D`,
    ],
    [
        "Compendium.ptu.abilities.Item.1mMBmncywOEakBEy",
        "Compendium.ptu.abilities.Item.Ffay5qFH9fo9eONb",
    ],
    [
        "Compendium.ptu.effects.Item.a7IKyns1PcLLxFAT",
        `Compendium.${MODULE_ID}.effects.Item.sCluh0PnBWeGa17S`,
    ],
    [
        "Compendium.ptu.abilities.Item.aYAQn0kEw3HYv6Di",
        `Compendium.${MODULE_ID}.abilities.Item.0esfqwBGaKHC5Mvk`,
    ],
    [
        "Compendium.ptu.effects.Item.H0B45wcIdt4sqhx7",
        `Compendium.${MODULE_ID}.effects.Item.FGbleeding000001`,
    ],
    [
        "Compendium.ptu.rolltables.RollTable.Jz0g9IlGs00xj9u4",
        `Compendium.${MODULE_ID}.rolltables.RollTable.h7TBY9NoCo583kbG`,
    ],
    [
        "Compendium.ptu.rolltables.RollTable.dB2Tlm7zrNZ1D1j6",
        `Compendium.${MODULE_ID}.rolltables.RollTable.M321hRvnkMweyPdK`,
    ],
    [
        "Compendium.ptu.species.Item.slGNf5ombXxa9bXx",
        `Compendium.${MODULE_ID}.species.Item.P6BkMoPjQaOHBpJJ`,
    ],
    [
        "Compendium.ptu.species.Item.AkUbIjLrQphoMzHE",
        `Compendium.${MODULE_ID}.species.Item.5gDmecYHXK6pFVbW`,
    ],
    [
        "Compendium.ptu.species.Item.7dTTj1n7KYZ8jy2d",
        `Compendium.${MODULE_ID}.species.Item.U8PvC47LJ2nGeWqm`,
    ],
    [
        "Compendium.ptu.abilities.Item.5BOsny3rPB9iIWdH",
        `Compendium.${MODULE_ID}.abilities.Item.GNzdNaND9pLC6eS8`,
    ],
]);

const LEGACY_ROLLTABLE_RESULT_REPLACEMENTS = new Map([
    [
        "Compendium.ptu.items.Item.e5yHOYhPrWQb7TuJ",
        {
            uuid: "Compendium.ptu.items.Item.BcSWJ3xP76BCntBA",
            name: "TM100 - Confide",
        },
    ],
    [
        "Compendium.ptu.items.Item.0ulroEjEHZ2XYmGp",
        { uuid: "Compendium.ptu.items.Item.mSDoRkF5Rnt83jct" },
    ],
    [
        "Compendium.ptu.items.Item.LRHnUBR0WSzLXK9z",
        { uuid: "Compendium.ptu.items.Item.SG4PHlea6QrP9pIc" },
    ],
    [
        "Compendium.ptu.items.Item.oxTq82jdK9Ixqtry",
        { uuid: "Compendium.ptu.items.Item.cldpKweyjkk6GuLE" },
    ],
    [
        "Compendium.ptu.items.Item.dxL6ymJeJXsAu04Z",
        { uuid: "Compendium.ptu.items.Item.v4uAGDYjl2GqQ28j" },
    ],
    [
        "Compendium.ptu.items.Item.yKuIGuw3Vapbx3xB",
        { uuid: "Compendium.ptu.items.Item.CWJO8qhb40mihXLj" },
    ],
    [
        "Compendium.ptu.items.Item.7HztYEE7arwtw7Av",
        { uuid: "Compendium.ptu.items.Item.7DyUOQnYFrs93o0E" },
    ],
    [
        "Compendium.ptu.items.Item.dOWdIeL7qicLYlpO",
        { uuid: "Compendium.ptu.items.Item.Q37KiOiSac2NfiLQ" },
    ],
    [
        "Compendium.ptu.items.Item.6JjgFm4QCAPj04Mp",
        { uuid: "Compendium.ptu.items.Item.gWGYuGfVP2ModkHs" },
    ],
    [
        "Compendium.ptu.items.Item.921EgFwh8DqoBB2B",
        { uuid: "Compendium.ptu.items.Item.4nPJQzhiMIXFVVvY" },
    ],
    [
        "Compendium.ptu.items.Item.FTJExsiK9w7h1MHx",
        { uuid: "Compendium.ptu.items.Item.pvhW1gHnRKM3BBsD" },
    ],
    [
        "Compendium.ptu.items.Item.nVLb2lA3ESvKNPT4",
        { uuid: "Compendium.ptu.items.Item.L5cqGJAVSGu74uNi" },
    ],
    [
        "Compendium.ptu.items.Item.H1YMvnd4rb0b8PfX",
        { uuid: "Compendium.ptu.items.Item.iO7RoxqKFRQfAHF8" },
    ],
    [
        "Compendium.ptu.items.Item.1nt6nFdKvhNnR8ko",
        { uuid: "Compendium.ptu.items.Item.Gsmx5zKcB5dUXox9" },
    ],
    [
        "Compendium.ptu.items.Item.F1hIRiQsbIJwLhgV",
        { uuid: "Compendium.ptu.items.Item.PTStuOpGeF7bXoVV" },
    ],
    [
        "Compendium.ptu.items.Item.aGDQTi7VCWAGUI4T",
        { uuid: "Compendium.ptu.items.Item.cVO9C8k9NlXCwms5" },
    ],
    [
        "Compendium.ptu.items.Item.PdEgCjU5VJK7N5Ge",
        { uuid: "Compendium.ptu.items.Item.Yy9xzFTRPCGauYwZ" },
    ],
    [
        "Compendium.ptu.items.Item.vI3EJBLUJl3dBlX5",
        { uuid: "Compendium.ptu.items.Item.Nl04IcEwNWLpdWdQ" },
    ],
    [
        "Compendium.ptu.items.Item.GOyoG2pRMuWN6aqg",
        { uuid: "Compendium.ptu.items.Item.fgWaeZdv0xefVFSy" },
    ],
    [
        "Compendium.ptu.items.Item.olwHAQSfEcyq29CI",
        { uuid: "Compendium.ptu.items.Item.7Zm59v4MyzNal1wn" },
    ],
    [
        "Compendium.ptu.items.Item.tTx2mK1ETV58YKcz",
        { uuid: "Compendium.ptu.items.Item.ft3o9zxRVH9xLiHm" },
    ],
    [
        "Compendium.ptu.items.Item.82LB5LHzs54bx6Ra",
        { uuid: "Compendium.ptu.items.Item.sDD1Fw7m3yHrG3eh" },
    ],
    [
        "Compendium.ptu.items.Item.dvLSj0jYnKMr4z5t",
        { uuid: "Compendium.ptu.items.Item.hleyxA5Ddg316gtP" },
    ],
    [
        "Compendium.ptu.items.Item.TAA6d7foE5HY69GT",
        { uuid: "Compendium.ptu.items.Item.VyYhlStgdgtFzlJP" },
    ],
    [
        "Compendium.ptu.items.Item.XorM8HHEY9Uj2qk1",
        { uuid: "Compendium.ptu.items.Item.52amWo5mtreKhvtY" },
    ],
    [
        "Compendium.ptu.items.Item.RMOL9Ypv28aPytNu",
        { uuid: "Compendium.ptu.items.Item.FiSEz08UMrdGucrI" },
    ],
    [
        "Compendium.ptu.items.Item.91Ep8OIG02zZ4kNc",
        { uuid: "Compendium.ptu.items.Item.LkN4yjyOWajGb9Jl" },
    ],
    [
        "Compendium.ptu.items.Item.xAZjeQqDsiep3ZTB",
        { uuid: "Compendium.ptu.items.Item.lYHEtc8w0dqwDKhw" },
    ],
    [
        "Compendium.ptu.items.Item.IzbykjkDPBIj9zU8",
        { uuid: "Compendium.ptu.items.Item.ZvFda9UQHaSwMC10" },
    ],
    [
        "Compendium.ptu.items.Item.LaksxDLvuSX517LO",
        { uuid: "Compendium.ptu.items.Item.9iPo4wmaovbi3vII" },
    ],
    [
        "Compendium.ptu.items.Item.9ZKe1BrRyGAwxgWz",
        { uuid: "Compendium.ptu.items.Item.5otJqkCQ5UFmClJY" },
    ],
    [
        "Compendium.ptu.items.Item.aeMvdi1I1X1mZS0p",
        { uuid: "Compendium.ptu.items.Item.Z648NIULVLpIBTju" },
    ],
]);

const GENERATED_BLEEDING_CONDITION = {
    name: "Bleeding",
    type: "condition",
    img: "icons/svg/blood.svg",
    system: {
        origin: "Pokemon FG Compendia",
        effect:
            "Lose 1 Tick of Hit Points at the end of the turn, or 2 Ticks after a Heavy Shift. Healing received is halved. The ptr1e-status-afflictions module automates the damage and immunity rules when enabled.",
        snippet: "",
        rules: [],
        enabled: true,
        slug: "bleeding",
        schema: {
            version: 0.11,
            lastMigration: {
                datetime: "2026-07-30T00:00:00.000Z",
                version: {
                    schema: null,
                    foundry: "13.351",
                    system: "4.4.3.37",
                },
            },
        },
        referenceEffect: "",
        source: { value: "Pokemon FG" },
        stackSlugs: false,
        keywords: [],
        duration: { value: 0, unit: "unlimited", expiry: null },
        value: { isValued: false, value: 1, autoIncrement: false },
        references: { children: [], overrides: [], overriddenBy: [] },
        overrides: [],
        persistent: null,
        name: "",
        tokenIcon: { show: true },
        contentSet: "",
        replacesSlug: "",
    },
    folder: null,
    _id: "FGbleeding000001",
    effects: [],
    sort: 0,
    ownership: { default: 0 },
    flags: {},
    _stats: {
        systemId: "ptu",
        systemVersion: "4.4.3.37",
        coreVersion: "13.351",
        createdTime: 1785376800000,
        modifiedTime: 1785376800000,
        lastModifiedBy: "ptubuilder000000",
        duplicateSource: null,
        exportSource: null,
    },
};

function getOption(name, fallback) {
    const prefix = `--${name}=`;
    const argument = process.argv.find((value) => value.startsWith(prefix));
    return path.resolve(argument ? argument.slice(prefix.length) : fallback);
}

const projectParent = path.dirname(moduleRoot);
const exportRoot = "E:\\Téléchargement Internet\\Year of monster";
const inputs = {
    books: getOption(
        "books",
        path.join(exportRoot, "fvtt-Item-pack-ptu-book.json")
    ),
    mixed: getOption(
        "mixed",
        path.join(exportRoot, "fvtt-Item-pack-ptu-compendium-a-mettre-en-place.json")
    ),
    items: getOption(
        "items",
        path.join(exportRoot, "fvtt-Item-pack-ptu-compendium-ptr-items.json")
    ),
    journals: getOption(
        "journals",
        path.join(
            exportRoot,
            "fvtt-JournalEntry-pack-ptu-compendium-ptr-journals.json"
        )
    ),
    moves: getOption(
        "moves",
        path.join(exportRoot, "fvtt-Item-pack-ptu-compendium-ptr-moves.json")
    ),
    rolltables: getOption(
        "rolltables",
        path.join(
            exportRoot,
            "fvtt-RollTable-pack-ptu-compendium-ptr-rolltables.json"
        )
    ),
    macros: getOption(
        "macros",
        path.join(exportRoot, "fvtt-Macro-pack-ptu-macros.json")
    ),
    runes: getOption(
        "runes",
        path.join(
            projectParent,
            "rune-compendium-completion",
            "outputs",
            "fvtt-Item-pack-ptu-rune-rule-elements.json"
        )
    ),
};
const systemRoot = getOption(
    "system-root",
    path.join(projectParent, "PTR - Pokemon FG Systeme")
);
const upstreamRoot = getOption("upstream-root", path.join(projectParent, "ptr1e"));

function assertInside(parent, target, label) {
    const relative = path.relative(path.resolve(parent), path.resolve(target));
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error(`${label} is outside the intended project directory: ${target}`);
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

async function sha256(filePath) {
    return createHash("sha256").update(await readFile(filePath)).digest("hex");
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

function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
        Object.keys(value)
            .sort()
            .map((key) => [key, canonicalize(value[key])])
    );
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

function comparable(value) {
    return JSON.stringify(canonicalize(value));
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

function createPackState() {
    return {
        documents: new Map(),
        folders: new Map(),
        sources: new Set(),
    };
}

const packStates = new Map(
    [...PACK_TYPES.keys()].map((pack) => [pack, createPackState()])
);

function addFolder(pack, folder, source) {
    if (!folder?._id) throw new Error(`Folder without _id in ${source}`);
    const state = packStates.get(pack);
    const cleaned = cleanDocument(folder);
    const existing = state.folders.get(cleaned._id);
    if (existing && comparable(existing) !== comparable(cleaned)) {
        throw new Error(`Conflicting folder ${cleaned._id} in pack ${pack}`);
    }
    state.folders.set(cleaned._id, cleaned);
    state.sources.add(source);
}

function addDocument(pack, document, source) {
    if (!document?._id) throw new Error(`Document without _id in ${source}`);
    const state = packStates.get(pack);
    const cleaned = cleanDocument(document);
    const existing = state.documents.get(cleaned._id);
    if (existing && comparable(existing) !== comparable(cleaned)) {
        throw new Error(`Conflicting document ${cleaned._id} in pack ${pack}`);
    }
    state.documents.set(cleaned._id, cleaned);
    state.sources.add(source);
}

function getFolderChain(folderId, folderById) {
    const chain = [];
    const seen = new Set();
    while (folderId) {
        if (seen.has(folderId)) throw new Error(`Folder cycle at ${folderId}`);
        seen.add(folderId);
        const folder = folderById.get(folderId);
        if (!folder) throw new Error(`Missing folder ${folderId}`);
        chain.unshift(folder);
        folderId = folder.folder;
    }
    return chain;
}

async function loadExport(filePath) {
    const raw = await readFile(filePath, "utf8");
    return {
        data: JSON.parse(raw),
        hash: createHash("sha256").update(raw).digest("hex"),
        basename: path.basename(filePath),
    };
}

function importDirectExport(loaded, pack) {
    const { data, basename } = loaded;
    for (const folder of data.folders ?? []) addFolder(pack, folder, basename);
    for (const document of data.items ?? []) addDocument(pack, document, basename);
}

function importMixedExport(loaded) {
    const { data, basename } = loaded;
    const folderById = new Map(
        (data.folders ?? []).map((folder) => [folder._id, folder])
    );

    for (const folder of data.folders ?? []) {
        const chain = getFolderChain(folder._id, folderById);
        const wrapper = chain[0];
        const pack = MIXED_WRAPPERS.get(wrapper?.name);
        if (!pack || wrapper._id === folder._id) continue;
        const output = structuredClone(folder);
        if (output.folder === wrapper._id) output.folder = null;
        addFolder(pack, output, basename);
    }

    for (const document of data.items ?? []) {
        const inferredPack = ITEM_TYPE_PACKS.get(document.type);
        if (!inferredPack) {
            throw new Error(
                `Unsupported mixed Item type ${JSON.stringify(document.type)} ` +
                    `for ${document.name}`
            );
        }
        const chain = document.folder
            ? getFolderChain(document.folder, folderById)
            : [];
        const wrapperPack = MIXED_WRAPPERS.get(chain[0]?.name);
        if (wrapperPack && wrapperPack !== inferredPack) {
            throw new Error(
                `Folder/type mismatch for ${document.name}: ${wrapperPack} vs ${inferredPack}`
            );
        }
        const output = structuredClone(document);
        if (chain[0] && output.folder === chain[0]._id) output.folder = null;
        addDocument(inferredPack, output, basename);
    }
}

function buildFolderPaths(pack, folders) {
    const childrenByParentAndSlug = new Map();
    for (const folder of folders.values()) {
        const parent = folder.folder ?? "(root)";
        const key = `${parent}\0${slugify(folder.name)}`;
        const siblings = childrenByParentAndSlug.get(key) ?? [];
        siblings.push(folder._id);
        childrenByParentAndSlug.set(key, siblings);
    }

    const cache = new Map();
    const visiting = new Set();
    function build(folderId) {
        if (!folderId) return "";
        if (cache.has(folderId)) return cache.get(folderId);
        if (visiting.has(folderId)) {
            throw new Error(`Folder cycle in ${pack} at ${folderId}`);
        }
        visiting.add(folderId);
        const folder = folders.get(folderId);
        if (!folder) throw new Error(`Missing parent folder ${folderId} in ${pack}`);
        const parentPath = build(folder.folder);
        const siblingKey = `${folder.folder ?? "(root)"}\0${slugify(folder.name)}`;
        const hasCollision = (childrenByParentAndSlug.get(siblingKey) ?? []).length > 1;
        const segment = hasCollision
            ? `${slugify(folder.name)}--${folder._id}`
            : slugify(folder.name);
        const result = parentPath ? path.join(parentPath, segment) : segment;
        cache.set(folderId, result);
        visiting.delete(folderId);
        return result;
    }

    for (const folderId of folders.keys()) build(folderId);
    return cache;
}

async function writePackSources(pack, state) {
    const packRoot = path.join(sourceRoot, pack);
    await mkdir(packRoot, { recursive: true });
    const folderPaths = buildFolderPaths(pack, state.folders);

    for (const folder of [...state.folders.values()].sort((a, b) =>
        a._id.localeCompare(b._id)
    )) {
        const folderPath = folderPaths.get(folder._id);
        const destination = path.join(packRoot, folderPath, "_folder.json");
        await mkdir(path.dirname(destination), { recursive: true });
        await writeFile(destination, `${JSON.stringify(folder, null, 2)}\n`);
    }

    const documents = [...state.documents.values()]
        .sort((a, b) => a._id.localeCompare(b._id))
        .map((document) => {
            const directory = document.folder
                ? folderPaths.get(document.folder)
                : "";
            if (document.folder && directory === undefined) {
                throw new Error(
                    `${pack}.${document._id} points to missing folder ${document.folder}`
                );
            }
            return {
                document,
                directory,
                baseName: slugify(document.name)
            };
        });
    const pathGroups = new Map();
    for (const entry of documents) {
        const collisionKey = `${entry.directory}\0${entry.baseName}`;
        const group = pathGroups.get(collisionKey) ?? [];
        group.push(entry.document._id);
        pathGroups.set(collisionKey, group);
    }

    for (const { document, directory, baseName } of documents) {
        const collisionKey = `${directory}\0${baseName}`;
        const fileName = pathGroups.get(collisionKey).length > 1
            ? `${baseName}--${document._id}.json`
            : `${baseName}.json`;
        const destination = path.join(packRoot, directory, fileName);
        await mkdir(path.dirname(destination), { recursive: true });
        await writeFile(destination, `${JSON.stringify(document, null, 2)}\n`);
    }
}

function rewriteStrings(value, replacements, counters) {
    if (typeof value === "string") {
        let output = value.replace(
            /^https:\/\/assets\.forge-vtt\.com\/[^/]+\/(systems\/ptu\/.*)$/i,
            (_match, systemPath) => {
                counters.normalizedForgeAssets += 1;
                return systemPath;
            }
        );
        const fullUuid =
            /Compendium\.([a-z0-9_-]+)\.([a-z0-9_-]+)\.(ActiveEffect|Actor|Item|JournalEntry|Macro|RollTable)\.([A-Za-z0-9]{16})/gi;
        output = output.replace(
            fullUuid,
            (match, _packageId, _collection, _documentType, id) => {
                const replacement = replacements.get(id);
                if (!replacement) return match;
                const expected =
                    `Compendium.${MODULE_ID}.${replacement.pack}.` +
                    `${replacement.documentType}.${id}`;
                if (match === expected) return match;
                counters.references += 1;
                return expected;
            }
        );

        const legacyUuid =
            /Compendium\.([a-z0-9_-]+)\.([a-z0-9_-]+)\.([A-Za-z0-9]{16})(?![A-Za-z0-9.])/gi;
        output = output.replace(legacyUuid, (match, _packageId, _collection, id) => {
            const replacement = replacements.get(id);
            if (!replacement) return match;
            counters.references += 1;
            return (
                `Compendium.${MODULE_ID}.${replacement.pack}.` +
                `${replacement.documentType}.${id}`
            );
        });
        return output;
    }
    if (Array.isArray(value)) {
        return value.map((entry) => rewriteStrings(entry, replacements, counters));
    }
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
        Object.entries(value).map(([key, entry]) => [
            key,
            rewriteStrings(entry, replacements, counters),
        ])
    );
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

function collectSystemAssetPaths(value, results = new Set()) {
    const pattern =
        /(?<![A-Za-z0-9._-])\/?systems\/ptu\/[^"'<>?#\s)]+\.(?:webp|png|jpe?g|gif|svg)/gi;
    for (const string of collectStrings(value)) {
        for (const match of string.matchAll(pattern)) results.add(match[0]);
    }
    return results;
}

async function localAssetCandidate(root, relativePath) {
    const decoded = decodeURIComponent(relativePath);
    const candidates = [
        path.join(root, decoded),
        path.join(root, "static", decoded),
    ];
    for (const candidate of candidates) {
        if ((await exists(candidate)) && (await stat(candidate)).isFile()) return candidate;
    }
    return null;
}

async function applySpeciesSpriteImages(objects) {
    const copied = [];
    const unresolved = [];
    const correctedSpecies = [];
    for (const [filePath, value] of objects) {
        const relative = path.relative(sourceRoot, filePath);
        if (
            relative.startsWith("..") ||
            relative.split(path.sep)[0] !== "species" ||
            path.basename(filePath) === "_folder.json"
        ) {
            continue;
        }

        let number = value.system?.number;
        if (value.name === "Undead Kabutops" && number === 6005) {
            number = 6006;
            value.system.number = number;
            correctedSpecies.push({
                name: value.name,
                field: "system.number",
                from: 6005,
                to: 6006,
                reason: "Use the dedicated 6006 sprite supplied for Undead Kabutops.",
            });
        }
        if (!Number.isInteger(number)) {
            unresolved.push({
                species: value.name,
                reason: "missing-integer-species-number",
            });
            continue;
        }

        const normalized = `images/sprites/${number}.webp`;
        const source = await localAssetCandidate(
            systemRoot,
            normalized.replaceAll("/", path.sep)
        );
        if (!source) {
            unresolved.push({
                species: value.name,
                number,
                reason: "missing-local-species-sprite",
            });
            continue;
        }

        const destination = path.join(
            assetRoot,
            normalized.replaceAll("/", path.sep)
        );
        assertInside(assetRoot, destination, "Species sprite destination");
        await mkdir(path.dirname(destination), { recursive: true });
        await cp(source, destination);
        const modulePath = `modules/${MODULE_ID}/assets/ptu/${normalized}`;
        value.img = modulePath;
        copied.push({
            species: value.name,
            number,
            modulePath,
            source: path.relative(systemRoot, source).replaceAll("\\", "/"),
            sha256: await sha256(source),
        });
    }
    return { copied, unresolved, correctedSpecies };
}

async function prepareAssetReplacements(objects) {
    const paths = new Set();
    for (const value of objects.values()) collectSystemAssetPaths(value, paths);

    const replacements = new Map();
    const copied = [];
    const unresolved = [];
    for (const original of [...paths].sort()) {
        const normalized = original.replace(/^\/?systems\/ptu\//i, "");
        const decoded = decodeURIComponent(normalized).replaceAll("/", path.sep);
        if (
            decoded.split(path.sep).includes("..") ||
            path.isAbsolute(decoded)
        ) {
            unresolved.push({ path: original, reason: "unsafe-relative-path" });
            continue;
        }
        const fgSource = await localAssetCandidate(systemRoot, decoded);
        const upstreamSource = await localAssetCandidate(upstreamRoot, decoded);
        if (!fgSource) {
            unresolved.push({ path: original, reason: "missing-local-source" });
            continue;
        }

        const differsFromUpstream =
            !upstreamSource || (await sha256(fgSource)) !== (await sha256(upstreamSource));
        if (!differsFromUpstream) continue;

        const destination = path.join(assetRoot, decoded);
        assertInside(assetRoot, destination, "Asset destination");
        await mkdir(path.dirname(destination), { recursive: true });
        await cp(fgSource, destination);
        const modulePath =
            `modules/${MODULE_ID}/assets/ptu/` + normalized.replaceAll("\\", "/");
        replacements.set(original, modulePath);
        copied.push({
            original,
            modulePath,
            source: path.relative(systemRoot, fgSource).replaceAll("\\", "/"),
            sha256: await sha256(fgSource),
        });
    }
    return { replacements, copied, unresolved };
}

function applyLiteralReplacements(value, replacements, counter) {
    if (typeof value === "string") {
        let output = value;
        for (const [from, to] of replacements) {
            if (!output.includes(from)) continue;
            output = output.split(from).join(to);
            counter.count += 1;
        }
        return output;
    }
    if (Array.isArray(value)) {
        return value.map((entry) =>
            applyLiteralReplacements(entry, replacements, counter)
        );
    }
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
        Object.entries(value).map(([key, entry]) => [
            key,
            applyLiteralReplacements(entry, replacements, counter),
        ])
    );
}

function repairRollTableResults(value, counter) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
        for (const entry of value) repairRollTableResults(entry, counter);
        return;
    }
    if (typeof value.documentUuid === "string") {
        const replacement = LEGACY_ROLLTABLE_RESULT_REPLACEMENTS.get(
            value.documentUuid
        );
        if (replacement) {
            value.documentUuid = replacement.uuid;
            if (replacement.name) value.name = replacement.name;
            counter.count += 1;
        }
    }
    for (const entry of Object.values(value)) {
        repairRollTableResults(entry, counter);
    }
}

function repairMissingStarStrikeChoice(value, corrections) {
    if (value?.system?.slug !== "path-of-the-celestial") return;
    const missingUuid = "Compendium.ptu.moves.Item.gnbUY2mjZTAWNKH0";
    let removed = 0;
    for (const rule of value.system.rules ?? []) {
        if (rule.key !== "ChoiceSet" || !Array.isArray(rule.choices)) continue;
        const before = rule.choices.length;
        rule.choices = rule.choices.filter((choice) => choice.value !== missingUuid);
        removed += before - rule.choices.length;
    }
    if (removed === 0) return;
    const notice =
        "\n\nManual note: Star Strike (Celestial) is named in this Feature, but its Move definition was absent from every supplied export. It is therefore not offered by the automated ChoiceSet until its original mechanics are provided.";
    if (!value.system.effect.includes("Manual note: Star Strike")) {
        value.system.effect += notice;
    }
    corrections.push({
        name: value.name,
        field: "system.rules.ChoiceSet.choices",
        removedChoices: removed,
        reason:
            "Removed an orphan Star Strike UUID while preserving the option as an explicit manual note.",
    });
}

for (const [name, filePath] of Object.entries(inputs)) {
    if (!(await exists(filePath))) {
        throw new Error(`Missing ${name} export: ${filePath}`);
    }
}
for (const pack of ["feats", "poke-edges"]) {
    const source = path.join(systemRoot, "packs", "_source", pack);
    if (!(await exists(source))) throw new Error(`Missing cleaned ${pack}: ${source}`);
}

assertInside(moduleRoot, sourceRoot, "Compendium source root");
assertInside(moduleRoot, assetRoot, "Asset root");
await rm(sourceRoot, { recursive: true, force: true });
await rm(assetRoot, { recursive: true, force: true });
await mkdir(sourceRoot, { recursive: true });
await mkdir(assetRoot, { recursive: true });
await mkdir(reportRoot, { recursive: true });

const loadedInputs = {};
for (const [name, filePath] of Object.entries(inputs)) {
    loadedInputs[name] = await loadExport(filePath);
}

importMixedExport(loadedInputs.mixed);
importDirectExport(loadedInputs.books, "books");
importDirectExport(loadedInputs.items, "items");
importDirectExport(loadedInputs.journals, "journals");
importDirectExport(loadedInputs.moves, "moves");
importDirectExport(loadedInputs.rolltables, "rolltables");
importDirectExport(loadedInputs.macros, "macros");
importDirectExport(loadedInputs.runes, "runes");
addDocument(
    "effects",
    GENERATED_BLEEDING_CONDITION,
    "generated-official-compatibility"
);

for (const [pack, state] of packStates) await writePackSources(pack, state);

for (const pack of ["feats", "poke-edges"]) {
    const source = path.join(systemRoot, "packs", "_source", pack);
    const destination = path.join(sourceRoot, pack);
    await rm(destination, { recursive: true, force: true });
    await cp(source, destination, { recursive: true });
}

const sourceFiles = [];
for (const pack of PACK_TYPES.keys()) {
    for (const filePath of await walkJson(path.join(sourceRoot, pack))) {
        sourceFiles.push({ pack, filePath });
    }
}

const objects = new Map();
const idToPacks = new Map();
for (const { pack, filePath } of sourceFiles) {
    const value = JSON.parse(await readFile(filePath, "utf8"));
    objects.set(filePath, value);
    if (path.basename(filePath) === "_folder.json" || !value._id) continue;
    const entries = idToPacks.get(value._id) ?? new Set();
    entries.add(pack);
    idToPacks.set(value._id, entries);
}

const ambiguousIds = [...idToPacks]
    .filter(([, packs]) => packs.size > 1)
    .map(([id, packs]) => ({ id, packs: [...packs] }));
if (ambiguousIds.length > 0) {
    throw new Error(
        `Document IDs occur in multiple module packs: ${JSON.stringify(
            ambiguousIds.slice(0, 20)
        )}`
    );
}

const referenceReplacements = new Map();
for (const [id, packs] of idToPacks) {
    const [pack] = packs;
    referenceReplacements.set(id, {
        pack,
        documentType: PACK_TYPES.get(pack),
    });
}

const counters = { references: 0, normalizedForgeAssets: 0 };
for (const [filePath, value] of objects) {
    objects.set(filePath, rewriteStrings(value, referenceReplacements, counters));
}

const compatibilityCorrections = [];
const rollTableReferenceCounter = { count: 0 };
const legacyUuidCounter = { count: 0 };
for (const [filePath, value] of objects) {
    repairRollTableResults(value, rollTableReferenceCounter);
    repairMissingStarStrikeChoice(value, compatibilityCorrections);
    const rewritten = applyLiteralReplacements(
        value,
        LEGACY_UUID_REPLACEMENTS,
        legacyUuidCounter
    );
    if (
        rewritten?.type === "species" &&
        rewritten.name === "Delta Brionne" &&
        rewritten.system?.slug === "delta"
    ) {
        rewritten.system.slug = "delta-brionne";
        compatibilityCorrections.push({
            name: rewritten.name,
            field: "system.slug",
            from: "delta",
            to: "delta-brionne",
            reason: "Restore the species slug used by its evolution references.",
        });
    }
    objects.set(filePath, rewritten);
}

const speciesSpriteResult = await applySpeciesSpriteImages(objects);
const assetResult = await prepareAssetReplacements(objects);
const assetCounter = { count: 0 };
for (const [filePath, value] of objects) {
    const rewritten = applyLiteralReplacements(
        value,
        assetResult.replacements,
        assetCounter
    );
    objects.set(filePath, rewritten);
    await writeFile(filePath, `${JSON.stringify(rewritten, null, 2)}\n`);
}

const packCounts = {};
for (const [pack] of PACK_TYPES) {
    const files = await walkJson(path.join(sourceRoot, pack));
    packCounts[pack] = {
        documents: files.filter((file) => path.basename(file) !== "_folder.json")
            .length,
        folders: files.filter((file) => path.basename(file) === "_folder.json")
            .length,
    };
}

const report = {
    module: MODULE_ID,
    sourceExports: Object.fromEntries(
        Object.entries(loadedInputs).map(([name, loaded]) => [
            name,
            {
                file: loaded.basename,
                sha256: loaded.hash,
                documents: loaded.data.items?.length ?? 0,
                folders: loaded.data.folders?.length ?? 0,
            },
        ])
    ),
    cleanedSystemPacks: {
        feats: path.relative(projectParent, path.join(systemRoot, "packs", "_source", "feats")),
        "poke-edges": path.relative(
            projectParent,
            path.join(systemRoot, "packs", "_source", "poke-edges")
        ),
    },
    packCounts,
    rewrittenReferences: counters.references,
    normalizedForgeAssetUrls: counters.normalizedForgeAssets,
    repairedLegacyUuidStrings: legacyUuidCounter.count,
    repairedRollTableResults: rollTableReferenceCounter.count,
    rewrittenAssetOccurrences: assetCounter.count,
    speciesSprites: speciesSpriteResult.copied,
    speciesSpriteIssues: speciesSpriteResult.unresolved,
    contentCorrections: [
        ...speciesSpriteResult.correctedSpecies,
        ...compatibilityCorrections,
    ],
    copiedAssets: assetResult.copied,
    unresolvedSystemAssets: assetResult.unresolved,
};

await writeFile(
    path.join(reportRoot, "content-summary.json"),
    `${JSON.stringify(report, null, 2)}\n`
);
console.log(JSON.stringify(report, null, 2));
