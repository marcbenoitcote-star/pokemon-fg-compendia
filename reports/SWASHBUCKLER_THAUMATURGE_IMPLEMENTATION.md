# Implémentation — Bretteur et Thaumaturge

## Contenu

- Bretteur : classe, 6 Features/rangs classés, 8 Techniques, Manteau de Panache, Prestance de Défi.
- Thaumaturge : classe et 6 Features, contrôleur de Tattoo, 6 effets de seuil.
- `Rune Weaver` et `The Art of Runic Tattoos` sont absents des sources générées et ne sont accordés par aucun Rule Element.
- Tous les Items utilisent des IDs de 16 caractères déterministes et des métadonnées `contentId`, `migrationId`, `contentVersion`, `referenceName`, `classSlug`, `kind`, `countsAsClassFeature`, `automation`.
- Le fichier `foundry/patches/swashbuckler-thaumaturge/content-map.json` constitue la carte canonique des IDs.

## Services

- `class-stat-sync.js` : propagation Actor→Feature, réparation automatique et refus de deux Techniques identiques sur le même rang.
- `swashbuckler.js` : Panache, Swagger, substitutions, réactions structurées, Parade, seconde Ability, Rally et contextes de Finisher.
- `thaumaturge-rune-memory.js` : accès Standard, capacité Treasure 2/4/6 hors classe, choix permanent, contrôle d’accès et projection d’une Rune autorisée.
- `runic-tattoo-service.js` : multi-Runes, capacité/pools RE, état d’équipement, Roll Options, provenance et restauration de Rune.
- `runic-threshold-service.js` : calcul dynamique 8/14/20, liaison 1 AP, retrait/rétablissement, DR et Temporary HP une fois par Round.
- `thaumaturge.js` : Physical→Special contextuel, Draw Power, Restauration d’Urgence, Frequency et Start Anew.

## Rule Elements employés

- `ChoiceSet` : Class Stat, Techniques, première Ability de Voie.
- `GrantItem` : Techniques, Abilities et Rally; aucun Book ni Trait pour le Thaumaturge.
- `ActiveEffectLike` : +1 Class Stat local, DR dynamique et Defense/Special Defense au seuil défensif 14.
- `RollOption` : classe, Panache et Tattoos actifs.
- `ActionPoint` : Bind 1 AP par effet de seuil.
- `UDTClassFeatureGate` existant : readiness de la seconde Ability.
- `RunicTattooController` ajouté : publie seulement les Roll Options des Tattoos actifs.

## Migration et macros

- `foundry/patches/swashbuckler-thaumaturge/migrate-actors.js` est idempotent et prend `dryRun = true` par défaut.
- La migration ne touche que les deux classes et les provenances Rune reconstructibles sans ambiguïté.
- Les catégories `created`, `updated`, `alreadyCompliant`, `ignored`, `ambiguous`, `errors` sont journalisées.
- Macros : audit des modules, migration, validation Bretteur, validation Thaumaturge et choix de mémoire Treasure.

## Automatismes complets

- Class Stat sans chemin `undefined`;
- unicité des Items accordés (`allowduplicate: false`);
- gain Panache sur d20 naturel 13+ à cible unique;
- dépense, verrou du même tour, Swagger et reset de Scène;
- substitution d20 Accuracy et Save;
- Parade avec adjacency PTR, coût 2 AP, -4 et limite cible/Scène;
- Humbling sur Critical structuré et annulation assistée d’un Status créé;
- Flashy Dodge, Bruised Ego et Outnumbered avec données structurées;
- seconde Ability distincte et Rally sans consommation de Frequency;
- multi-Runes, équipement bloquant, pools RE et provenance;
- Standard Runes accessibles par défaut, capacité Treasure calculée hors classe et refus d’une Treasure Rune non mémorisée;
- franchissement HP 50 %, soin 2 Ticks et sélection de Frequency;
- désactivation/restauration idempotente de la Rune Start Anew;
- Bind/libération AP des seuils, DR, Default CS et Temporary HP par Round.

## Automatismes assistés

- Skill Check Panache : le système utilise son Statistic Dice interne; le contexte propose/consigne la dépense, mais la valeur fixe 20 doit être vérifiée sur la carte.
- Buckle and Swash : l’assistant publie le rappel; le joueur choisit Struggle ou Adept Weapon Attack.
- Charming Combatant : seuil indépendant 19+; `Entranced` n’existe pas comme Condition canonique installée, donc application MJ.
- Padded Ego : aucun hook structuré de Contested Check; API/bouton manuel.
- Finisher, Draw Power, Physical→Special, Start Anew et seuils offensifs : contexte temporaire exact, à confirmer dans la résolution d’attaque.
- Classification d’une Mixed Rune : choix explicite requis pour consommer un pool restreint.

## Fallbacks manuels

- réaction Shield au seuil offensif 20 : le service signale `suppressShieldReactions`, validation du MJ;
- changement post-dégâts de Defense à -2 CS du Finisher : contexte et carte, validation MJ;
- Ability/Status absent de la liste canonique du système : ne jamais créer par recherche de nom.
