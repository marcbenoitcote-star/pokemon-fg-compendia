import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODULE_ID = "pokemon-fg-compendia";
const CONTENT_VERSION = "0.6.0";
const FIGHTER_FOLDER = "c4Wx4ZQs3sTG1UWk";
const EDGE_FOLDER = "QAcAf1nqSRf08iI0";
const EFFECT_FOLDER = "kqIhrjoafTvLJ81k";
const CLASS_ICON = "/systems/ptu/static/css/images/icons/class_feat_icon.png";
const FEAT_ICON = "/systems/ptu/static/css/images/icons/feat_icon.png";
const EFFECT_ICON = "/systems/ptu/static/css/images/icons/effect_icon.png";

const OFFICIAL = Object.freeze({
  defiant: "Compendium.ptu.abilities.Item.IKiA2uqsUeMpDYji",
  gore: "Compendium.ptu.abilities.Item.jXSrmKtEcJx4Mx0E",
  moxie: "Compendium.ptu.abilities.Item.LKlXsNHcGUO0NVKe",
  rally: "Compendium.ptu.abilities.Item.tLxxCaULW1E6NdPJ",
  tangledFeet: "Compendium.ptu.abilities.Item.MqvamCP6pJ3gnEw9",
});

function id(slug) {
  return createHash("sha256").update(`${MODULE_ID}:${CONTENT_VERSION}:${slug}`).digest("hex").slice(0, 16);
}

function stats() {
  return {
    coreVersion: "13.351",
    systemId: "ptu",
    systemVersion: "4.4.3.37",
    createdTime: 1787299200000,
    modifiedTime: 1787299200000,
    lastModifiedBy: "ptubuilder000000",
  };
}

function metadata({ slug, classSlug = null, kind, referenceName, countsAsClassFeature = false, automation = "assisted" }) {
  return {
    contentId: slug,
    migrationId: `phemenon-${slug}`,
    contentVersion: CONTENT_VERSION,
    referenceName,
    classSlug,
    kind,
    countsAsClassFeature,
    automation,
    source: "Phemenon Campaign Guide, Swashbuckler/Thaumaturge reference pages",
  };
}

function folder({ slug, name, parent }) {
  return {
    type: "Item",
    folder: parent,
    name,
    color: "#24345f",
    sorting: "a",
    description: "",
    flags: { [MODULE_ID]: metadata({ slug, kind: "folder", referenceName: name, automation: "none" }) },
    _stats: stats(),
    _id: id(`folder-${slug}`),
  };
}

function classStatRules(classSlug, choices, { root = false } = {}) {
  const flag = `${classSlug}ClassStat`;
  return [
    ...(root ? [{ key: "ChoiceSet", adjustName: true, flag, choices }] : []),
    {
      key: "ActiveEffectLike",
      mode: "add",
      path: `system.modifiers.baseStats.{item|flags.ptu.rulesSelections.${flag}}.mod`,
      value: 1,
      priority: 20,
      predicate: [],
      phase: "applyAEs",
    },
  ];
}

function frequencyData(value) {
  if (value && typeof value === "object") return value;
  const text = String(value ?? "At-Will");
  const lower = text.toLowerCase();
  const type = lower.includes("static") ? "static" : (lower.includes("scene") ? "scene" : "at-will");
  return {
    type,
    max: /(?:x|×)\s*2/i.test(text) ? 2 : (type === "scene" ? 1 : 0),
    custom: "",
    modifiers: {
      priorityLimited: false,
      priorityAdvanced: false,
      priority: false,
      reaction: /reaction/i.test(text),
      interrupt: /interrupt/i.test(text),
    },
  };
}

function inferredActions(value) {
  const text = String(value ?? "").toLowerCase();
  return {
    standard: text.includes("standard"),
    rapid: text.includes("swift") || text.includes("rapid"),
    shift: text.includes("shift"),
    free: text.includes("free action"),
    extended: text.includes("extended"),
  };
}

function feat({ slug, name, referenceName, classSlug, className, folderId, effect, prerequisites = [], frequency = "Static", keywords = [], rules = [], root = false, countsAsClassFeature = true, ap = 0, bind = false, action = {}, automation = "assisted", statDefault }) {
  const classStatFlag = `${classSlug}ClassStat`;
  const parsedAp = Number(String(frequency).match(/(\d+)\s*AP/i)?.[1] ?? ap) || 0;
  return {
    folder: folderId,
    name,
    type: "feat",
    img: root ? CLASS_ICON : FEAT_ICON,
    system: {
      origin: "Phemenon Campaign Guide",
      effect,
      snippet: "",
      rules,
      enabled: true,
      slug,
      contentSet: "homebrew",
      replacesSlug: "",
      schema: { version: null, lastMigration: null },
      referenceEffect: "",
      source: { value: "Phemenon Campaign Guide" },
      stackSlugs: false,
      keywords,
      frequency: frequencyData(frequency),
      actionCost: { ...inferredActions(frequency), ...action },
      ap: { cost: parsedAp, bind },
      leagueLegal: false,
      prerequisites,
      notes: `Nom anglais : ${referenceName}`,
      free: false,
      class: className,
      automation: [],
      name,
      useCount: 0,
    },
    effects: [],
    flags: {
      ptu: { showInTokenPanel: true, rulesSelections: { [classStatFlag]: statDefault } },
      [MODULE_ID]: metadata({ slug, classSlug, kind: root ? "class" : "feature", referenceName, countsAsClassFeature, automation }),
    },
    _stats: stats(),
    ownership: { default: 0 },
    _id: id(slug),
  };
}

function effectItem({ slug, name, referenceName, effect, valued = false, rules = [], kind = "effect" }) {
  return {
    folder: EFFECT_FOLDER,
    name,
    type: "effect",
    img: EFFECT_ICON,
    system: {
      origin: "Pokemon FG Compendia",
      effect,
      snippet: "",
      rules,
      enabled: true,
      slug,
      contentSet: "homebrew",
      replacesSlug: "",
      schema: { version: null, lastMigration: null },
      referenceEffect: "",
      source: { value: "Phemenon Campaign Guide" },
      stackSlugs: false,
      keywords: [],
      level: { value: 1 },
      duration: { value: -1, unit: "unlimited", expiry: null },
      start: { value: 0, initiative: null },
      target: null,
      tokenIcon: { show: true },
      badge: valued ? { type: "value", value: 0, min: 0, max: null } : null,
      value: { isValued: valued, value: valued ? 0 : 1, autoIncrement: false },
      context: null,
    },
    effects: [],
    flags: {
      ptu: { showInTokenPanel: true },
      [MODULE_ID]: metadata({ slug, kind, referenceName, automation: "full" }),
    },
    _stats: stats(),
    ownership: { default: 0 },
    _id: id(slug),
  };
}

function item({ slug, name, referenceName, effect, kind = "book", rules = [], folder = null, type = "item", keywords = [], cost = "0", img = "icons/sundries/books/book-backed-blue-gold.webp" }) {
  return {
    folder,
    name,
    type,
    img,
    system: {
      origin: "Phemenon Campaign Guide",
      effect,
      snippet: "",
      rules,
      enabled: true,
      slug,
      contentSet: "homebrew",
      replacesSlug: "",
      schema: { version: null, lastMigration: null },
      referenceEffect: "",
      source: { value: "Phemenon Campaign Guide" },
      stackSlugs: false,
      keywords,
      frequency: { type: "at-will", max: 0, custom: "", modifiers: { priorityLimited: false, priorityAdvanced: false, priority: false, reaction: false, interrupt: false } },
      actionCost: { standard: false, rapid: false, shift: false, free: false, extended: false },
      ap: { cost: 0, bind: false },
      leagueLegal: false,
      prerequisites: [],
      notes: `Nom anglais : ${referenceName}`,
      free: false,
      ...(type === "item" ? { quantity: "1", category: "", cost, consumable: "0", subtype: "", container: false, automation: [], name, useCount: 0 } : {}),
    },
    effects: [],
    flags: {
      ptu: { showInTokenPanel: false },
      [MODULE_ID]: metadata({ slug, kind, referenceName, automation: "assisted" }),
    },
    _stats: stats(),
    ownership: { default: 0 },
    _id: id(slug),
  };
}

const swashFolder = folder({ slug: "swashbuckler", name: "Bretteur [UDT]", parent: FIGHTER_FOLDER });
const thaumFolder = folder({ slug: "thaumaturge", name: "Thaumaturge [UDT]", parent: FIGHTER_FOLDER });
const swashClass = "Bretteur [UDT]";
const thaumClass = "Thaumaturge [UDT]";

const techniqueSpecs = [
  ["duelists-parry", "Parade du Duelliste", "Duelist’s Parry", "2 AP — Swift Action, Interrupt. Déclencheur : vous êtes touché par une attaque à cible unique infligeant des dégâts, provenant d’un ennemi adjacent, avec un Manteau de Panache. Effet : dépensez le Manteau pour imposer -4 au jet d’Accuracy déclencheur; cela peut transformer le succès en échec. Une même créature ne peut être affectée qu’une fois par Scène."],
  ["humbling-reassessment", "Réévaluation Humiliante", "Humbling Reassessment", "Déclencheur : vous subissez un Critical Hit ou devriez recevoir un Status Affliction avec un Manteau de Panache. Effet : dépensez le Manteau; le Critical Hit devient normal ou le Status n’est pas appliqué."],
  ["one-for-all", "Un pour Tous", "One for All", "2 AP — Swift Action. Dépensez un Manteau de Panache pour utiliser Rally sans dépenser sa Frequency. Bonus : vous gagnez Rally."],
  ["charming-combatant", "Combattant Charmant", "Charming Combatant", "Static. Condition : posséder un Manteau de Panache. Vos attaques gagnent une Plage d’Effet 19+ indépendante pour infliger Entranced."],
  ["bruised-ego", "Ego Froissé", "Bruised Ego", "At-Will — Free Action. Déclencheur : vous subissez Massive Damage. Effet : gagnez un Manteau de Panache."],
  ["padded-ego", "Ego Renforcé", "Padded Ego", "At-Will — Free Action. Déclencheur : vous remportez un Contested Check contre un combattant ennemi. Effet : gagnez un Manteau de Panache."],
  ["flashy-dodge", "Esquive Flamboyante", "Flashy Dodge", "At-Will — Free Action. Déclencheur : un ennemi rate votre personnage avec une attaque infligeant des dégâts par une marge d’au moins 5. Effet : gagnez un Manteau de Panache."],
  ["outnumbered-but-never-outmatched", "En infériorité, jamais dépassé", "Outnumbered but Never Outmatched", "At-Will — Free Action. Déclencheur : vous touchez avec une attaque infligeant des dégâts un ennemi qui vous Flank. Effet : gagnez un Manteau de Panache."],
];

const techniques = techniqueSpecs.map(([suffix, name, referenceName, effect]) => feat({
  slug: `swashbuckler-technique-${suffix}`,
  name,
  referenceName,
  classSlug: "swashbuckler",
  className: swashClass,
  folderId: swashFolder._id,
  effect,
  prerequisites: ["Bretteur"],
  frequency: suffix === "duelists-parry" ? "2 AP — Swift Action, Interrupt" : (suffix === "humbling-reassessment" || suffix === "charming-combatant" ? "Static" : "At-Will — Free Action"),
  keywords: ["Swashbuckler Technique"],
  rules: suffix === "one-for-all" ? [{ key: "GrantItem", predicate: [], uuid: OFFICIAL.rally, allowduplicate: false }] : [],
  countsAsClassFeature: false,
  automation: ["duelists-parry", "humbling-reassessment", "one-for-all"].includes(suffix) ? "assisted" : "full",
  statDefault: "atk",
}));

const techniqueChoices = techniques.map((entry) => ({ value: `Compendium.${MODULE_ID}.feats.Item.${entry._id}`, label: entry.name, predicate: { not: `feat:${entry.system.slug}` } }));
function techniqueRank(rank, prerequisite) {
  const slug = `swashbuckler-techniques-rank-${rank}`;
  const choices = structuredClone(techniqueChoices);
  return feat({
    slug,
    name: `Techniques du Bretteur — Rang ${rank}`,
    referenceName: `Swashbuckler Techniques Rank ${rank}`,
    classSlug: "swashbuckler",
    className: swashClass,
    folderId: swashFolder._id,
    effect: "Choisissez exactement deux Techniques du Bretteur différentes dont vous remplissez les prérequis.",
    prerequisites: prerequisite,
    frequency: "Static",
    keywords: ["Ranked 3", `Rank ${rank}`],
    rules: [
      ...classStatRules("swashbuckler", [], { root: false }),
      { key: "ChoiceSet", adjustName: false, flag: `swashbucklerTechnique${rank}A`, choices },
      { key: "GrantItem", predicate: [], uuid: `{item|flags.ptu.rulesSelections.swashbucklerTechnique${rank}A}`, allowduplicate: false },
      { key: "ChoiceSet", adjustName: false, flag: `swashbucklerTechnique${rank}B`, choices },
      { key: "GrantItem", predicate: [], uuid: `{item|flags.ptu.rulesSelections.swashbucklerTechnique${rank}B}`, allowduplicate: false },
    ],
    statDefault: "atk",
  });
}

const runeWeaver = item({
  slug: "rune-weaver",
  name: "Tisseur de Runes [UDT]",
  referenceName: "Rune Weaver",
  type: "edge",
  folder: EDGE_FOLDER,
  kind: "trait",
  keywords: ["UDT", "Crafting"],
  img: "/systems/ptu/static/css/images/icons/edge_icon.png",
  effect: "Prérequis source : Occult Education Expert ou Technology Education Expert. Vous pouvez fabriquer toute Rune pour 1 000 ₽ plus ses matériaux listés. En dépensant 1 Stamina, vous pouvez enchanter ou désenchanter des Runes sur un objet et activer ou désactiver leurs effets si sa capacité RE le permet. Un Alchemy Kit est requis. Le revenu augmente de +50 ₽.",
});
runeWeaver.system.prerequisites = ["Occult Education Expert ou Technology Education Expert"];

const runicBook = item({
  slug: "the-art-of-runic-tattoos",
  name: "L’Art des Tatouages Runiques [UDT]",
  referenceName: "The Art of Runic Tattoos",
  kind: "book",
  keywords: ["Book", "Tome", "Rune Weaver", "Runic Tattoo"],
  cost: "0",
  effect: "[Tome] [Expertise — Rune Weaver] [Simple Encryption] [Topic — Focus/Occult Education]. En dépensant 3 Stamina, enchantez une Rune directement sur votre corps; elle occupe un slot d’équipement. Limites RE : Main Hand 5, Off-Hand 5, Body 6, Head 2, Foot 2. Si un objet occupe le même slot, les effets du Tattoo sont désactivés sans détruire ses Runes. Normalement une seule Rune peut occuper un Tattoo. Les effets de Weapon Attack s’appliquent plutôt à toutes les Damaging Attacks.",
});
runicBook.flags[MODULE_ID].studied = true;
runicBook.flags[MODULE_ID].studyMode = "automatic-by-thaumaturge";

const panache = effectItem({
  slug: "swashbuckler-panache-coat",
  name: "Manteau de Panache",
  referenceName: "Panache Coat",
  effect: "Ressource visible, limitée à une instance. Peut être dépensée avant un Accuracy Roll (d20 = 10), Save Check (d20 = 10) ou Skill Check en combat (d20 = 20).",
  rules: [{ key: "RollOption", domain: "all", option: "swashbuckler:panache" }],
  kind: "resource",
});
const swagger = effectItem({
  slug: "swashbuckler-defiant-swagger",
  name: "Prestance de Défi",
  referenceName: "Defiant Swagger",
  effect: "Ressource numérique du Bretteur. Elle augmente de 1 chaque fois que le Manteau de Panache est dépensé et se réinitialise à la fin de la Scène selon la configuration Pokémon FG.",
  valued: true,
  kind: "resource",
});
const tattooController = effectItem({
  slug: "thaumaturge-runic-tattoo-controller",
  name: "Tatouage runique — Contrôleur",
  referenceName: "Runic Tattoo Controller",
  effect: "Contrôleur technique d’un Runic Tattoo. Le service Pokémon FG conserve le slot, les Runes, les pools RE et l’état actif dans des flags structurés.",
  kind: "controller",
});

const swashFeats = [
  feat({
    slug: "swashbuckler", name: "Bretteur [UDT]", referenceName: "Swashbuckler", classSlug: "swashbuckler", className: swashClass, folderId: swashFolder._id, root: true, statDefault: "atk",
    effect: "[Class] Class Stat Tag : +Attack ou +Speed. Vos attaques à cible unique ont une Plage d’Effet fixe 13+ pour gagner un Manteau de Panache. Chaque dépense du Manteau donne +1 Prestance de Défi. Avec une petite arme de mêlée, vos attaques physiques Normal peuvent être traitées comme Weapon Attacks; Acrobatics ou Charm peut remplacer la Skill normalement requise.",
    prerequisites: ["Charm Novice", "Acrobatics Novice"], keywords: ["Class", "+Attack ou Speed"],
    rules: [
      ...classStatRules("swashbuckler", [{ value: "atk", label: "Attack" }, { value: "spd", label: "Speed" }], { root: true }),
      { key: "RollOption", domain: "all", option: "class:swashbuckler" },
    ], automation: "full",
  }),
  feat({
    slug: "swashbuckler-buckle-and-swash", name: "En garde et à l’abordage !", referenceName: "Buckle and Swash!", classSlug: "swashbuckler", className: swashClass, folderId: swashFolder._id, statDefault: "atk",
    effect: "Scene x2 — Standard Action, Interrupt. Un ennemi adjacent vous cible avec une attaque à cible unique. Effectuez une Struggle Attack; si elle touche, la cible devient Blinded jusqu’à la fin du tour actuel. Avec Acrobatics ou Charm Master, vous pouvez utiliser une Adept Weapon Attack avec -2 Accuracy.",
    prerequisites: ["Bretteur"], frequency: "Scene x2 — Standard Action, Interrupt", rules: classStatRules("swashbuckler", []),
  }),
  techniqueRank(1, ["Bretteur"]),
  techniqueRank(2, ["Bretteur", "Acrobatics ou Charm Adept"]),
  techniqueRank(3, ["Bretteur", "Acrobatics ou Charm Expert"]),
  feat({
    slug: "swashbuckler-way", name: "Voie du Bretteur", referenceName: "Way of the Swashbuckler", classSlug: "swashbuckler", className: swashClass, folderId: swashFolder._id, statDefault: "atk",
    effect: "Choisissez Defiant, Gore, Moxie ou Tangled Feet. À 5 Features de Bretteur, vous pouvez choisir une seconde Ability distincte.",
    prerequisites: ["Bretteur", "Acrobatics ou Charm Expert"],
    rules: [
      ...classStatRules("swashbuckler", []),
      { key: "ChoiceSet", adjustName: false, flag: "swashbucklerWayAbility", choices: [
        { value: OFFICIAL.defiant, label: "Defiant" }, { value: OFFICIAL.gore, label: "Gore" }, { value: OFFICIAL.moxie, label: "Moxie" }, { value: OFFICIAL.tangledFeet, label: "Tangled Feet" },
      ] },
      { key: "GrantItem", predicate: [], uuid: "{item|flags.ptu.rulesSelections.swashbucklerWayAbility}", allowduplicate: false },
      { key: "UDTClassFeatureGate", className: "Bretteur [UDT]", threshold: 5, option: "udt:swashbuckler:second-ability-ready" },
    ],
  }),
  feat({
    slug: "swashbuckler-execute-finisher", name: "Exécuter le Coup de Grâce !", referenceName: "Execute Finisher!", classSlug: "swashbuckler", className: swashClass, folderId: swashFolder._id, statDefault: "atk",
    effect: "Scene — Free Action. Après avoir touché avec une Single-Target Damaging Weapon Attack avec un Manteau, dépensez-le. Les paliers cumulatifs de Prestance après dépense sont : 2+ Off Guard, Vulnerable et Exhaust; 3+ ignore les CS positifs de Defense puis fixe Defense à -2 CS après dégâts; 4+ Critical Hit automatique; 5+ DB minimum 20 sans autre modificateur de DB.",
    prerequisites: ["4 Features de Bretteur", "Charm ou Acrobatics Master"], frequency: "Scene — Free Action", rules: classStatRules("swashbuckler", []),
  }),
  ...techniques,
];

const thaumFeats = [
  feat({
    slug: "thaumaturge", name: "Thaumaturge [UDT]", referenceName: "Thaumaturge", classSlug: "thaumaturge", className: thaumClass, folderId: thaumFolder._id, root: true, statDefault: "spatk",
    effect: "[Class] Class Stat Tag : +Special Attack ou +Special Defense. Vous gagnez L’Art des Tatouages Runiques, considéré étudié, et Tisseur de Runes. Vous pouvez appliquer plusieurs Runes par Tattoo. Une Rune fabriquée puis immédiatement enchantée sur votre propre Tattoo coûte la moitié, uniquement via un moteur de crafting transactionnel compatible. Les attaques accordées par ces Runes sont des Thaumaturge Attacks.",
    prerequisites: ["Focus Novice", "Occult Education Novice"], keywords: ["Class", "+Special Attack ou Special Defense"],
    rules: [
      ...classStatRules("thaumaturge", [{ value: "spatk", label: "Special Attack" }, { value: "spdef", label: "Special Defense" }], { root: true }),
      { key: "GrantItem", predicate: [], uuid: `Compendium.${MODULE_ID}.books.Item.${runicBook._id}`, allowduplicate: false },
      { key: "GrantItem", predicate: [], uuid: `Compendium.${MODULE_ID}.edges.Item.${runeWeaver._id}`, allowduplicate: false },
      { key: "RunicTattooController" },
      { key: "RollOption", domain: "all", option: "class:thaumaturge" },
    ], automation: "full",
  }),
  feat({ slug: "thaumaturge-offensive-inscription", name: "Inscription Offensive", referenceName: "Offensive Inscription", classSlug: "thaumaturge", className: thaumClass, folderId: thaumFolder._id, statDefault: "spatk", prerequisites: ["Thaumaturge"], rules: classStatRules("thaumaturge", []), effect: "Les Tattoos Main Hand et Off-Hand gagnent +2 RE restreints aux Standard Runes accordant des Damaging Attacks; +4 RE à 5 Features. Une Thaumaturge Attack physique infligeant des dégâts peut être résolue comme spéciale. Plusieurs Runes sur la même partie du corps peuvent ignorer la restriction d’un seul Type pour ces attaques." }),
  feat({ slug: "thaumaturge-draw-power", name: "Puiser la Puissance", referenceName: "Draw Power", classSlug: "thaumaturge", className: thaumClass, folderId: thaumFolder._id, statDefault: "spatk", prerequisites: ["Thaumaturge", "Focus ou Occult Education Expert"], frequency: "Scene — Swift Action", rules: classStatRules("thaumaturge", []), effect: "Lorsque vous utilisez une Thaumaturge Attack, augmentez d’un cran son efficacité sans dépasser x1.5; une Status Attack peut plutôt être répétée en Free Action sur de nouvelles cibles sans seconde dépense de Frequency." }),
  feat({ slug: "thaumaturge-defensive-inscription", name: "Inscription Défensive", referenceName: "Defensive Inscription", classSlug: "thaumaturge", className: thaumClass, folderId: thaumFolder._id, statDefault: "spatk", prerequisites: ["Thaumaturge", "Focus ou Occult Education Adept"], rules: classStatRules("thaumaturge", []), effect: "Les Tattoos Head, Body et Foot gagnent +1 RE restreint aux Basic Runes et aux Defensive Effects." }),
  feat({ slug: "thaumaturge-emergency-restoration", name: "Restauration d’Urgence", referenceName: "Emergency Restoration", classSlug: "thaumaturge", className: thaumClass, folderId: thaumFolder._id, statDefault: "spatk", prerequisites: ["Thaumaturge", "Focus ou Occult Education Expert"], frequency: "Scene — Free Action", rules: classStatRules("thaumaturge", []), effect: "Lorsque vos HP passent d’au moins 50 % à moins de 50 %, récupérez 2 Ticks puis restaurez une utilisation dépensée d’une Attack ou Ability accordée par une Rune. Le soin s’applique même sans option valide." }),
  feat({ slug: "thaumaturge-start-anew", name: "Recommencer à Neuf", referenceName: "Start Anew", classSlug: "thaumaturge", className: thaumClass, folderId: thaumFolder._id, statDefault: "spatk", prerequisites: ["4 Features de Thaumaturge", "Focus ou Occult Education Master"], frequency: "Scene x2 — Free Action", rules: classStatRules("thaumaturge", []), effect: "Désactivez jusqu’à la fin de la Scène la Rune exacte accordant l’attaque déclencheuse. Cette attaque gagne DB max(DB+3,14), Smite (ou ne peut pas rater si déjà Smite), +3 Critical Range et +3 Effect Range. La Rune et ses effets sont restaurés à la fin de la Scène." }),
  feat({ slug: "thaumaturge-enhance-the-flesh", name: "Renforcer la Chair", referenceName: "Enhance the Flesh", classSlug: "thaumaturge", className: thaumClass, folderId: thaumFolder._id, statDefault: "spatk", prerequisites: ["Thaumaturge", "Focus ou Occult Education Adept"], frequency: "At-Will — Extended Action", rules: classStatRules("thaumaturge", []), effect: "À 8/14/20 RE offensifs actifs : +2 DB et +1 AC; +2 Critical Range et Effect Range; les réactions Shield ne peuvent pas répondre. À 8/14/20 RE défensifs : DR = 2 × le meilleur rang Focus/Occult Education; Default CS Defense et Special Defense +1; une fois par Round après dégâts, 1 Tick de Temporary HP. Chaque effet choisi lie 1 AP et suit l’ordre des seuils." }),
];

const thresholdEffects = [
  ["thaumaturge-threshold-offense-8", "Renforcer la Chair — Offensif 8 RE"],
  ["thaumaturge-threshold-offense-14", "Renforcer la Chair — Offensif 14 RE"],
  ["thaumaturge-threshold-offense-20", "Renforcer la Chair — Offensif 20 RE"],
  ["thaumaturge-threshold-defense-8", "Renforcer la Chair — Défensif 8 RE"],
  ["thaumaturge-threshold-defense-14", "Renforcer la Chair — Défensif 14 RE"],
  ["thaumaturge-threshold-defense-20", "Renforcer la Chair — Défensif 20 RE"],
].map(([slug, name]) => effectItem({
  slug,
  name,
  referenceName: name.replace("Renforcer la Chair", "Enhance the Flesh"),
  effect: "Effet de seuil géré dynamiquement par le service Thaumaturge; le choix reste stocké lorsque le seuil devient temporairement inactif.",
  kind: "threshold",
  rules: [
    { key: "ActionPoint", predicate: [], drainedValue: 0, boundValue: 1 },
    ...(slug === "thaumaturge-threshold-defense-14" ? [
      { key: "ActiveEffectLike", mode: "add", path: "system.stats.def.stage.mod", value: 1, priority: 20, predicate: [], phase: "applyAEs" },
      { key: "ActiveEffectLike", mode: "add", path: "system.stats.spdef.stage.mod", value: 1, priority: 20, predicate: [], phase: "applyAEs" },
    ] : []),
  ],
}));

const outputs = [
  ["packs/_source/feats/1-fighter-class-udt/swashbuckler-udt/_folder.json", swashFolder],
  ["packs/_source/feats/1-fighter-class-udt/thaumaturge-udt/_folder.json", thaumFolder],
  ...swashFeats.map((entry) => [`packs/_source/feats/1-fighter-class-udt/swashbuckler-udt/${entry.system.slug}.json`, entry]),
  ...thaumFeats.map((entry) => [`packs/_source/feats/1-fighter-class-udt/thaumaturge-udt/${entry.system.slug}.json`, entry]),
  ["packs/_source/edges/udt/rune-weaver.json", runeWeaver],
  ["packs/_source/books/the-art-of-runic-tattoos.json", runicBook],
  ["packs/_source/effects/1-effet-udt/effect-swashbuckler-panache-coat.json", panache],
  ["packs/_source/effects/1-effet-udt/effect-swashbuckler-defiant-swagger.json", swagger],
  ["packs/_source/effects/1-effet-udt/effect-thaumaturge-runic-tattoo-controller.json", tattooController],
  ...thresholdEffects.map((entry) => [`packs/_source/effects/1-effet-udt/effect-${entry.system.slug}.json`, entry]),
];

for (const [relative, data] of outputs) {
  const target = path.join(root, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

const contentMap = Object.fromEntries(outputs.filter(([, data]) => data.type !== "Item").map(([relative, data]) => [data.system.slug, { id: data._id, relative }]));
const mapPath = path.join(root, "foundry", "patches", "swashbuckler-thaumaturge", "content-map.json");
await mkdir(path.dirname(mapPath), { recursive: true });
await writeFile(mapPath, `${JSON.stringify({ version: CONTENT_VERSION, official: OFFICIAL, content: contentMap }, null, 2)}\n`, "utf8");

console.log(`Generated ${outputs.length} deterministic source documents for Swashbuckler and Thaumaturge.`);
