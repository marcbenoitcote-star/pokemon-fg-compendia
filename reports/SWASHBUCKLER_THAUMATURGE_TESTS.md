# Tests — Bretteur et Thaumaturge

## Tests locaux reproductibles

Commande dédiée :

```text
npm run validate:swash-thaum
```

Résultat final du 2026-08-21 : **PASS** — 21 scénarios Bretteur, 33 scénarios Thaumaturge, données, UUIDs, Rule Elements, migration et absence de chemin `undefined`.

| Validation locale | Résultat |
|---|---|
| Génération déterministe des 35 sources | PASS |
| Build des 14 packs LevelDB | PASS |
| Manifest, contenu et dossiers | PASS, 2 780 documents |
| Rule Elements | PASS, 3 801 règles, 0 warning, 0 erreur |
| 224 Runes / 169 règles Rune | PASS |
| Régressions PSI Gauge, Taskmaster, Lessons | PASS |
| Bretteur 21 + Thaumaturge 33 | PASS |
| PTR officiel 4.4.3.37 | PASS, 8 177 UUIDs et 3 826 assets résolus |
| Paquet local 0.6.0 | PASS, 190 fichiers |

Archive : `dist/pokemon-fg-compendia-v0.6.0.zip`, 9 410 247 octets, SHA-256 `82e1e074181a7ad207efb9c8afa3030bd3b5908ca5402fe40effcbda1c2c1595`.

## Validation en monde de test

1. Faire une sauvegarde/snapshot du monde.
2. Installer le build 0.6.0 dans un monde de test utilisant PTR 4.4.3.37.
3. Exécuter `audit-active-modules.js`, puis enregistrer sa sortie.
4. Importer les classes depuis les Compendiums.
5. Exécuter la migration avec `DRY_RUN = true`; lire Ambigus et Erreurs.
6. Seulement après validation du rapport, passer explicitement `DRY_RUN = false` et réexécuter.
7. Lancer `validate-sw-ready.js` et `validate-thaumaturge-ready.js` sur des Actors dédiés.
8. Reproduire les 21 et 33 scénarios décrits dans la spécification, à deux clients pour les consommations concurrentes.

## État de validation live

Non exécuté dans cette phase locale. Aucun succès en monde Foundry vivant, aucune liste actuelle de modules et aucun comportement multi-client ne sont revendiqués tant que les macros n’ont pas été exécutées dans le monde de test.
