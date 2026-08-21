const actor = canvas.tokens.controlled[0]?.actor;
if (!actor) return ui.notifications.warn("Sélectionnez le token du Thaumaturge à valider.");
const tattoos = game.pokemonFG?.runicTattoos?.getTattoos?.(actor, { live: true }) ?? [];
const results = {
  actor: actor.uuid,
  class: actor.items.some((item) => item.system?.slug === "thaumaturge"),
  runicTab: Boolean(game.ptrRunic),
  tattooApi: Boolean(game.pokemonFG?.runicTattoos),
  thresholdApi: Boolean(game.pokemonFG?.runicThresholds),
  bookCopies: actor.items.filter((item) => item.system?.slug === "the-art-of-runic-tattoos").length,
  runeWeaverCopies: actor.items.filter((item) => item.system?.slug === "rune-weaver").length,
  tattoos,
  thresholds: game.pokemonFG?.runicThresholds?.getState?.(actor) ?? null,
  missingProvenance: actor.items.filter((item) => item.flags?.ptu?.grantedBy?.id && !item.flags?.["pokemon-fg-compendia"]?.runes?.sourceRuneUuid).map((item) => item.uuid),
};
console.log(results);
ui.notifications.info("Validation Thaumaturge terminée; voir la console.");

