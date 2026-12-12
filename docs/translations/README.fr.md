<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Transforme un schéma en câblage sur plaque d'essai, à monter étape par étape.

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="Un schéma est lu, puis ses composants sont placés un par un sur une plaque d'essai en 3D, avec des câbles jumper ou des fils rigides."></a>

**[circuitplan.com](https://circuitplan.com)** · gratuit, sans compte · open source · [sponsors recherchés](#sponsors-recherchés)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Mis en avant sur Hacker News : la une, 90 points, 11 décembre 2026"></a><br>
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="Présenté sur FabScene, Japon, 6 décembre 2026"></a>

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

## Sponsors recherchés

CircuitPlan est gratuit et sans publicité. C'est un projet mené en solo, encore sans sponsor : je paie donc de
ma poche chaque photo lue. Il est fait pour les élèves et étudiants dans leurs premiers TP d'électronique, leurs
enseignants et les makers. Si vous leur vendez des composants, des cartes ou des outils, votre logo peut figurer
sur chaque page du site et ici.

**[Ce que reçoivent les sponsors (en anglais)](../sponsors.md)** · **[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## Ce qu'il connaît

- **466 composants.** Chaque broche vient de la datasheet du fabricant, lue au moins deux fois. La liste se
  trouve dans [`catalog/`](../../catalog/).
- **Cartes à microcontrôleur :** Arduino Uno et Nano, Raspberry Pi Pico et deux cartes ESP32.
- **Câbles jumper ou fils rigides.** Pour un fil rigide, chaque étape indique la longueur à couper, en mm.
- **Vérifications avant la mise sous tension :** une LED ou un condensateur électrolytique à l'envers, une LED
  sans résistance, un circuit intégré non alimenté.
- **Partage.** Un lien court ouvre tout le circuit, et sur la [page Communauté](https://circuitplan.com/#/community)
  vous pouvez ouvrir, vérifier et monter ce que d'autres ont publié.

**Dites-nous quels composants vous utilisez en TP.** S'il manque des composants utilisés en TP à l'université,
en IUT, en BTS ou au lycée, donnez-nous leurs références dans une
[issue](https://github.com/boraiks/circuitplan.com/issues). Vous pouvez coller telle quelle la liste de
matériel de votre sujet de TP. Vous pouvez écrire en français. Nous lisons la datasheet deux fois avant de les
ajouter.

## Qualité de lecture des photos

**Environ 96 % de précision sur les schémas dessinés à la main, environ 98 % sur les schémas dessinés sur ordinateur.**
Mesuré en décembre 2026 sur des schémas que l'IA n'avait jamais vus.

<details>
<summary>Détails</summary>

| | À la main | Sur ordinateur |
| --- | --- | --- |
| Composants bien lus (F1) | 93,6 % | 98,3 % |
| Connexions bien lues (F1) | 99,0 % | 98,8 % |

- La précision ci-dessus est la moyenne des deux scores F1. Le F1 compte dans les deux sens : tout ce qui est
  là est trouvé, et rien n'est ajouté qui n'y est pas.
- Les photos de schémas à la main viennent de [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd)
  (DFKI, CC BY) ; les schémas sur ordinateur ont été tirés au hasard parmi les schémas électriques de
  Wikimedia Commons. Les schémas avec des composants que CircuitPlan ne sait pas monter, comme un appareil de
  mesure ou un afficheur qui n'existe que dans un simulateur, ont été écartés.
- Les erreurs les plus courantes sur les dessins à la main : un µ manuscrit lu comme un n, une flèche prise
  pour un composant en trop. À l'étape « Vérifiez », une question est posée quand une seule des deux lectures
  a vu un composant.
- Ces jeux de test s'agrandissent encore : prenez ces chiffres comme une indication, pas comme une promesse.

</details>

## Limites

- Ce n'est pas un simulateur : il ne peut pas dire si le circuit fait ce que vous voulez.
- Plaques d'essai pleine taille (830 points) uniquement, pour l'instant.
- Une photo peut être mal lue, surtout un dessin à la main. Comparez chaque étape avec votre schéma avant la mise
  sous tension.

## Confidentialité

Les fichiers LTspice et KiCad ne quittent jamais votre navigateur. Une photo n'est envoyée à Claude (Anthropic)
que lorsque vous appuyez sur « Read », et nous ne la gardons que si vous cochez la case prévue pour cela. Rien de
ce que vous partagez n'indique qui vous êtes. Tous les détails (en anglais) : [docs/privacy.md](../privacy.md).

## Vos retours

Le montage proposé est faux ? [Ouvrez une issue](https://github.com/boraiks/circuitplan.com/issues) avec le
schéma.

## Licence

Copyright (C) 2026 boraiks. Logiciel libre sous [AGPL-3.0](../../LICENSE) (AGPL-3.0-only) : utilisez-le,
modifiez-le, partagez-le. Si vous faites tourner une version modifiée pour d'autres personnes, partagez aussi vos
modifications. Le nom et le logo ne sont pas couverts par la licence : une version modifiée doit porter son propre
nom.

Cette version française s'appuie sur le README en anglais. En cas de différence, c'est la version anglaise qui
fait foi.
