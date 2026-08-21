const MODULE_ID = "pokemon-fg-compendia";
const TARGET_CLASSES = Object.freeze({
  swashbuckler: { flag: "swashbucklerClassStat", allowed: ["atk", "spd"], fallback: "atk" },
  thaumaturge: { flag: "thaumaturgeClassStat", allowed: ["spatk", "spdef"], fallback: "spatk" },
});

export async function runSwashThaumMigration({ dryRun = true, actors = game.actors } = {}) {
  const report = { dryRun, created: [], updated: [], alreadyCompliant: [], ignored: [], ambiguous: [], errors: [] };
  for (const actor of actors ?? []) {
    if (!actor.isOwner) {
      report.ignored.push({ actor: actor.uuid, reason: "permission" });
      continue;
    }
    try {
      await migrateActor(actor, report, dryRun);
    } catch (error) {
      report.errors.push({ actor: actor.uuid, error: error.message });
    }
  }
  console.group(`${MODULE_ID} | Migration Bretteur/Thaumaturge ${dryRun ? "DRY RUN" : "APPLIQUÉE"}`);
  console.table(Object.entries(report).filter(([, value]) => Array.isArray(value)).map(([category, value]) => ({ category, count: value.length })));
  console.log(report);
  console.groupEnd();
  return report;
}

async function migrateActor(actor, report, dryRun) {
  const actorUpdates = {};
  const itemUpdates = [];
  let touched = false;

  for (const [classSlug, config] of Object.entries(TARGET_CLASSES)) {
    const targetItems = actor.items.filter((item) => item.flags?.[MODULE_ID]?.classSlug === classSlug || matchesLegacyClass(item, classSlug));
    if (!targetItems.length) continue;
    const root = targetItems.find((item) => item.flags?.[MODULE_ID]?.kind === "class" || item.system?.slug === classSlug);
    const selected = root?.flags?.ptu?.rulesSelections?.[config.flag]
      ?? actor.flags?.[MODULE_ID]?.classStats?.[classSlug]
      ?? config.fallback;
    const classStat = config.allowed.includes(selected) ? selected : config.fallback;
    if (!config.allowed.includes(selected)) report.ambiguous.push({ actor: actor.uuid, item: root?.uuid ?? null, reason: `Class Stat invalide ${selected}; fallback ${classStat}` });

    if (actor.flags?.[MODULE_ID]?.classStats?.[classSlug] !== classStat) {
      actorUpdates[`flags.${MODULE_ID}.classStats.${classSlug}`] = classStat;
      touched = true;
    }

    for (const item of targetItems) {
      const counts = item.flags?.[MODULE_ID]?.countsAsClassFeature ?? !String(item.system?.slug ?? "").startsWith(`${classSlug}-technique-`);
      if (!counts) continue;
      const current = item.flags?.ptu?.rulesSelections?.[config.flag];
      if (current !== classStat) {
        itemUpdates.push({ _id: item.id, [`flags.ptu.rulesSelections.${config.flag}`]: classStat });
        touched = true;
      }
      const paths = (item.system?.rules ?? []).filter((rule) => rule.key === "ActiveEffectLike").map((rule) => rule.path);
      if (paths.some((value) => String(value).includes("undefined"))) {
        report.ambiguous.push({ actor: actor.uuid, item: item.uuid, reason: "Chemin ActiveEffectLike contient undefined; source Item à remplacer par la version 0.6.0" });
      }
    }
  }

  const thaumaturgeItems = actor.items.filter((item) => item.flags?.[MODULE_ID]?.classSlug === "thaumaturge" || matchesLegacyClass(item, "thaumaturge"));
  const hasThaumaturgeClass = thaumaturgeItems.some((item) => item.flags?.[MODULE_ID]?.kind === "class" || item.system?.slug === "thaumaturge");
  if (hasThaumaturgeClass) {
    const nonClassFeatureCount = thaumaturgeItems.filter((item) => item.flags?.[MODULE_ID]?.kind !== "class"
      && item.flags?.[MODULE_ID]?.countsAsClassFeature === true).length;
    const capacity = Math.floor(nonClassFeatureCount / 2);
    const rawMemory = actor.flags?.[MODULE_ID]?.thaumaturgeRuneMemory ?? {};
    const memorizedTreasureRunes = [...new Set((Array.isArray(rawMemory.memorizedTreasureRunes) ? rawMemory.memorizedTreasureRunes : [])
      .map((entry) => String(entry ?? "").trim()).filter(Boolean))];
    if (rawMemory.version !== 1 || !Array.isArray(rawMemory.memorizedTreasureRunes)) {
      actorUpdates[`flags.${MODULE_ID}.thaumaturgeRuneMemory`] = {
        version: 1,
        memorizedTreasureRunes,
        updatedAt: Date.now(),
      };
      touched = true;
    }
    if (memorizedTreasureRunes.length > capacity) {
      report.ambiguous.push({ actor: actor.uuid, reason: `Mémoire de Treasure Runes au-dessus de la capacité (${memorizedTreasureRunes.length}/${capacity}); choix conservés` });
    }
    for (const item of actor.items.filter((entry) => ["rune-weaver", "the-art-of-runic-tattoos"].includes(entry.system?.slug))) {
      report.ambiguous.push({ actor: actor.uuid, item: item.uuid, reason: "Objet Thaumaturge obsolète détecté; aucun retrait automatique" });
    }
  }

  const tattoos = game.pokemonFG?.runicTattoos?.getTattoos?.(actor, { live: true }) ?? [];
  const memorizedTreasureRunes = new Set(actorUpdates[`flags.${MODULE_ID}.thaumaturgeRuneMemory`]?.memorizedTreasureRunes
    ?? actor.flags?.[MODULE_ID]?.thaumaturgeRuneMemory?.memorizedTreasureRunes
    ?? []);
  for (const tattoo of tattoos) {
    for (const assignment of tattoo.assignments ?? []) {
      if (assignment.runeTier === "treasure" && !memorizedTreasureRunes.has(assignment.sourceRuneUuid)) {
        report.ambiguous.push({
          actor: actor.uuid,
          tattoo: tattoo.id,
          rune: assignment.sourceRuneUuid,
          reason: "Treasure Rune héritée non mémorisée; assignation conservée mais inactive jusqu’à décision manuelle",
        });
      }
    }
  }
  for (const item of actor.items) {
    if (item.flags?.[MODULE_ID]?.runes?.sourceRuneUuid || !item.flags?.ptu?.grantedBy?.id) continue;
    const matches = tattoos.flatMap((tattoo) => tattoo.assignments.filter((assignment) => assignment.runeItemId === item.flags.ptu.grantedBy.id).map((assignment) => ({ tattoo, assignment })));
    if (matches.length === 1) {
      const [{ tattoo, assignment }] = matches;
      const controller = actor.items.get(tattoo.controllerItemId);
      itemUpdates.push({
        _id: item.id,
        [`flags.${MODULE_ID}.runes`]: {
          sourceRuneUuid: assignment.sourceRuneUuid,
          sourceTattooUuid: controller?.uuid ?? null,
          sourceTattooId: tattoo.id,
          tattooSlot: tattoo.slot,
          reCost: assignment.reCost,
          runeTier: assignment.runeTier,
          effectCategory: assignment.effectCategory,
          thaumaturgeAttack: item.type === "move" && assignment.thaumaturgeAttack,
          version: 1,
        },
      });
      touched = true;
    } else if (matches.length > 1) {
      report.ambiguous.push({ actor: actor.uuid, item: item.uuid, reason: "Plusieurs Tattoos correspondent à la Rune source" });
    }
  }

  if (!touched) {
    report.alreadyCompliant.push({ actor: actor.uuid });
    return;
  }
  if (!dryRun) {
    if (itemUpdates.length) await actor.updateEmbeddedDocuments("Item", dedupeUpdates(itemUpdates), { render: false });
    if (Object.keys(actorUpdates).length) await actor.update(actorUpdates, { render: false });
  }
  report.updated.push({ actor: actor.uuid, actorFields: Object.keys(actorUpdates), items: itemUpdates.map((entry) => entry._id), applied: !dryRun });
}

function matchesLegacyClass(item, classSlug) {
  const text = `${item.system?.class ?? ""} ${item.name ?? ""} ${item.system?.slug ?? ""}`.toLowerCase();
  if (classSlug === "swashbuckler") return /swashbuckler|bretteur/.test(text);
  return /thaumaturge/.test(text);
}

function dedupeUpdates(updates) {
  const byId = new Map();
  for (const update of updates) byId.set(update._id, foundry.utils.mergeObject(byId.get(update._id) ?? { _id: update._id }, update, { inplace: false }));
  return [...byId.values()];
}
