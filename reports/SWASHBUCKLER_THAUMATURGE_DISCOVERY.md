# Rapport de découverte — Bretteur et Thaumaturge

Date de l’audit : 2026-08-21. L’audit est en lecture seule pour le système PTR et les mondes Foundry; seules les sources du module `pokemon-fg-compendia` sont modifiées.

## Environnement confirmé localement

| Élément | Valeur | Preuve |
|---|---:|---|
| Module Pokémon FG avant travaux | 0.5.0 | `module.json` au point de contrôle Git `25b2166` |
| Cible de cette intégration | 0.6.0 | `module.json` de la branche de travail |
| Système officiel | 4.4.3.37 | `official-righthandofvecna-4.4.3.37/system.json` et source locale `PTR - Pokemon FG Systeme` |
| Foundry déclaré | minimum 13, vérifié 14.363 | `module.json` |
| Node du build | 24.16.0 | exécution locale du 2026-08-21 |
| Runic Tab requis | 0.3.0 | relation `ptr1e-runic-tab` du manifest et source locale |

La version réellement chargée de Foundry et la liste actuelle des modules actifs ne sont **pas confirmées** sans exécuter la macro dans le monde de test. `foundry/exports/active-modules.json` reste donc marqué `captured: false`. Aucun ancien log n’a été utilisé comme état courant.

## Sources et divergences éditoriales

- Le texte propre des quatre captures fourni par le demandeur prime pour les deux classes.
- La page originale de Phemenon décrit le palier 2+ du Finisher comme « flanked », tandis que la capture et la spécification demandent `Off Guard` et `Vulnerable`. L’intégration conserve ces deux états.
- La page originale de Phemenon indique « Twice per round » au seuil défensif 20 RE, tandis que la capture et la spécification demandent une fois par Round. L’intégration retient une fois par Round.
- Les trois lignes de Techniques répètent « Rank 1 Prerequisites ». Elles sont normalisées en rangs 1/2/3 avec prérequis Bretteur / Adept / Expert.
- L’index Phemenon mentionne `Dueling Proficiency` et `Rune Weaver` comme prérequis de première Feature, alors que les pages de classe fournies utilisent les Skills Novice. Les pages de classe sont conservées.

## Conventions existantes trouvées

| Besoin audité | Exemple exact | Conclusion |
|---|---|---|
| Classe à Stat fixe | `Capture Specialist`, `_id zrB7GlGu51tXcR6P` | `ActiveEffectLike` vers `system.modifiers.baseStats.spd.mod` |
| Class Stat sélectionnable | `Specialist [UDT]`, `_id HB3pnwAmI1Vm8CRx` | `ChoiceSet` stocke sous `flags.ptu.rulesSelections` |
| Feature enfant à Stat | `Transmutation Circle [UDT]`, `_id GaFBdxl3uiDTPit1` | chaque Item doit porter son propre choix; la lecture inter-Items est fragile |
| Feature Ranked | `Advanced Capture Techniques Rank 1`, `_id GGTPvNY9GBwpdsqs` | Keyword `Ranked X` et bonus local |
| Ability choisie | `Specialist [UDT]`, `_id HB3pnwAmI1Vm8CRx` | `ChoiceSet` puis `GrantItem` |
| Ressource/charges | PSI Gauge, `_id GduuKlrtgOdcwXUQ` | état Actor/Effect et service séparé |
| Scene / Scene x2 | `flags.ptu.used`, `system.frequency` | le système gère les usages limités |
| AP / Bind AP | Rule Element `ActionPoint` | `drainedValue` et `boundValue`; suppression rend l’AP lié |
| Temporary HP | Rule Element `TempHP`; `system.tempHp.value` | le seuil défensif 20 utilise la valeur actuelle et le Tick |
| Accuracy | sélecteurs de `PTUMove` et substitutions de `PTUCheck` | remplacement fixe possible par synthetic substitution |
| Critical Hit | `flags.ptu.context.targets[].outcome = "crit-hit"` | donnée structurée de message, sans lecture du texte du chat |
| Status | Item `condition` créé sur l’Actor | annulation assistée après création; aucun hook public pré-finalisation confirmé |
| Réaction/Interrupt | aucun bus de réactions générique local | bouton structuré sur la carte d’attaque pour Parade |
| Crafting | aucun moteur transactionnel trouvé | réduction de coût non automatisée; aucune mutation directe d’argent |
| Runes/Tattoo | API `game.ptrRunic` et flags Actor | extension contrôlée par Pokémon FG, sans modifier Runic Tab |

## Rule Elements réellement installés

Le registre de PTR 4.4.3.37 contient : `ActiveEffectLike`, `GrantItem`, `RollOption`, `ChoiceSet`, `FlatModifier`, `TokenImage`, `TokenName`, `TokenLight`, `TemporarySpecies`, `TypeOverwrite`, `TempHP`, `Effectiveness`, `EphemeralEffect`, `ActionPoint`, `ApplyEffect`, `Reminder`, `HealOnDamageDealt`, `InstantChange`.

Signatures importantes confirmées :

- `ChoiceSet` écrit sur `item.flags.ptu.rulesSelections.<flag>`;
- `GrantItem` utilise exactement `allowduplicate` en minuscules;
- `reevaluateOnUpdate` exige un Predicate non vide;
- une injection `{item|flags.ptu.rulesSelections...}` manquante invalide le Rule Element;
- les hooks PTR publiés sont `ptu.startTurn` et `ptu.endTurn`; les autres réactions passent par des données Foundry/PTR structurées ou un assistant.

## Sous-système de Runes

- 224 Runes locales : 97 offensives, 93 défensives, 34 mixtes.
- 95 `Standard Rune`, 129 `Treasure Rune`.
- coût RE : `flags.ptr1e-runic-tab.slotRune`, de 1 à 5.
- `Basic Rune` : `flags.ptr1e-runic-tab.runeCategory === "Basic"` (5 Runes); ce n’est pas le Keyword `Standard Rune`.
- type principal : `flags.ptr1e-runic-tab.primaryKeyword` (`Offensive Rune`, `Defensive Rune`, `Mixed Rune`).
- état équipement : `flags.ptr1e-runic-tab.runic` avec `weapons[]`, `torso`, `head`, `feet` et `runes[]`.
- API : `game.ptrRunic.getConfig`, `setConfig`, `createRuneItemData`, `isRuneItem`, `getRuneMetadata`.
- activation : Roll Option `runic:equipped:<runeItemId>`.
- les Items accordés par `GrantItem` ne conservent nativement que `sourceId` et `grantedBy`; la provenance Tattoo complète doit donc être ajoutée par Pokémon FG.

`Rune Weaver` et `The Art of Runic Tattoos` n’existaient ni dans le module, ni dans les exports fournis, ni dans la source officielle installée. Ils sont créés une seule fois depuis le texte Phemenon avec les identifiants locaux stables `f49d8714cd5459b4` et `704d67bf65a3853b`.

## UUIDs officiels réutilisés

| Ability | UUID |
|---|---|
| Defiant | `Compendium.ptu.abilities.Item.IKiA2uqsUeMpDYji` |
| Gore | `Compendium.ptu.abilities.Item.jXSrmKtEcJx4Mx0E` |
| Moxie | `Compendium.ptu.abilities.Item.LKlXsNHcGUO0NVKe` |
| Rally | `Compendium.ptu.abilities.Item.tLxxCaULW1E6NdPJ` |
| Tangled Feet | `Compendium.ptu.abilities.Item.MqvamCP6pJ3gnEw9` |

## Blocages techniques explicites

1. Aucun moteur de crafting transactionnel n’expose paiement, matériaux, rollback et création atomique. La réduction de moitié du Thaumaturge est documentée et retournée comme indisponible par l’API; le module ne modifie jamais seulement `system.money`.
2. L’état actuel des modules facultatifs doit être capturé dans le monde de test. Aucun adapter visuel n’est activé par supposition.
3. Le système n’expose pas de hook public générique avant finalisation pour toutes les applications de Status ni pour tous les changements de DB. Ces effets utilisent des cartes/contextes assistés et une validation MJ, sans mutation permanente de l’Item source.

