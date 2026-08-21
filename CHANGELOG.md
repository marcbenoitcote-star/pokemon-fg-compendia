# Pokemon FG Compendia

## 0.6.0

### Ajouté

- Classes complètes `Bretteur [UDT]` et `Thaumaturge [UDT]` en français,
  avec 22 Feats/Techniques et 9 Effects/contrôleurs.
- Accès à toutes les Standard Runes dès la classe et mémoire permanente d’une
  Treasure Rune par tranche de 2 Features de Thaumaturge hors classe.
- Services Panache/Swagger, Class Stat, Runic Tattoos, provenance Rune→Attack,
  seuils RE, Restauration d’Urgence et Start Anew.
- Migration idempotente en simulation par défaut, macros d’audit/validation et
  suite dédiée de 21 + 41 scénarios d’acceptation.

### Sécurité et validation

- Aucun Move source n’est modifié : les changements d’attaque restent dans
  des contextes temporaires et des assistants.
- `Rune Weaver` et `The Art of Runic Tattoos` ne sont ni créés ni accordés;
  les anciennes copies sur Actor sont seulement signalées par l’audit.
- Build complet, 2 778 documents, 8 177 UUIDs officiels et 3 825 assets PTR
  vérifiés localement contre le système officiel 4.4.3.37.

## 0.5.0

### Ajouté

- Compendium `Pokemon FG Books` contenant les 24 Items de l'export Book.
- Compendium `Pokemon FG Runes` contenant les 224 Runes, dont 129 automatisées
  avec 169 Rule Elements.
- Import reproductible et validation dédiée des deux nouveaux packs.

### Modifié

- `PTR1e Runic Tab` `0.3.0` devient obligatoire pour fournir l'état équipé et
  le Rule Element `RunicTypeDR` utilisés par les Runes.
- Les URL d'images Forge des Runes sont normalisées vers le chemin du système
  PTR afin que le compendium reste portable.
- Les 14 compendiums conservent les permissions `PLAYER: OBSERVER`,
  `TRUSTED: INHERIT` et `ASSISTANT: OWNER`.

### Validation

- 224 Runes uniques et 169 Rule Elements contrôlés.
- Chaque Rule Element qui accorde ou modifie un effet exige
  `runic:equipped:{item|id}`.
- Les cinq Moves personnalisés sans définition disponible restent manuels;
  aucun UUID n'a été inventé.

## 0.4.2

### Corrigé

- `Psychic Overflow` applique maintenant un vrai Effect à chaque cible touchée
  par un Move Psychic. Le malus de Save Check est lié au Move et à ses effets,
  vaut `-2` à `120 PSI`, puis `-4` à `200 PSI`.
- `Psychic Lock-On` réduit l'Evasion de la cible avant le calcul d'Accuracy si
  elle possède une Status Affliction : `1` point à `160 PSI`, `2` à `200 PSI`.
- `Mind Rend` applique sa perte de HP après les dégâts Psychic, une fois par
  résolution et par cible, avec le meilleur Rank entre Focus et Occult
  Education (`×2` à `200 PSI`).
- `Transcendent Esper` crée un Effect temporaire qui réduit d'un palier la
  résistance Psychic pendant cette seule résolution de dégâts, puis le retire.
  L'immunité Psychic reste inchangée.

## 0.4.1

### Corrigé

- `ptr1e-tick-health` devient une intégration recommandée plutôt qu’une
  dépendance obligatoire; Pokemon FG Compendia peut maintenant être activé
  lorsqu’il est absent ou désactivé.
- Les 12 compendiums appliquent automatiquement `PLAYER: OBSERVER`,
  `TRUSTED: INHERIT` et `ASSISTANT: OWNER`, conformément aux permissions des
  compendiums PTR.
- Un validateur de manifeste empêche le retour d’une dépendance obligatoire ou
  de permissions de packs trop restrictives.

## 0.4.0

### Ajouté

- Assistant manuel `Taskmaster [UDT]` pour `Order: Brutal`, utilisable depuis
  son message d’utilisation, un Target unique ou le dépôt de l’Order sur le
  Pokémon.
- API `game.pokemonFG.taskmaster` pour lire l’Injury effective, ouvrir
  l’assistant, appliquer Brutal Training et recalculer un Actor.
- Message Chat privé au joueur et au MJ après chaque application confirmée.
- Validation automatisée des 14 scénarios obligatoires de Taskmaster.
- Automatisation de `Lessons In Rage & Pain [UDT]`, avec Effect accordé sans
  doublon, bonus de dégâts dynamique et cinq paliers d’Injury effective.
- Migration de la vraie Feature `Psi Gauge [UDT]` et de son Effect existant
  vers les dix paliers cumulatifs de `20` à `200 PSI`.
- Validation automatisée de 10 scénarios PSI et de 6 scénarios Lessons.

### Modifié

- L’Injury effective est maintenant toujours
  `max(Injury, Temporary Injury)`; les deux valeurs ne sont jamais additionnées.
- La description de `Taskmaster [UDT]` emploie maintenant les Temporary
  Injuries, lie Hardened à `Effect: Brutal` et définit explicitement la notation
  `Injury/Temporary Injury` comme l’Injury effective.
- `Effect: Hardened [UDT]` utilise cinq paliers corrigés et limite sa réduction
  de Maximum Health à cinq Ticks.
- `ptr1e-status-afflictions` devient une intégration recommandée : si elle est
  absente, l’ajout de Temporary Injury est bloqué proprement, tandis que les
  Injuries normales et Hardened continuent de fonctionner.
- À `100 PSI`, les quatre premiers bénéfices sont doublés simultanément; à
  `200 PSI`, les quatre bénéfices avancés le sont également.
- Les gains de PSI accordent la moitié du résultat en Temporary HP si la jauge
  était déjà à `100+`, ou le résultat total si elle était déjà à `200`.
- `Lessons In Rage & Pain [UDT]` plafonne à deux Ticks la réduction de Maximum
  Health sans additionner Injury et Temporary Injury.

## 0.3.0

### Ajouté

- Fusion de l'automatisation PSI Gauge dans Pokemon FG Compendia.
- Détection de la Feature par son slug stable `psi-gauge` avant toute action.
- Question manuelle « Avez-vous utilisé un Move Psychic ? » à la fin du tour,
  suivie du choix Focus, Occult Education ou résultat manuel.
- Effect contrôleur limité à l'Encounter et supprimé automatiquement par PTR à
  la fin de celle-ci, avec une jauge de PSI neuve au combat suivant.
- API `game.pokemonFG.psiGauge` et alias de compatibilité
  `game.ptrComplexEffects.psiGauge`.

### Modifié

- Le ZIP de release inclut désormais les scripts d'automatisation, styles,
  traductions et templates déclarés par le module.
- Compatibilité Foundry V14 conservée depuis la préparation de la version
  `0.2.2`.

## 0.2.2

### Modifié

- Compatibilité déclarée avec Foundry VTT 14 et le système officiel
  `righthandofvecna/fvtt-ptr` `4.4.3.37`.
- Mise à jour des dépendances recommandées vers
  `ptr1e-status-afflictions` `0.3.15` et `ptr1e-tick-health` `0.3.3`.
- Revalidation des 12 compendiums, de leurs références et des dossiers de
  classes avec les validateurs reproductibles du module.

## 0.2.1

### Ajouté

- Restauration de 23 Features depuis l'export PTR original :
  7 pour `Hustler`, 7 pour `Mystic`, 8 pour `Capture Specialist` et la
  Feature `Branded`.
- Ajout de 12 dossiers de classe dédiés dans le compendium de Feats.
- Ajout de `npm run organize:classes` pour reproduire le classement depuis un
  export de Feats.
- Ajout de `npm run validate:class-folders` pour détecter une Feature absente
  ou replacée hors de son dossier lors d'une future reconstruction.

### Modifié

- Déplacement de 44 Features existantes dans les dossiers `Glitch Bender`,
  `Heartless`, `Mentor`, `Messiah`, `Redeemer`, `Signer`, `Touched` et
  `Usurper`.
- Classement séparé des nouvelles classes `Hustler`, `Mystic`,
  `Capture Specialist` et `Branded`.
- Utilisation du nom officiel `Branded`; aucune classe nommée `Banded`
  n'existe dans l'export source.
- Passage à 2 495 documents, 214 dossiers, 3 557 Rule Elements et
  7 858 références officielles validées dans les 12 packs.

## 0.2.0

### Ajouté

- Ajout du Rule Element `UDTClassFeatureGate`, qui compte les Features
  appartenant à la même classe UDT.
- Ajout de 31 effets auxiliaires accordant les Moves avancés seulement lorsque
  le seuil de cinq Features est atteint.
- Ajout d'un audit reproductible avec `npm run audit:udt-moves` et d'une
  validation dédiée avec `npm run validate:udt-moves`.
- Ajout de l'API `refreshUDTMoveGrants` pour forcer une réévaluation contrôlée
  sur un Actor possédé.

### Modifié

- Automatisation de 28 maîtrises UDT à listes de rang 1/rang 2.
- Automatisation de `Aerialist` et des deux rangs de `Earthen Conduit`.
- Respect du cas particulier de `Sacred Studies`, qui accorde quatre Moves au
  seuil de cinq.
- Filtrage des choix selon le Path possédé et exclusion des Moves déjà choisis.
- Correction des choix de terrain de `Wayfarer` et publication du Path choisi
  par `Swordman`.
- Ajout des apprentissages permanents de `Aura Mastery`, `Provocateur`,
  `Mental Block`, `Spider’s Nest`, `Atmosphere Control` et
  `Creative Liberties`.
- Passage à 2 472 documents, 3 549 Rule Elements et 7 856 références
  officielles validées.

### Conservé en mode manuel

- Conservation de 32 mécaniques ciblées ou temporaires hors de `GrantItem`,
  notamment les 18 variantes de `Move Sync`.
- Conservation manuelle de neuf entrées sans définition de Move :
  `Tectonic Burst`, `Spellblind`, `Primal Storm`, `Mind Flay` deux fois,
  `Shadow Snare`, `Shadow Veil`, `Ambush` et `Windstorm`.

## 0.1.1

### Ajouté

- Ajout d'un validateur sémantique couvrant les 3 216 Rule Elements.
- Déclaration des dépendances `ptr1e-status-afflictions` `0.3.14` et
  `ptr1e-tick-health` `0.3.2`.
- Ajout de deux choix Naturewalk portables à `Earthen Bond`.

### Modifié

- Correction de 87 sélecteurs `ApplyEffect` de Moves.
- Correction des sélecteurs météo Electric et Steel.
- Remplacement des règles invalides de `Brawling Mastery` par deux
  `FlatModifier`.
- Correction de 60 références dynamiques `ChoiceSet`.
- Remplacement de 14 choix de statistique `SP` invalides par `spdef`.
- Conversion de 25 UUID mondiales en UUID de compendium portables.
- Normalisation de 532 options `GrantItem` vers `allowduplicate`.
- Réparation des valeurs inactives et des choix `Herbalism`.
- Validation de 6 816 références officielles sans UUID ni ressource système
  manquante.

### Retiré

- Retrait du `GrantItem` vide et des doublons de Naturewalk dans
  `Earthen Bond`.
- Retrait des chemins, valeurs et sélecteurs vides.

## 0.1.0

### Ajouté

- Création d'un module de contenu indépendant du système PTR.
- Ajout des Feats et Poke Edges après le nettoyage Pokemon FG.
- Ajout des Items, Moves, Journals, RollTables et Macros fournis.
- Répartition de l'export mixte entre Abilities, Capabilities, Edges, Effects,
  Poke Edges et Species.
- Ajout de 59 sprites Prestige/Delta dans le module, y compris les six images
  `6000`, `6001`, `6002`, `6004`, `6005` et `6006`.
- Ajout de la condition `Bleeding`, compatible avec l'automatisation du module
  `ptr1e-status-afflictions`.
- Ajout d'une commande `npm run release` produisant une archive Foundry
  minimale sans sources, rapports, scripts ni dépendances de développement.

### Modifié

- Déclaration du système officiel `righthandofvecna/fvtt-ptr` `4.4.3.37`
  comme base requise, à la place du fork complet Pokemon FG.
- Réparation de 58 chaînes d'UUID obsolètes : journal Weather, effets,
  Abilities, Capabilities, Moves, RollTables et espèces Delta.
- Mise à jour de 64 résultats de RollTable vers les IDs officiels actuels,
  incluant les Type Boosters, Type Plates et `TM100 - Confide`.
- Correction du slug de `Delta Brionne` de `delta` vers `delta-brionne`.
- Correction du numéro de l'espèce `Undead Kabutops` de `6005` vers `6006`
  afin d'utiliser son sprite dédié sans écraser celui de `Undead Aerodactyl`.
- Optimisation des 59 copies de sprites de `29 110 996` à `7 803 594` octets,
  soit une réduction de `73,19 %`, avec transparence inchangée.
- Masquage des packs aux joueurs et joueurs de confiance par défaut.
- Conservation des IDs et dossiers Foundry.
- Conversion des références internes vers l'espace de noms du module.
- Compilation de 2 441 documents et 201 dossiers dans 12 packs LevelDB.
- Validation de 6 813 références officielles, sans UUID ni ressource système
  manquante.

### Retiré

- Retrait des deux choix automatisés cassés de `Star Strike (Celestial)` dans
  `Path of the Celestial`. L'option reste documentée comme manuelle jusqu'à ce
  que sa définition mécanique d'origine soit fournie.
