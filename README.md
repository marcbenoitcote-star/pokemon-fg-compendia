# Pokemon FG Compendia

Module Foundry VTT v13/v14 contenant les compendiums personnalisés de Pokemon FG.
Il est conçu pour fonctionner avec le système officiel
[`righthandofvecna/fvtt-ptr` 4.4.3.37](https://github.com/righthandofvecna/fvtt-ptr/releases/tag/4.4.3.37).
Le contenu FG reste séparé du système `ptu`, afin de pouvoir le mettre à jour,
le masquer ou le retirer sans maintenir un fork complet du système.

## Contenu

- Feats et Poke Edges conservés après le nettoyage Pokemon FG;
- 24 Books UDT dans un compendium dédié;
- 224 Runes dans un compendium dédié, dont 129 automatisées avec 169 Rule
  Elements;
- dossiers séparés pour `Glitch Bender`, `Heartless`, `Mentor`, `Messiah`,
  `Redeemer`, `Signer`, `Touched`, `Usurper`, `Hustler`, `Mystic`,
  `Capture Specialist` et `Branded`;
- 411 Items personnels et 439 Moves UDT;
- Journals et RollTables personnalisés;
- Macros PTR;
- Abilities, Capabilities, Edges, Effects et Species provenant de l'export
  mixte;
- 59 sprites d'espèces Prestige/Delta, dont les six sprites personnalisés
  `6000`, `6001`, `6002`, `6004`, `6005` et `6006`;
- une condition `Bleeding` autonome, reconnue et automatisée par
  `ptr1e-status-afflictions` lorsque ce module est activé.
- la Feature `Psi Gauge [UDT]` et son contrôleur d'Encounter intégrés,
  sans dépendre du module autonome `ptr1e-complex-effects`.
- la Feature `Taskmaster [UDT]`, son assistant manuel `Order: Brutal` et les
  cinq paliers de `Effect: Hardened [UDT]`.
- la Feature `Lessons In Rage & Pain [UDT]`, son Effect accordé sans doublon
  et ses cinq paliers calculés avec l’Injury effective.
- les classes `Bretteur [UDT]` et `Thaumaturge [UDT]`, leurs Techniques,
  ressources, Runic Tattoos, seuils RE et assistants de réaction.

Les 14 packs appliquent automatiquement les permissions suivantes : `PLAYER`
est `OBSERVER`, `TRUSTED` hérite de `PLAYER`, et `ASSISTANT` est `OWNER`.
Les joueurs peuvent donc consulter les compendiums sans pouvoir les modifier.

Le module contient 2 778 documents répartis dans 14 packs. Le rapport
[content-summary.json](./reports/content-summary.json) conserve la provenance
des exports de base; [additional-pack-import.json](./reports/additional-pack-import.json)
conserve les empreintes SHA-256 et les comptes exacts des Books et des Runes.

## Books et Runes — version 0.5.0

Le pack `Pokemon FG Books` contient les 24 Items de l'export Book fourni. Le
pack `Pokemon FG Runes` contient les 224 Runes et leurs automatismes existants :
129 Runes automatisées, 169 Rule Elements, 34 sélections et 18 réductions de
dégâts typées.

`PTR1e Runic Tab` `0.3.0` ou plus récent est une dépendance obligatoire. Il
fournit l'état `runic:equipped:{item|id}` et le Rule Element `RunicTypeDR` dont
les automatismes ont besoin. Une Rune simplement présente dans l'inventaire
n'accorde aucun effet; elle doit être équipée depuis l'onglet Runic.

Les cinq Moves personnalisés `Enchanted Aria`, `Star Strike`, `Spiteful Fury`,
`Crystal Daggers` et `White Out` restent explicitement manuels, car aucun UUID
valide n'était disponible dans les sources. Aucun UUID n'a été inventé.

## Bretteur et Thaumaturge — version 0.6.0

Les deux classes Phemenon sont intégrées en français. Les Class Stat Tags sont
recopiés sur chaque Feature afin qu’aucun Rule Element ne résolve vers un
chemin `undefined`. Les huit Techniques du Bretteur ne comptent pas comme
Features et n’accordent aucun bonus de Stat.

Le Thaumaturge étend `PTR1e Runic Tab` sans le modifier : plusieurs Runes par
Tattoo, pools RE restreints, provenance Rune→Attack/Ability, désactivation de
Start Anew et seuils dynamiques de Renforcer la Chair. Les effets propres à une
attaque sont des contextes temporaires; le Move source n’est jamais changé.

Son Class Stat Tag est `SP.Attack` ou `SP.Defense` (`spatk`/`spdef` dans les
données PTR). Toutes les Standard Runes sont accessibles dès la Feature de
classe. Chaque paire de Features de Thaumaturge possédées, hors Feature de
classe, ouvre un choix permanent de Treasure Rune : 2/4/6 Features donnent
respectivement 1/2/3 Runes mémorisées. La macro
`manage-thaumaturge-rune-memory.js` présente le choix disponible; une Treasure
Rune non mémorisée reste inactive sans être supprimée.

Avant une migration réelle, sauvegarder le monde et exécuter la macro avec
`DRY_RUN = true`. La migration ne choisit et ne supprime jamais une Treasure
Rune à la place du joueur ou du MJ.

## Organisation des classes — version 0.2.1

Les Features des huit classes déjà conservées ne sont plus affichées à la
racine du compendium. Elles sont regroupées dans leurs dossiers respectifs :
`Glitch Bender`, `Heartless`, `Mentor`, `Messiah`, `Redeemer`, `Signer`,
`Touched` et `Usurper`.

Cette version restaure également 23 Features oubliées depuis l'export PTR
original :

- `Hustler` : 7 Features;
- `Mystic` : 7 Features;
- `Capture Specialist` : 8 Features;
- `Branded` : 1 Feature.

Le nom présent dans les données officielles est `Branded`, et non `Banded`.
La validation `npm run validate:class-folders` confirme que les 67 Features
concernées sont toutes dans le bon dossier.

## Psi Gauge [UDT] — version 0.4.0

1. Ajouter `Psi Gauge [UDT]` depuis le compendium de Feats à l'Actor et la
   Bind pour `2 AP`.
2. Ajouter cet Actor à une Encounter et commencer le combat.
3. Pokemon FG Compendia crée automatiquement `Effect: Psi Gauge [UDT] (0 PSI)` pour
   cette Encounter seulement.
4. À la fin du tour, répondre à la question sur l'utilisation d'un Move
   Psychic. Une réponse positive ouvre les choix Focus, Occult Education ou
   résultat manuel.
5. À la fin de l'Encounter, PTR retire le contrôleur et le prochain combat
   repart à `0 PSI`.

La jauge va de `0` à `200 PSI`. Tous les paliers atteints sont cumulatifs. À
`100 PSI`, les quatre bénéfices de `20`, `40`, `60` et `80` sont tous doublés
en même temps. À `200 PSI`, les quatre bénéfices de `120`, `140`, `160` et
`180` sont tous doublés en même temps.

Les Temporary HP dépendent de la valeur avant le gain : si la jauge est déjà
à `100+ PSI`, le gain accorde la moitié du résultat du jet, arrondie à
l’inférieur; si elle est déjà à `200 PSI`, il accorde le résultat total. Ainsi,
un jet qui fait passer la jauge de `99` à `100+` n’accorde pas encore de
Temporary HP.

L'ancien module `ptr1e-complex-effects` doit être désactivé avant d'utiliser
cette version. L'alias `game.ptrComplexEffects.psiGauge` est conservé pour les
macros existantes; la nouvelle API officielle est `game.pokemonFG.psiGauge`.

## Taskmaster [UDT] — version 0.4.0

1. Le Dresseur doit posséder la nouvelle copie de `Taskmaster [UDT]` provenant
   du compendium.
2. Le Pokémon doit être dans sa party active selon
   `flags.ptu.party.trainer`; un Pokémon boxed est refusé.
3. Utiliser `Order: Brutal` depuis la fiche du Dresseur, puis sélectionner
   exactement un Pokémon comme Target, ou déposer l’Order sur le Pokémon.
4. Cliquer sur `Taskmaster — Temporary Injuries` et choisir explicitement
   `0`, `1` ou `2`. Le choix par défaut reste `0`.
5. Le module ajoute la valeur choisie avec l’API de
   `ptr1e-status-afflictions`, applique ou rafraîchit Hardened sans doublon,
   puis affiche un résultat privé au joueur et au MJ.

Le calcul central est toujours :

```text
Injury effective = max(Injury, Temporary Injury)
```

Dans la description de la Feature, la notation `Injury/Temporary Injury`
désigne cette valeur effective. Les deux compteurs restent séparés et ne sont
jamais additionnés.

Hardened limite uniquement la pénalité de Maximum Health à cinq Ticks; il ne
soigne jamais le Pokémon. Si le maximum diminue sous les HP actuels, les HP sont
limités au nouveau maximum. Si le maximum augmente, les HP actuels ne changent
pas.

Si `ptr1e-status-afflictions` est désactivé, les choix `1` et `2` sont bloqués
avec un avertissement. Les Injuries normales et un Hardened déjà présent restent
calculables.

## Lessons In Rage & Pain [UDT] — version 0.4.0

La Feature accorde automatiquement `Effect: Lessons In Rage & Pain [UDT]` à
son Actor sans créer de doublon. Le calcul utilise toujours :

```text
Injury effective = max(Injury, Temporary Injury)
```

Le bonus aux Damage Rolls est le meilleur Rank entre Combat et Intimidate,
plus deux fois l’Injury effective. Les paliers `1` à `5` ajoutent ensuite les
bénéfices prévus. La réduction de Maximum Health est plafonnée à deux Ticks;
les Injuries et Temporary Injuries restent enregistrées séparément.

## Installation dans Foundry ou Forge

1. Installer le système officiel avec ce manifeste :
   `https://github.com/righthandofvecna/fvtt-ptr/releases/latest/download/system.json`
2. Vérifier que sa version est au minimum `4.4.3.37`.
3. Installer `PTR1e Runic Tab` `0.3.0` ou plus récent avec son manifeste :
   `https://github.com/marcbenoitcote-star/ptr1e-runic-tab/releases/latest/download/module.json`
4. Installer ce module avec son manifeste :
   `https://github.com/marcbenoitcote-star/pokemon-fg-compendia/releases/latest/download/module.json`
5. Activer `PTR1e Runic Tab`, puis `Pokemon FG Compendia`, dans une copie de
   test du monde.
6. Installer et activer de préférence `ptr1e-status-afflictions` `0.3.15` ou
   plus récent pour l’intégration Temporary Injury.
7. Installer et activer de préférence `ptr1e-tick-health` `0.3.3` ou plus
   récent pour les Effects utilisant `TickHealth`.

Ces deux modules sont recommandés mais ne bloquent plus l’activation de Pokemon
FG Compendia lorsqu’ils sont absents ou désactivés.

Le manifeste du module déclare explicitement le système officiel et sa version
minimale. Le module ne remplace aucun fichier du système.

## Compatibilité restaurée

L'import répare les anciennes UUID devenues invalides :

- liens vers le journal Weather et ses pages;
- effets Weather, Mystic Circle, Aura Shield, Mystic Veil, Sentry Units,
  Quick Temper, Combo Striker, Medic et Subzero Veil;
- évolutions Delta Popplio, Brionne et Primarina;
- sous-tables `Mushroom` et `Flower`;
- 64 résultats de RollTable pointant vers d'anciens IDs d'Items.

La validation contre l'archive officielle exacte `4.4.3.37` confirme
`7 858` références officielles résolues, aucune UUID officielle manquante et
aucune ressource système manquante.

`Star Strike (Celestial)` demeure une option manuelle : son nom apparaît dans
la Feature `Path of the Celestial`, mais sa définition mécanique est absente
des six exports fournis. Les deux choix automatisés cassés ont été retirés
sans inventer de statistiques.

## Optimisation des sprites

Les 59 copies de sprites incluses dans le module sont limitées à `768 px` sur
leur plus grand côté. L'alpha est conservé exactement et les images avec perte
doivent atteindre au moins `40 dB` de PSNR; sinon l'optimiseur conserve un WebP
sans perte.

- poids original : `29 110 996` octets;
- poids optimisé : `7 803 594` octets;
- économie : `21 307 402` octets, soit `73,19 %`;
- 42 sprites avec compression visuelle contrôlée et 17 sans perte.

Les images originales de
`G:\Projet\Pokemon PTU\PTR - Pokemon FG Systeme\static\images\sprites`
ne sont jamais modifiées. Seules les copies du module sont optimisées. Le
rapport complet est dans
[sprite-optimization.json](./reports/sprite-optimization.json).

## Reconstruction sur le Crucial X9

Les exports originaux sur `E:` sont lus sans être modifiés. Les sources
normalisées, les packs et la release du module restent entièrement sur le
Crucial X9 dans `G:\Projet\Pokemon PTU\pokemon-fg-compendia`.

```powershell
npm install
npm run import:content
npm run organize:classes -- --source="G:\chemin\fvtt-Item-pack-ptu-feats-source.json"
npm run fix:udt-moves
npm run release
```

`npm run release` optimise les sprites, reconstruit les 14 packs LevelDB,
valide les documents, dossiers, UUID internes, images et références vers le
système officiel, puis produit un ZIP minimal dans `dist`. Une validation
réussie se termine avec `"errors": []`.

Pour rafraîchir uniquement les deux nouveaux packs sans reconstruire les autres
sources, utiliser `npm run import:additions`.

Le script d'import accepte également des chemins explicites :

```powershell
node .\scripts\import-content.mjs `
  --books="E:\chemin\fvtt-Item-pack-ptu-book.json" `
  --mixed="E:\chemin\compendium-a-mettre-en-place.json" `
  --items="E:\chemin\compendium-ptr-items.json" `
  --journals="E:\chemin\compendium-ptr-journals.json" `
  --moves="E:\chemin\compendium-ptr-moves.json" `
  --rolltables="E:\chemin\compendium-ptr-rolltables.json" `
  --macros="E:\chemin\macros.json" `
  --runes="G:\chemin\fvtt-Item-pack-ptu-rune-rule-elements.json"
```

## Test d'isolation dans Forge

1. Utiliser uniquement une copie sauvegardée du monde.
2. Lancer le monde avec le système officiel et le module désactivé.
3. Confirmer que le monde atteint l'écran de connexion.
4. Activer uniquement `PTR1e Runic Tab` et `Pokemon FG Compendia`.
5. Relancer le monde et comparer le journal serveur.
6. Ouvrir les packs un à un avant d'activer leur utilisation dans le
   Compendium Browser.

Le test est concluant seulement lorsque le monde atteint l'écran de connexion
ou l'interface de jeu. Une barre Forge à `100 %` qui reste sur
`Migrating package data` n'est pas une confirmation de démarrage.

## Automatisation des Moves UDT — version 0.2.0

Le module automatise maintenant les Feats UDT qui apprennent réellement des
Moves permanents :

- 31 Feats utilisent `UDTClassFeatureGate` pour vérifier le seuil de cinq
  Features de la même classe;
- les deux premiers choix de rang 1 sont accordés immédiatement;
- après cinq Features, un effet auxiliaire ouvre les choix supplémentaires et
  accorde les Moves de rang 2;
- `Sacred Studies [UDT]` respecte son cas particulier : les deux Moves de rang
  1 restants et deux Moves de rang 2 sont accordés;
- `Aerialist [UDT]` accorde ses trois techniques initiales, puis ses trois
  techniques avancées;
- les deux rangs de `Earthen Conduit` accordent les trois Moves du terrain lié,
  puis les trois Moves avancés au seuil de cinq;
- les prérequis de Path filtrent les choix proposés;
- un Move déjà sélectionné n'est pas proposé une seconde fois;
- retirer une Feature et repasser sous le seuil retire l'effet auxiliaire et
  ses Moves avancés.

Six autres Feats permanents sont corrigés : `Aura Mastery`, `Provocateur`,
`Mental Block`, `Spider’s Nest`, `Atmosphere Control` et
`Creative Liberties`.

Les 32 cas ciblés ou temporaires restent volontairement manuels. Cela comprend
notamment `Move Sync`, les Moves enseignés à un Pokémon ciblé, les attaques
copiées pour une seule utilisation et les choix dont le texte ne donne aucun
nom précis. La liste complète et reproductible se trouve dans
[udt-move-grant-audit.json](./reports/udt-move-grant-audit.json).

Neuf entrées de listes ne peuvent pas devenir des `GrantItem`, car leur Move
n'existe dans aucun compendium fourni : `Tectonic Burst`, `Spellblind`,
`Primal Storm`, `Mind Flay` (deux occurrences), `Shadow Snare`,
`Shadow Veil`, `Ambush` et `Windstorm`.

### Tests Foundry requis

Les copies de Feats déjà présentes sur un Actor ne sont pas remplacées
automatiquement par une mise à jour de compendium. Pour ce premier test, retirer
la vieille copie du Feat testé et glisser sa version `0.2.0` depuis le
compendium.

1. Ajouter une maîtrise UDT à un Trainer possédant moins de cinq Features de
   cette classe et vérifier les deux choix de rang 1.
2. Ajouter la cinquième Feature et vérifier l'apparition des choix avancés.
3. Retirer une Feature et vérifier le retrait des Moves avancés seulement.
4. Tester un choix avec Path, puis confirmer que les Moves des autres Paths ne
   sont pas proposés.
5. Tester `Sacred Studies`, `Aerialist`, `Earthen Conduit`,
   `Aura Mastery` et `Provocateur`.

## Notes de correction des Rule Elements — 2026-07-30

### Ajouté

- validation sémantique des `3 216` Rule Elements avec
  `npm run validate:rules`;
- dépendances explicites envers `ptr1e-status-afflictions` et
  `ptr1e-tick-health`;
- deux choix de Naturewalk portables pour `Earthen Bond`.

### Modifié

- ajout du sélecteur correct à 87 `ApplyEffect` de Moves;
- correction des deux sélecteurs météo pour les attaques Electric et Steel;
- conversion de `Brawling Mastery` en deux `FlatModifier` valides;
- correction de 60 références entre `ChoiceSet` et règles dépendantes;
- remplacement de 14 choix de statistique invalides `SP` par `spdef`;
- conversion de 25 UUID mondiales `Item.*` en UUID de compendium portables;
- normalisation de 532 options `GrantItem` vers la clé réellement lue par
  le système, `allowduplicate`.

### Retiré

- retrait du `GrantItem` vide de `Earthen Bond`;
- retrait des chemins, valeurs et sélecteurs vides qui rendaient les règles
  inactives;
- retrait des valeurs dupliquées du choix `Herbalism`.
