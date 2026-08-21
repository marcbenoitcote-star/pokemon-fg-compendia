# Décisions mécaniques et d’architecture

Les constantes sont centralisées dans `scripts/config/class-homebrew-decisions.mjs`.

## Décisions mécaniques

- `SWASHBUCKLER_SWAGGER_RESET = "scene"`.
- `FINISHER_COUNTS_POST_SPEND_SWAGGER = true` : le Manteau est dépensé, Swagger augmente, puis les paliers sont lus.
- `THAUMATURGE_OFFENSE_8_AC_DELTA = 1` : le texte `+1 AC` est conservé exactement. Une validation MJ est requise, car une AC supérieure peut rendre une attaque moins précise dans PTR.
- Techniques : rang 1 Bretteur; rang 2 Bretteur + Adept; rang 3 Bretteur + Expert.
- Finisher 2+ : `Off Guard` et `Vulnerable`, conformément à la capture fournie; la divergence `flanked` du PDF complet est consignée.
- Seuil défensif 20 : une fois par Round, conformément à la capture fournie; la divergence « Twice per round » est consignée.

## Class Stat Tag

Chaque classe porte un `ChoiceSet`. La sélection est copiée dans :

- `flags.pokemon-fg-compendia.classStats.swashbuckler`;
- `flags.pokemon-fg-compendia.classStats.thaumaturge`.

Chaque Feature classée possède aussi son propre flag `flags.ptu.rulesSelections` et son propre `ActiveEffectLike +1`. Aucun Item enfant ne lit le flag d’un autre Item. Les huit Techniques ne comptent pas comme Features de classe et n’accordent aucun bonus de Stat.

## Runes et Tattoos

- Les Tattoos sont des contrôleurs Actor séparés du schéma d’équipement Runic Tab afin de respecter les capacités RE du livre : Hands 5, Body 6, Head/Foot 2.
- Un équipement Runic Tab occupant le même slot désactive les effets du Tattoo sans supprimer les Runes.
- Plusieurs Runes sont autorisées sur un Tattoo seulement pour un Actor possédant Thaumaturge.
- Les pools `baseRE`, `offensiveInscriptionRE` et `defensiveInscriptionRE` sont alloués séparément.
- Une `Mixed Rune` sans classification explicite est classée `other` et ne peut pas consommer un pool restreint. Cela évite d’inventer qu’elle accorde forcément une Damaging Attack ou un Defensive Effect.
- Chaque Move/Ability accordé reçoit la provenance exacte Rune, contrôleur Tattoo, slot, coût RE, tier, catégorie et indicateur `thaumaturgeAttack`.

## Automatisation vs assistance

Les changements statiques et les ressources utilisent les Rule Elements natifs. Les réactions utilisent les résultats structurés du message PTR. Les changements propres à une attaque (`Finisher`, `Draw Power`, `Start Anew`, Physical→Special, seuils offensifs) sont produits comme objets de contexte temporaires; le Move source n’est jamais modifié.

La fabrication à demi-coût est volontairement désactivée jusqu’à ce qu’un moteur transactionnel expose une opération atomique. Aucun simple retrait d’argent ne remplace cette garantie.

