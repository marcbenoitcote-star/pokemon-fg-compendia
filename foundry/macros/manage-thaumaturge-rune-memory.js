const actor = canvas.tokens.controlled[0]?.actor;
if (!actor) return ui.notifications.warn("Sélectionnez le token du Thaumaturge.");

const api = game.pokemonFG?.thaumaturgeRuneMemory;
if (!api) return ui.notifications.error("Le service de mémoire des Runes du Thaumaturge est indisponible.");

try {
  await api.openMemoryDialog(actor);
} catch (error) {
  console.error("pokemon-fg-compendia | Mémoire des Runes", error);
  ui.notifications.error(error.message);
}
