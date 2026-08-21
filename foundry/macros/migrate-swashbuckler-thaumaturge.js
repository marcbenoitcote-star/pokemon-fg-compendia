// Sécurité : conserver true pour le premier passage, lire le résumé, puis passer explicitement à false.
const DRY_RUN = true;
const migration = await import("/modules/pokemon-fg-compendia/foundry/patches/swashbuckler-thaumaturge/migrate-actors.js");
const report = await migration.runSwashThaumMigration({ dryRun: DRY_RUN });
console.log(report);
ui.notifications.info(`Migration Bretteur/Thaumaturge : ${DRY_RUN ? "simulation" : "appliquée"}. Voir la console.`);

