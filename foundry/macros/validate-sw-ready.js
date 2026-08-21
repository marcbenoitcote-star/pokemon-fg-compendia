const actor = canvas.tokens.controlled[0]?.actor;
if (!actor) return ui.notifications.warn("Sélectionnez le token du Bretteur à valider.");
const api = game.pokemonFG?.swashbuckler;
const results = {
  actor: actor.uuid,
  class: actor.items.some((item) => item.system?.slug === "swashbuckler"),
  api: Boolean(api),
  classStat: actor.flags?.["pokemon-fg-compendia"]?.classStats?.swashbuckler ?? null,
  undefinedRulePaths: actor.items.flatMap((item) => (item.system?.rules ?? []).filter((rule) => String(rule.path ?? "").includes("undefined")).map(() => item.uuid)),
  panache: Boolean(actor.items.find((item) => item.system?.slug === "swashbuckler-panache-coat")),
  swagger: actor.flags?.["pokemon-fg-compendia"]?.swashbuckler?.swagger ?? 0,
};
console.table(results);
console.log(results);
ui.notifications.info("Validation Bretteur terminée; voir la console.");

