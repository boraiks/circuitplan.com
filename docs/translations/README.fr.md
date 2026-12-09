<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Transforme un schéma en câblage sur plaque d'essai, à monter étape par étape.

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="Un schéma est lu, puis ses composants sont placés un par un sur une plaque d'essai en 3D, avec des câbles jumper ou des fils rigides."></a>

**[circuitplan.com](https://circuitplan.com)** · gratuit, sans compte · open source

[English](../../README.md) · [Deutsch](README.de.md) · [Español](README.es.md) · Français · [Português](README.pt-BR.md) · [Türkçe](README.tr.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

</div>

## Comment ça marche

<table>
  <tr>
    <th width="33%">1. Photographiez</th>
    <th width="33%">2. Vérifiez</th>
    <th width="33%">3. Montez</th>
  </tr>
  <tr>
    <td><img src="../snap.png" alt="La page d'accueil sur un téléphone : un schéma de 555 et un bouton pour photographier le vôtre"></td>
    <td><img src="../check.png" alt="La photo d'un schéma au-dessus du schéma redessiné. Le condensateur C1 est repéré sur les deux, avec la question « Same on your schematic? » (Pareil sur votre schéma ?)"></td>
    <td><img src="../build.png" alt="Étape 8 sur 20 : un condensateur se dresse au-dessus des trous h7 et h8, avec ses pattes moins et plus repérées"></td>
  </tr>
  <tr>
    <td valign="top">Prenez votre schéma en photo, ouvrez un fichier LTspice <code>.asc</code> ou KiCad <code>.kicad_sch</code>, ou dessinez-le dans l'appli.</td>
    <td valign="top">Voyez ce qui a été lu à côté de votre photo, un composant à la fois. Pareil ? Continuez. Différent ? Corrigez.</td>
    <td valign="top">Chaque patte reçoit un trou. Les composants se placent un par un en 3D, et une liste de vérification arrive avant la mise sous tension.</td>
  </tr>
</table>

Les fichiers sont lus dans votre navigateur, sans IA. Les photos sont lues par Claude, et vous vérifiez chaque
composant par rapport à votre photo avant de monter le circuit.

## Ce qu'il connaît

- **466 composants**, des résistances et des 555 aux circuits logiques, aux amplificateurs opérationnels et
  aux MOSFET. Chaque broche vient de la datasheet du fabricant, lue au moins deux fois. La liste se trouve
  dans [`catalog/`](../../catalog/).
- **Cartes à microcontrôleur.** L'Arduino Uno et deux cartes ESP32 se posent à côté de la plaque ; l'Arduino
  Nano et le Raspberry Pi Pico s'enfichent dessus.
- **Câbles jumper ou fils rigides.** Les câbles jumper passent en arc au-dessus de la plaque ; les fils
  rigides sont coupés à longueur et posés à plat le long de ses rangées. Les fils rigides marchent aussi à
  côté d'un Arduino ou d'un ESP32 : seuls les fils de la carte elle-même restent des jumpers.
- **Vérifications avant la mise sous tension.** Il signale les erreurs qui grillent des composants ou
  empêchent un montage de TP de fonctionner : une LED à l'envers ou sans résistance, un condensateur
  électrolytique inversé, un circuit intégré non alimenté.
- **Un lien à partager.** Envoyez tout le circuit à votre binôme en un seul lien.

**Dites-nous quels composants vous utilisez en TP.** S'il manque des composants utilisés en TP à l'université,
en IUT, en BTS ou au lycée, donnez-nous leurs références dans une
[issue](https://github.com/boraiks/circuitplan.com/issues). Vous pouvez coller telle quelle la liste de
matériel de votre sujet de TP. Vous pouvez écrire en français. Nous lisons la datasheet deux fois avant de les
ajouter.

## Qualité de lecture des photos

**Environ 96 % de précision sur les schémas dessinés à la main, environ 98 % sur les schémas dessinés sur ordinateur.**

Mesuré en décembre 2026 sur 23 schémas que l'IA n'avait jamais vus, composant par composant et connexion par
connexion, en comparant avec des réponses écrites à la main avant la première lecture.

<details>
<summary>Détails</summary>

| | À la main | Sur ordinateur |
| --- | --- | --- |
| Schémas | 11 | 12 |
| Composants bien lus (F1) | 93,6 % | 98,3 % |
| Connexions bien lues (F1) | 99,0 % | 98,8 % |
| Schéma entièrement juste à la première lecture | 6 sur 11 | 11 sur 12 |
| Schéma entièrement juste après les questions de l'étape « Vérifiez » | 8 sur 11 | 12 sur 12 |

- La précision ci-dessus est la moyenne des deux scores F1. Le F1 compte dans les deux sens : tout ce qui est
  là est trouvé, et rien n'est ajouté qui n'y est pas.
- Les photos de schémas à la main viennent de [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd)
  (DFKI, CC BY) ; les schémas sur ordinateur ont été tirés au hasard parmi les schémas électriques de
  Wikimedia Commons. 7 autres ont été écartés parce qu'ils utilisent des composants que CircuitPlan ne sait
  pas monter, comme un appareil de mesure ou un afficheur qui n'existe que dans un simulateur.
- Les erreurs les plus courantes sur les dessins à la main : un µ manuscrit lu comme un n, une flèche prise
  pour un composant en trop. À l'étape « Vérifiez », une question est posée quand une seule des deux lectures
  a vu un composant.
- Ces jeux de test sont petits : prenez ces chiffres comme une indication, pas comme une promesse.

</details>

## Limites

- Ce n'est pas un simulateur. Il fait correspondre la plaque d'essai au schéma et repère les erreurs de
  câblage courantes, mais il ne peut pas dire si le circuit fait ce que vous voulez.
- Plaques d'essai pleine taille (830 points) uniquement, pour l'instant.
- Une photo peut quand même être mal lue, surtout un dessin à la main (voir plus haut). Comparez chaque
  composant à votre photo à l'étape « Vérifiez ».
- Version préliminaire. Comparez chaque étape avec votre schéma avant la mise sous tension.

## Confidentialité

Aucun compte nécessaire. Les fichiers LTspice et KiCad ne quittent jamais votre navigateur. Une photo n'est
envoyée à Claude (Anthropic) que lorsque vous appuyez sur « Read » ; notre serveur ne conserve rien, et
Anthropic la supprime normalement sous 30 jours et ne l'utilise pas pour entraîner ses modèles. Un lien de
partage contient le circuit, pas la photo. Si vous cochez « Keep my photo to improve CircuitPlan », nous
gardons cette photo et son circuit pendant un an, sans rien qui indique à qui elle appartient.

## Dans la presse

- [FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/), Japon, 6 décembre 2026 : une application qui transforme la photo d'un schéma en étapes de montage sur plaque d'essai (en japonais)

## Développement

Nécessite Node.js 22.18 ou plus récent.

```bash
npm install
npm run dev    # http://localhost:5173
npm test
```

La lecture des photos nécessite une clé d'API Claude dans `.env.local` (copiez `.env.example`). Tout le reste
fonctionne sans. Pour mesurer la qualité de lecture de vraies photos, mettez-les dans un dossier, chacune
accompagnée d'un corrigé fait à la main, puis lancez `npm run measure -- <folder>` (le fonctionnement est
décrit en haut de [`server/measure.ts`](../../server/measure.ts)).

Le montage proposé est faux ? [Ouvrez une issue](https://github.com/boraiks/circuitplan.com/issues) avec le
schéma. Pour ajouter un composant, voir [`catalog/README.md`](../../catalog/README.md) (en anglais).

## Licence

Copyright (C) 2026 boraiks. CircuitPlan est un logiciel libre distribué sous la
[GNU Affero General Public License v3.0](../../LICENSE) (AGPL-3.0-only). Vous pouvez l'utiliser, le modifier et le
partager. Si vous faites tourner une version modifiée pour d'autres personnes, par exemple sous forme de site
web, vous devez partager vos modifications sous la même licence.

Le nom et le logo CircuitPlan ne sont pas couverts par la licence : un fork ou un service construit sur ce
code doit porter son propre nom.

Cette version française s'appuie sur le README en anglais. En cas de différence, c'est la version anglaise qui
fait foi.
