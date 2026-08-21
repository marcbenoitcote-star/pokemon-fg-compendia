const active = [...game.modules.values()]
  .filter((module) => module.active)
  .map((module) => ({ id: module.id, title: module.title, version: module.version, compatibility: module.compatibility }))
  .sort((a, b) => a.id.localeCompare(b.id));

const audit = {
  captured: true,
  capturedAt: new Date().toISOString(),
  foundry: game.version,
  system: { id: game.system.id, title: game.system.title, version: game.system.version },
  modules: active,
};

console.table(active);
console.log(audit);
copy(JSON.stringify(audit, null, 2));
ui.notifications.info("Audit copié. Enregistrez-le dans foundry/exports/active-modules.json.");

