import { createHash } from "node:crypto";
import {
    mkdir,
    readFile,
    readdir,
    rm,
    writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ClassicLevel } from "classic-level";

const MODULE_ID = "pokemon-fg-compendia";
const OFFICIAL_VERSION = "4.4.3.37";
const APPLY = process.argv.includes("--apply");
const moduleRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.dirname(moduleRoot);
const featRoot = path.join(moduleRoot, "packs", "_source", "feats");
const moveRoot = path.join(moduleRoot, "packs", "_source", "moves");
const effectRoot = path.join(moduleRoot, "packs", "_source", "effects");
const automationRoot = path.join(effectRoot, "udt-move-automation");
const reportPath = path.join(moduleRoot, "reports", "udt-move-grant-audit.json");
const officialRoot = path.join(
    projectRoot,
    `official-righthandofvecna-${OFFICIAL_VERSION}`,
    "system"
);

const UDT_ROOTS = [
    "1-class-league-battle-udt",
    "1-elementalist-class-udt",
    "1-fighter-class-udt",
    "1-professional-class-udt",
    "1-supernatural-class-udt",
];

const MOVE_ALIASES = new Map(
    Object.entries({
        "baleful bunker": "baneful bunker",
        "cleansing flame": "cleansing flames",
        "cleasing aurora": "cleansing aurora",
        "feather sotrm": "feather storm",
        "fell stringer": "fell stinger",
        "gleaming 0re": "gleaming ore",
        "high jump kick": "high jump kick",
        hypervoice: "hyper voice",
        "magnic flux": "magnetic flux",
        "plasma fist": "plasma fists",
        "psychic sotrm": "psychic storm",
        "sandy terrain": "sandy field",
        "seimic toss": "seismic toss",
        subsitute: "substitute",
        strenght: "strength",
        "strenght sap": "strength sap",
        "supernove": "supernova",
        "tidal surges": "tidal surge",
    })
);

const PATH_ALIASES = new Map(
    Object.entries({
        archor: "anchor",
        distortion: "distorsion",
        gradidea: "gracidea",
    })
);

const IGNORED_ANNOTATIONS = new Set([
    "weather playtest",
]);

const WAYFARER_TERRAINS = [
    {
        value: "grassland-forest",
        label: "Grassland or Forest",
        capabilities: ["naturewalk-grassland", "naturewalk-forest"],
        tier1: ["Magical Leaf", "Grassy Terrain", "Grass Whistle"],
        tier2: ["Energy Ball", "Floral Burst", "Ingrain"],
    },
    {
        value: "wetlands-ocean",
        label: "Wetlands or Ocean",
        capabilities: ["naturewalk-wetlands", "naturewalk-ocean"],
        tier1: ["Water Pulse", "Aqua Ring", "Water Sport"],
        tier2: ["Aqua Infusion", "Muddy Water", "Whirlpool"],
    },
    {
        value: "mountain-cave",
        label: "Mountain or Cave",
        capabilities: ["naturewalk-mountain", "naturewalk-cave"],
        tier1: ["Crystal Rupture", "Tar Shot", "Stealth Rock"],
        tier2: ["Crystalize", "Gleaming Ore", "Tar Blast"],
    },
    {
        value: "tundra",
        label: "Tundra",
        capabilities: ["naturewalk-tundra"],
        tier1: ["Aurora Beam", "Frozen Terrain", "Haze"],
        tier2: ["Ice Beam", "Aurora Veil", "Cleasing Aurora"],
    },
    {
        value: "desert",
        label: "Desert",
        capabilities: ["naturewalk-desert"],
        tier1: ["Dust Cloud", "Quicksand", "Sandy Terrain"],
        tier2: ["Shifting Soil", "Shore Up", "Sinkhole"],
    },
    {
        value: "urban",
        label: "Urban",
        capabilities: ["naturewalk-urban"],
        tier1: ["Electric Terrain", "Ion Deluge", "Shock Wave"],
        tier2: ["Rising Voltage", "Ion Capture", "Magnic Flux"],
    },
    {
        value: "space",
        label: "Space",
        capabilities: ["naturewalk-space"],
        tier1: ["Cosmic Power", "Misty Terrain", "Psychic Terrain"],
        tier2: ["Expanding Force", "Misty Eruption", "Moonlight"],
    },
];

const WAYFARER_NATUREWALKS = [
    ["Cave", "naturewalk-cave", "xHwhxzqj0rykFax2"],
    ["Desert", "naturewalk-desert", "L2gVFCeSXedx7aQh"],
    ["Forest", "naturewalk-forest", "evYNCTeWN5olycgc"],
    ["Grassland", "naturewalk-grassland", "FTHLSwkALVZapFF4"],
    ["Mountain", "naturewalk-mountain", "O8mDJiKMN12BLboK"],
    ["Ocean", "naturewalk-ocean", "Wqx80MLnQ7Q96l8C"],
    ["Space", "naturewalk-space", "olyROXnnOHJcIA0V"],
    ["Tundra", "naturewalk-tundra", "GrGjkZ6gqesZcnnW"],
    ["Urban", "naturewalk-urban", "0zvjeFGWW6ONzKi3"],
    ["Wetlands", "naturewalk-wetlands", "Rmpk2CJKGSyfGVqf"],
];

const PERMANENT_MOVE_GRANTS = [
    {
        feature: "Aura Mastery [UDT]",
        choices: ["Aura Burst", "Aura Sphere", "Focus Blast", "Heal Pulse"],
        count: 2,
        purpose: "Choose and learn two Aura Attacks.",
    },
    {
        feature: "Provocateur [UDT]",
        choices: ["Captivate", "Play Nice", "Sweet Kiss", "Tearful Look"],
        count: 2,
        purpose: "Choose and learn two Provocateur Attacks.",
    },
    {
        feature: "Mental Block",
        fixed: ["Disable"],
        purpose: "Learn Disable; the immunity portion remains separate.",
    },
    {
        feature: "Spider’s Nest",
        fixed: ["Sticky Web"],
        purpose: "Learn Sticky Web; the Wallclimber capability remains separate.",
    },
    {
        feature: "Atmosphere Control [UDT]",
        fixed: ["Weather Ball"],
        purpose: "Apply the Trainer bonus that grants Weather Ball.",
    },
    {
        feature: "Creative Liberties [UDT]",
        fixed: ["Sketch"],
        purpose:
            "Grant Sketch to the Trainer; granting it to individual Pokemon remains manual.",
    },
];

async function walkJson(directory) {
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) files.push(...(await walkJson(entryPath)));
        else if (entry.isFile() && entry.name.endsWith(".json")) files.push(entryPath);
    }
    return files;
}

function sluggify(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .replace(/[’']/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function normalizeName(value) {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .replace(/[’']/g, "'")
        .replace(/[¸]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9']+/g, " ")
        .trim()
        .replace(/\s+/g, " ");
}

function deterministicId(value) {
    return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function moduleMoveUuid(id) {
    return `Compendium.${MODULE_ID}.moves.Item.${id}`;
}

function officialMoveUuid(id) {
    return `Compendium.ptu.moves.Item.${id}`;
}

async function loadModuleMoves() {
    const moves = [];
    for (const filePath of await walkJson(moveRoot)) {
        if (path.basename(filePath) === "_folder.json") continue;
        const document = JSON.parse(await readFile(filePath, "utf8"));
        if (document.type !== "move") continue;
        moves.push({
            id: document._id,
            name: document.name,
            slug: document.system?.slug || sluggify(document.name),
            source: "module",
            uuid: moduleMoveUuid(document._id),
        });
    }
    return moves;
}

async function loadOfficialMoves() {
    const options = { keyEncoding: "utf8", valueEncoding: "json" };
    const database = new ClassicLevel(
        path.join(officialRoot, "packs", "moves"),
        options
    );
    const documents = database.sublevel("items", options);
    const moves = [];
    try {
        for await (const [id, document] of documents.iterator()) {
            moves.push({
                id,
                name: document.name,
                slug: document.system?.slug || sluggify(document.name),
                source: "official",
                uuid: officialMoveUuid(id),
            });
        }
    } finally {
        await database.close();
    }
    return moves;
}

function addIndexEntry(index, key, value) {
    const entries = index.get(key) ?? [];
    if (!entries.some((entry) => entry.uuid === value.uuid)) entries.push(value);
    index.set(key, entries);
}

function parseUuid(value) {
    const match = /^Compendium\.(pokemon-fg-compendia|ptu)\.moves\.Item\.([A-Za-z0-9]{16})$/.exec(
        String(value ?? "")
    );
    if (!match) return null;
    return match[1] === MODULE_ID
        ? moduleMoveUuid(match[2])
        : officialMoveUuid(match[2]);
}

function collectExistingMovePreferences(feats, movesByUuid) {
    const preferred = new Map();
    for (const { document } of feats) {
        for (const rule of document.system?.rules ?? []) {
            const values = [
                rule.uuid,
                ...(Array.isArray(rule.choices)
                    ? rule.choices.map((choice) => choice.value)
                    : []),
            ];
            for (const value of values) {
                const uuid = parseUuid(value);
                const move = uuid ? movesByUuid.get(uuid) : null;
                if (!move) continue;
                const key = normalizeName(move.name);
                if (!preferred.has(key)) preferred.set(key, move);
            }
        }
    }
    return preferred;
}

function resolveMove(name, moveIndex, preferredMoves) {
    const rawKey = normalizeName(name);
    const key = MOVE_ALIASES.get(rawKey) ?? rawKey;
    const preferred = preferredMoves.get(key);
    if (preferred) return { ...preferred, requestedName: name };

    const candidates = moveIndex.get(key) ?? [];
    if (candidates.length === 0) return null;
    const moduleCandidate = candidates.find((candidate) => candidate.source === "module");
    return { ...(moduleCandidate ?? candidates[0]), requestedName: name };
}

function findLastMatch(value, pattern, before = Infinity) {
    let result = null;
    for (const match of value.matchAll(pattern)) {
        if (match.index < before) result = match;
    }
    return result;
}

function parseTierEntries(effect) {
    const tier2 = findLastMatch(
        effect,
        /tier\s*2(?:\s+(?:moves?|attacks?))?\s*:?\s*/gi
    );
    const tier1 = findLastMatch(
        effect,
        /tier\s*1(?:\s+(?:moves?|attacks?))?\s*:?\s*/gi,
        tier2?.index ?? Infinity
    );
    if (!tier1 || !tier2 || tier2.index <= tier1.index) {
        throw new Error("Unable to locate Tier 1 and Tier 2 move lists");
    }

    return {
        tier1: parseMoveList(
            effect.slice(tier1.index + tier1[0].length, tier2.index)
        ),
        tier2: parseMoveList(effect.slice(tier2.index + tier2[0].length)),
    };
}

function parseMoveList(value) {
    return splitTopLevelList(
        value.replace(/\[(weather\s+playtest)\]/gi, "")
    )
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => {
            const cleaned = entry
                .replace(/^[»•*-]+\s*/, "")
                .replace(/[.¸;:]+$/g, "")
                .trim();
            const annotated = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(cleaned);
            return {
                name: (annotated?.[1] ?? cleaned).trim(),
                annotations: annotated
                    ? annotated[2]
                        .split(/\s*(?:,|\bor\b)\s*/i)
                        .map((annotation) => annotation.trim())
                        .filter(Boolean)
                    : [],
            };
        })
        .filter((entry) => entry.name);
}

function splitTopLevelList(value) {
    const entries = [];
    let current = "";
    let depth = 0;
    for (const character of value) {
        if (character === "(") depth += 1;
        else if (character === ")" && depth > 0) depth -= 1;

        if ((character === "," || character === "\n" || character === "\r") && depth === 0) {
            if (current.trim()) entries.push(current.trim());
            current = "";
        } else {
            current += character;
        }
    }
    if (current.trim()) entries.push(current.trim());
    return entries;
}

function buildPathIndex(feats) {
    const byClass = new Map();
    for (const { document } of feats) {
        if (!/^path of (?:the )?/i.test(document.name)) continue;
        const classKey = normalizeName(document.system?.class);
        const suffix = normalizeName(
            document.name.replace(/^path of (?:the )?/i, "")
        );
        const entries = byClass.get(classKey) ?? [];
        entries.push({
            name: document.name,
            suffix,
            option: `feat:${document.system?.slug || sluggify(document.name)}`,
        });
        byClass.set(classKey, entries);
    }

    const addManualPath = (className, suffix, option) => {
        const classKey = normalizeName(className);
        const entries = byClass.get(classKey) ?? [];
        entries.push({ name: suffix, suffix: normalizeName(suffix), option });
        byClass.set(classKey, entries);
    };
    addManualPath(
        "Ninja [UDT]",
        "Bukijutsu",
        "feat:sacred-arts-weaponry-arts"
    );
    addManualPath(
        "Ninja [UDT]",
        "Fuinjutsu",
        "feat:sacred-arts-sealing-arts"
    );
    addManualPath(
        "Ninja [UDT]",
        "Genjutsu",
        "feat:sacred-arts-shadow-arts"
    );
    addManualPath(
        "Ninja [UDT]",
        "Kinjutsu",
        "feat:sacred-arts-forbidden-arts"
    );
    for (const swordPath of ["Batto", "Iaido", "Kendo", "Knight"]) {
        addManualPath(
            "Swordman [UDT]",
            swordPath,
            `udt:swordman-path:${sluggify(swordPath)}`
        );
    }
    return byClass;
}

function resolvePathOptions(annotations, className, pathIndex, errors) {
    const available = pathIndex.get(normalizeName(className)) ?? [];
    const options = [];
    for (const annotation of annotations) {
        let key = normalizeName(annotation);
        if (IGNORED_ANNOTATIONS.has(key)) continue;
        key = PATH_ALIASES.get(key) ?? key;
        const exact = available.find((pathEntry) => pathEntry.suffix === key);
        const partial =
            exact ??
            available.find(
                (pathEntry) =>
                    pathEntry.suffix.includes(key) || key.includes(pathEntry.suffix)
            );
        if (!partial) {
            errors.push(
                `Unresolved path "${annotation}" for class "${className}"`
            );
            continue;
        }
        if (!options.includes(partial.option)) options.push(partial.option);
    }
    return options;
}

function combinePredicates(pathOptions, excludedOptions = []) {
    const predicate = [];
    if (pathOptions.length === 1) predicate.push(pathOptions[0]);
    else if (pathOptions.length > 1) predicate.push({ or: pathOptions });
    for (const option of excludedOptions) predicate.push({ not: option });
    return predicate;
}

function mergeChoiceEntries(entries) {
    const byUuid = new Map();
    for (const entry of entries) {
        const existing = byUuid.get(entry.move.uuid);
        if (!existing) {
            byUuid.set(entry.move.uuid, entry);
            continue;
        }
        const previousPaths = existing.pathOptions;
        const nextPaths = entry.pathOptions;
        if (previousPaths.length === 0 || nextPaths.length === 0) {
            existing.pathOptions = [];
        } else {
            existing.pathOptions = Array.from(
                new Set([...previousPaths, ...nextPaths])
            );
        }
    }
    return [...byUuid.values()];
}

function choiceRules({
    entries,
    featureSlug,
    stage,
    count,
    excludedStages = [],
    promptLabel = null,
}) {
    const rules = [];
    const priorStages = [...excludedStages];
    for (let index = 1; index <= count; index += 1) {
        const flag = `udtMove${stage.replaceAll("-", "")}Choice${index}`;
        const rollOptionBase = `udt:move-choice:${featureSlug}:${stage}-${index}`;
        const choices = entries.map((entry) => {
            const excludedOptions = priorStages.map(
                (prior) =>
                    `udt:move-choice:${featureSlug}:${prior}:${entry.move.slug}`
            );
            const predicate = combinePredicates(
                entry.pathOptions,
                excludedOptions
            );
            return {
                value: entry.move.uuid,
                label: entry.move.name,
                ...(predicate.length > 0 ? { predicate } : {}),
            };
        });
        rules.push({
            key: "ChoiceSet",
            adjustName: false,
            flag,
            prompt:
                `${promptLabel ?? (stage.startsWith("tier1") ? "Tier 1" : "Tier 2")} ` +
                `Move choice ${index}`,
            rollOption: rollOptionBase,
            choices,
        });
        rules.push({
            key: "GrantItem",
            uuid: `{item|flags.ptu.rulesSelections.${flag}}`,
            flag: `${flag}Grant`,
            allowduplicate: false,
        });
        priorStages.push(`${stage}-${index}`);
    }
    return rules;
}

function fixedGrantRules(moves, prefix) {
    return moves.map((move, index) => ({
        key: "GrantItem",
        uuid: move.uuid,
        flag: `${prefix}${index + 1}`,
        allowduplicate: false,
    }));
}

function resolveWayfarerTerrains(moveIndex, preferredMoves, warnings) {
    return WAYFARER_TERRAINS.map((terrain) => ({
        ...terrain,
        tier1Moves: terrain.tier1.flatMap((name) => {
            const move = resolveMove(name, moveIndex, preferredMoves);
            if (move) return [move];
            warnings.push(
                `Move omitted because no definition exists: "${name}" for Wayfarer [UDT]`
            );
            return [];
        }),
        tier2Moves: terrain.tier2.flatMap((name) => {
            const move = resolveMove(name, moveIndex, preferredMoves);
            if (move) return [move];
            warnings.push(
                `Move omitted because no definition exists: "${name}" for Wayfarer [UDT]`
            );
            return [];
        }),
    }));
}

function wayfarerTerrainChoiceRule(featureSlug) {
    return {
        key: "ChoiceSet",
        adjustName: false,
        flag: "udtEarthenConduitTerrain",
        prompt: "Choose one of your Linked Terrains",
        rollOption: `udt:earthen-conduit:${featureSlug}`,
        choices: WAYFARER_TERRAINS.map((terrain) => ({
            value: terrain.value,
            label: terrain.label,
            predicate: [
                {
                    or: terrain.capabilities.map(
                        (capability) => `capability:${capability}`
                    ),
                },
            ],
        })),
    };
}

function wayfarerTerrainGrantRules(terrains, featureSlug, tier) {
    return terrains.flatMap((terrain) =>
        terrain[`${tier}Moves`].map((move, index) => ({
            key: "GrantItem",
            uuid: move.uuid,
            flag: `udt${tier}${sluggify(terrain.value).replaceAll("-", "")}Move${index + 1}`,
            predicate: [
                `udt:earthen-conduit:${featureSlug}:${terrain.value}`,
            ],
            allowduplicate: false,
        }))
    );
}

function updateWayfarerTerrainSelections(feature) {
    const rules = feature.system.rules ?? [];
    for (const [selectionIndex, flag] of ["Naturewalk1", "Naturewalk2"].entries()) {
        const rule = rules.find(
            (candidate) =>
                candidate.key === "ChoiceSet" && candidate.flag === flag
        );
        if (!rule) continue;
        const priorPrefix = "udt:wayfarer-terrain:one";
        const prefix =
            selectionIndex === 0
                ? priorPrefix
                : "udt:wayfarer-terrain:two";
        rule.adjustName = false;
        rule.prompt = `Choose Linked Terrain ${selectionIndex + 1}`;
        rule.rollOption = prefix;
        rule.choices = WAYFARER_NATUREWALKS.map(
            ([label, capability, id]) => ({
                value: `Compendium.${MODULE_ID}.capabilities.Item.${id}`,
                label,
                predicate: [
                    { not: `capability:${capability}` },
                    ...(selectionIndex === 1
                        ? [
                            {
                                not:
                                    `${priorPrefix}:${capability}`,
                            },
                        ]
                        : []),
                ],
            })
        );
    }
}

function makeAutomationEffect({
    feature,
    featureSlug,
    rules,
    folderId,
    effectId,
}) {
    const now = feature._stats?.modifiedTime ?? 1785376800000;
    return {
        folder: folderId,
        name: `${feature.name} — Tier 2 Move Unlock`,
        type: "effect",
        img: "/systems/ptu/static/css/images/icons/effect_icon.png",
        system: {
            origin: "Pokemon FG Compendia",
            effect:
                `Automatically granted after five ${feature.system.class} Features. ` +
                "It manages the additional UDT Move choices.",
            snippet: "",
            rules,
            enabled: true,
            slug: `${featureSlug}-tier-2-move-unlock`,
            schema: {
                version: null,
                lastMigration: null,
            },
            referenceEffect: "",
            source: {
                value: "Pokemon FG",
            },
            stackSlugs: false,
            keywords: ["UDT Automation"],
            duration: {
                value: 0,
                unit: "unlimited",
                expiry: null,
            },
            value: {
                isValued: false,
                value: 1,
                autoIncrement: false,
            },
            references: {
                children: [],
                overrides: [],
                overriddenBy: [],
            },
            overrides: [],
            persistent: null,
            name: "",
            tokenIcon: {
                show: false,
            },
            contentSet: "homebrew",
            replacesSlug: "",
        },
        effects: [],
        flags: {
            [MODULE_ID]: {
                udtMoveAutomation: true,
                sourceFeatureId: feature._id,
            },
        },
        _stats: {
            coreVersion: "13.351",
            systemId: "ptu",
            systemVersion: OFFICIAL_VERSION,
            createdTime: now,
            modifiedTime: now,
            lastModifiedBy: "ptubuilder000000",
        },
        ownership: {
            default: 0,
        },
        _id: effectId,
    };
}

function makeGateRule(className, featureSlug) {
    return {
        key: "UDTClassFeatureGate",
        className,
        threshold: 5,
        option: `udt:class-features:${featureSlug}:five`,
        priority: 1,
    };
}

function makeTier2EffectGrant(effectId, featureSlug) {
    return {
        key: "GrantItem",
        uuid: `Compendium.${MODULE_ID}.effects.Item.${effectId}`,
        flag: "udtTier2MoveUnlock",
        predicate: [`udt:class-features:${featureSlug}:five`],
        reevaluateOnUpdate: true,
        allowduplicate: false,
    };
}

async function loadUdtFeats() {
    const feats = [];
    for (const rootName of UDT_ROOTS) {
        const root = path.join(featRoot, rootName);
        for (const filePath of await walkJson(root)) {
            if (path.basename(filePath) === "_folder.json") continue;
            const document = JSON.parse(await readFile(filePath, "utf8"));
            if (document.type === "feat") feats.push({ filePath, document });
        }
    }
    return feats;
}

function isTieredMastery(document) {
    const effect = String(document.system?.effect ?? "");
    return (
        /may learn two attacks from the list below/i.test(effect) &&
        /(?:once|when) you have 5/i.test(effect) &&
        /tier\s*1/i.test(effect) &&
        /tier\s*2/i.test(effect)
    ) || document.name === "Winter's Herald";
}

function resolveEntries({
    parsedEntries,
    className,
    moveIndex,
    preferredMoves,
    pathIndex,
    errors,
    warnings,
}) {
    return mergeChoiceEntries(
        parsedEntries.flatMap((entry) => {
            const move = resolveMove(entry.name, moveIndex, preferredMoves);
            if (!move) {
                warnings.push(
                    `Move omitted because no definition exists: "${entry.name}" ` +
                    `for class "${className}"`
                );
                return [];
            }
            const pathOptions = resolvePathOptions(
                entry.annotations,
                className,
                pathIndex,
                errors
            );
            return [{ move, pathOptions }];
        })
    );
}

const feats = await loadUdtFeats();
const allMoves = [...(await loadModuleMoves()), ...(await loadOfficialMoves())];
const movesByUuid = new Map(allMoves.map((move) => [move.uuid, move]));
const moveIndex = new Map();
for (const move of allMoves) {
    addIndexEntry(moveIndex, normalizeName(move.name), move);
}
const preferredMoves = collectExistingMovePreferences(feats, movesByUuid);
const pathIndex = buildPathIndex(feats);
const tieredMasteries = feats.filter(({ document }) =>
    isTieredMastery(document)
);
const errors = [];
const warnings = [];
const changes = [];
const supportChanges = [];
const permanentChanges = [];
const effects = [];
const folderId = deterministicId(`${MODULE_ID}:udt-move-automation-folder`);

if (tieredMasteries.length !== 28) {
    errors.push(
        `Expected 28 tiered UDT Move Features, found ${tieredMasteries.length}`
    );
}

for (const entry of tieredMasteries) {
    const feature = entry.document;
    const featureSlug = feature.system?.slug || sluggify(feature.name);
    let parsed;
    try {
        parsed = parseTierEntries(String(feature.system?.effect ?? ""));
    } catch (error) {
        errors.push(`${feature.name}: ${error.message}`);
        continue;
    }

    const tier1Entries = resolveEntries({
        parsedEntries: parsed.tier1,
        className: feature.system.class,
        moveIndex,
        preferredMoves,
        pathIndex,
        errors,
        warnings,
    });
    const tier2Entries = resolveEntries({
        parsedEntries: parsed.tier2,
        className: feature.system.class,
        moveIndex,
        preferredMoves,
        pathIndex,
        errors,
        warnings,
    });
    const effectId = deterministicId(
        `${MODULE_ID}:${feature._id}:tier-2-move-unlock`
    );

    const initialRules = choiceRules({
        entries: tier1Entries,
        featureSlug,
        stage: "tier1",
        count: 2,
    });
    const advancedRules =
        feature.name === "Sacred Studies [UDT]"
            ? [
                ...choiceRules({
                    entries: tier1Entries,
                    featureSlug,
                    stage: "tier2-tier1",
                    count: 2,
                    excludedStages: ["tier1-1", "tier1-2"],
                }),
                ...choiceRules({
                    entries: tier2Entries,
                    featureSlug,
                    stage: "tier2",
                    count: 2,
                }),
            ]
            : choiceRules({
                entries: mergeChoiceEntries([
                    ...tier1Entries,
                    ...tier2Entries,
                ]),
                featureSlug,
                stage: "tier2",
                count: 2,
                excludedStages: ["tier1-1", "tier1-2"],
            });

    feature.system.rules = [
        makeGateRule(feature.system.class, featureSlug),
        ...initialRules,
        makeTier2EffectGrant(effectId, featureSlug),
    ];
    changes.push({
        filePath: entry.filePath,
        document: feature,
        name: feature.name,
        className: feature.system.class,
        tier1Choices: tier1Entries.length,
        tier2Choices: tier2Entries.length,
        initialMoveGrants: 2,
        advancedMoveGrants:
            feature.name === "Sacred Studies [UDT]" ? 4 : 2,
        effectId,
    });
    effects.push({
        fileName: `${featureSlug}-tier-2-move-unlock.json`,
        document: makeAutomationEffect({
            feature,
            featureSlug,
            rules: advancedRules,
            folderId,
            effectId,
        }),
    });
}

const aerialistEntry = feats.find(
    ({ document }) => document.name === "Aerialist [UDT]"
);
if (!aerialistEntry) {
    errors.push('Missing Feature "Aerialist [UDT]"');
} else {
    const feature = aerialistEntry.document;
    const featureSlug = feature.system?.slug || sluggify(feature.name);
    const initialNames = ["Aerial Ace", "Dashing Deceit", "Splash"];
    const advancedNames = ["Acrobatics", "Strafing", "Bounce"];
    const initialMoves = initialNames.map((name) =>
        resolveMove(name, moveIndex, preferredMoves)
    );
    const advancedMoves = advancedNames.map((name) =>
        resolveMove(name, moveIndex, preferredMoves)
    );
    for (const [index, move] of initialMoves.entries()) {
        if (!move) errors.push(`Aerialist: unresolved Move "${initialNames[index]}"`);
    }
    for (const [index, move] of advancedMoves.entries()) {
        if (!move) errors.push(`Aerialist: unresolved Move "${advancedNames[index]}"`);
    }
    if (initialMoves.every(Boolean) && advancedMoves.every(Boolean)) {
        const effectId = deterministicId(
            `${MODULE_ID}:${feature._id}:tier-2-move-unlock`
        );
        feature.system.rules = [
            makeGateRule(feature.system.class, featureSlug),
            ...fixedGrantRules(initialMoves, "udtAerialistInitialMove"),
            makeTier2EffectGrant(effectId, featureSlug),
        ];
        changes.push({
            filePath: aerialistEntry.filePath,
            document: feature,
            name: feature.name,
            className: feature.system.class,
            tier1Choices: 3,
            tier2Choices: 3,
            initialMoveGrants: 3,
            advancedMoveGrants: 3,
            effectId,
        });
        effects.push({
            fileName: `${featureSlug}-tier-2-move-unlock.json`,
            document: makeAutomationEffect({
                feature,
                featureSlug,
                rules: fixedGrantRules(
                    advancedMoves,
                    "udtAerialistAdvancedMove"
                ),
                folderId,
                effectId,
            }),
        });
    }
}

const resolvedWayfarerTerrains = resolveWayfarerTerrains(
    moveIndex,
    preferredMoves,
    warnings
);
for (const rank of [1, 2]) {
    const featureName = `Earthen Conduit Rank ${rank} [UDT]`;
    const entry = feats.find(({ document }) => document.name === featureName);
    if (!entry) {
        errors.push(`Missing Feature "${featureName}"`);
        continue;
    }

    const feature = entry.document;
    const featureSlug = feature.system?.slug || sluggify(feature.name);
    const effectId = deterministicId(
        `${MODULE_ID}:${feature._id}:tier-2-move-unlock`
    );
    const initialRules = wayfarerTerrainGrantRules(
        resolvedWayfarerTerrains,
        featureSlug,
        "tier1"
    );
    const advancedRules = wayfarerTerrainGrantRules(
        resolvedWayfarerTerrains,
        featureSlug,
        "tier2"
    );
    feature.system.rules = [
        makeGateRule(feature.system.class, featureSlug),
        wayfarerTerrainChoiceRule(featureSlug),
        ...initialRules,
        makeTier2EffectGrant(effectId, featureSlug),
    ];
    changes.push({
        filePath: entry.filePath,
        document: feature,
        name: feature.name,
        className: feature.system.class,
        tier1Choices: resolvedWayfarerTerrains.length,
        tier2Choices: resolvedWayfarerTerrains.length,
        initialMoveGrants: 3,
        advancedMoveGrants: 3,
        effectId,
    });
    effects.push({
        fileName: `${featureSlug}-tier-2-move-unlock.json`,
        document: makeAutomationEffect({
            feature,
            featureSlug,
            rules: advancedRules,
            folderId,
            effectId,
        }),
    });
}

const wayfarerClassEntry = feats.find(
    ({ document }) =>
        document.name === "Wayfarer [UDT]" &&
        document.system?.keywords?.includes("Class")
);
if (!wayfarerClassEntry) {
    errors.push('Missing class Feature "Wayfarer [UDT]"');
} else {
    updateWayfarerTerrainSelections(wayfarerClassEntry.document);
    supportChanges.push({
        filePath: wayfarerClassEntry.filePath,
        document: wayfarerClassEntry.document,
        name: wayfarerClassEntry.document.name,
        purpose:
            "Publishes Linked Terrain roll options and prevents duplicate terrain choices.",
    });
}

const swordmanClassEntry = feats.find(
    ({ document }) =>
        document.name === "Swordman [UDT]" &&
        document.system?.keywords?.includes("Class")
);
if (!swordmanClassEntry) {
    errors.push('Missing class Feature "Swordman [UDT]"');
} else {
    const feature = swordmanClassEntry.document;
    const existingRules = (feature.system.rules ?? []).filter(
        (rule) => rule.flag !== "udtSwordmanPath"
    );
    feature.system.rules = [
        {
            key: "ChoiceSet",
            adjustName: false,
            flag: "udtSwordmanPath",
            prompt: "Choose your Swordman path",
            rollOption: "udt:swordman-path",
            choices: ["Batto", "Iaido", "Kendo", "Knight"].map((name) => ({
                value: sluggify(name),
                label: name,
            })),
        },
        ...existingRules,
    ];
    supportChanges.push({
        filePath: swordmanClassEntry.filePath,
        document: feature,
        name: feature.name,
        purpose: "Publishes the Swordman path roll option used by Move choices.",
    });
}

for (const configuration of PERMANENT_MOVE_GRANTS) {
    const entry = feats.find(
        ({ document }) => document.name === configuration.feature
    );
    if (!entry) {
        errors.push(`Missing Feature "${configuration.feature}"`);
        continue;
    }

    const feature = entry.document;
    const featureSlug = feature.system?.slug || sluggify(feature.name);
    const requestedNames = configuration.choices ?? configuration.fixed ?? [];
    const moves = requestedNames.map((name) =>
        resolveMove(name, moveIndex, preferredMoves)
    );
    for (const [index, move] of moves.entries()) {
        if (!move) {
            errors.push(
                `${feature.name}: unresolved permanent Move "${requestedNames[index]}"`
            );
        }
    }
    if (!moves.every(Boolean)) continue;

    const existingRules = (feature.system.rules ?? []).filter((rule) => {
        const flag = String(rule.flag ?? "");
        const rollOption = String(rule.rollOption ?? "");
        return (
            !flag.startsWith("udtMovepermanent") &&
            !flag.startsWith("udtPermanentMove") &&
            !rollOption.startsWith(
                `udt:move-choice:${featureSlug}:permanent`
            )
        );
    });
    const generatedRules = configuration.choices
        ? choiceRules({
            entries: moves.map((move) => ({ move, pathOptions: [] })),
            featureSlug,
            stage: "permanent",
            count: configuration.count,
            promptLabel: "Feature",
        })
        : fixedGrantRules(moves, "udtPermanentMove");
    feature.system.rules = [...existingRules, ...generatedRules];
    permanentChanges.push({
        filePath: entry.filePath,
        document: feature,
        name: feature.name,
        moves: moves.map((move) => move.name),
        mode: configuration.choices ? "choice" : "fixed",
        purpose: configuration.purpose,
    });
}

const manualMoveFeatures = [
    {
        name: "Prey to the Shadows",
        reason: "Marked Prey is named, but no Move definition exists.",
    },
    {
        name: "Tempest [UDT]",
        reason:
            "The text does not identify the Boosting and Damaging Field Move names for each Type.",
    },
    {
        name: "Forbidden Studies [UDT]",
        reason: "The additional Move is not identified by name or list.",
    },
    {
        name: "Creative Liberties [UDT]",
        reason:
            "Sketch is automated for the Trainer; each Pokemon target still requires a deliberate target workflow.",
    },
    {
        name: "Atmosphere Control [UDT]",
        reason:
            "Weather Ball is automated for the Trainer; the tutored Pokemon Move remains target-specific.",
    },
    {
        name: "Choreography [UDT]",
        reason: "The selected Pokemon learns a Move known by the Trainer.",
    },
    {
        name: "Climate Change [UDT]",
        reason:
            "The selected Pokemon spends Tutor Points and must pass its learn-list condition.",
    },
    {
        name: "Ancient Heritage [UDT]",
        reason:
            "The selected Fossil Pokemon spends Tutor Points and learns the chosen Move.",
    },
    {
        name: "Sacred Arts: Sealing Arts",
        reason: "The copied Attack is temporary and removed at the end of the Scene.",
    },
    {
        name: "Like We Practiced [UDT]",
        reason: "The Studied Attack is used temporarily rather than learned permanently.",
    },
    {
        name: "Overclocked Arsenal [UDT]",
        reason: "Deception is used immediately and is not added permanently.",
    },
    {
        name: "Art of Witchcraft",
        reason: "The Puppet may use eligible Attacks without learning them on the Trainer.",
    },
    {
        name: "Sifu's Way [UDT]",
        reason: "Force Palm replaces one attack without joining the Move List.",
    },
    {
        name: "Arctic Zeal [UDT]",
        reason: "Mist is used as part of a temporary reaction.",
    },
    ...feats
        .filter(({ document }) => /^Move Sync \(.+\) \[UDT\]$/.test(document.name))
        .map(({ document }) => ({
            name: document.name,
            reason:
                "The Move is copied from the current target for one use and must not become a permanent GrantItem.",
        })),
];

const report = {
    module: MODULE_ID,
    officialSystemVersion: OFFICIAL_VERSION,
    applyRequested: APPLY,
    udtFeatDocuments: feats.length,
    moveDocuments: {
        module: allMoves.filter((move) => move.source === "module").length,
        official: allMoves.filter((move) => move.source === "official").length,
    },
    tieredMasteries: tieredMasteries.length,
    gatedFeatures: changes.length,
    automationEffects: effects.length,
    permanentMoveFeatures: permanentChanges.map((change) => ({
        name: change.name,
        mode: change.mode,
        moves: change.moves,
        purpose: change.purpose,
        source: path
            .relative(moduleRoot, change.filePath)
            .replaceAll(path.sep, "/"),
    })),
    manualMoveFeatures,
    supportFeatures: supportChanges.map((change) => ({
        name: change.name,
        purpose: change.purpose,
        source: path
            .relative(moduleRoot, change.filePath)
            .replaceAll(path.sep, "/"),
    })),
    features: changes.map((change) => ({
        name: change.name,
        className: change.className,
        tier1Choices: change.tier1Choices,
        tier2Choices: change.tier2Choices,
        initialMoveGrants: change.initialMoveGrants,
        advancedMoveGrants: change.advancedMoveGrants,
        effectId: change.effectId,
        source: path
            .relative(moduleRoot, change.filePath)
            .replaceAll(path.sep, "/"),
    })),
    warnings,
    errors,
};

if (errors.length > 0) {
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = 1;
} else if (!APPLY) {
    console.log(JSON.stringify(report, null, 2));
} else {
    await rm(automationRoot, { recursive: true, force: true });
    await mkdir(automationRoot, { recursive: true });
    const folderDocument = {
        type: "Item",
        folder: null,
        name: "UDT Move Automation",
        color: "#6750A4",
        sorting: "a",
        description:
            "Auxiliary effects used to unlock conditional UDT Move grants.",
        flags: {
            [MODULE_ID]: {
                udtMoveAutomation: true,
            },
        },
        _stats: {
            coreVersion: "13.351",
            systemId: "ptu",
            systemVersion: OFFICIAL_VERSION,
            createdTime: 1785376800000,
            modifiedTime: 1785376800000,
            lastModifiedBy: "ptubuilder000000",
        },
        _id: folderId,
    };
    await writeFile(
        path.join(automationRoot, "_folder.json"),
        `${JSON.stringify(folderDocument, null, 2)}\n`
    );
    for (const change of changes) {
        await writeFile(
            change.filePath,
            `${JSON.stringify(change.document, null, 2)}\n`
        );
    }
    for (const change of supportChanges) {
        await writeFile(
            change.filePath,
            `${JSON.stringify(change.document, null, 2)}\n`
        );
    }
    for (const change of permanentChanges) {
        await writeFile(
            change.filePath,
            `${JSON.stringify(change.document, null, 2)}\n`
        );
    }
    for (const effect of effects) {
        await writeFile(
            path.join(automationRoot, effect.fileName),
            `${JSON.stringify(effect.document, null, 2)}\n`
        );
    }
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(JSON.stringify(report, null, 2));
}
