<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Vous guide pas à pas pour monter votre schéma sur une plaque d'essai.

<a href="https://circuitplan.com"><img src="../hero.webp" width="720" height="405" alt="La photo d'un schéma est lue, ses composants sont listés et vérifiés, puis placés un par un sur une plaque d'essai en 3D, reliés par des câbles jumper ou des fils rigides. À la fin, une carte et un module sont choisis, leurs fils apparaissent, et ils sont montés eux aussi sur une plaque d'essai."></a>

**[circuitplan.com](https://circuitplan.com)** · gratuit, sans compte · open source · [je cherche des sponsors](#je-cherche-des-sponsors)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="À la une de Hacker News, 108 points, 11 décembre 2026"></a>&nbsp;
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
    <td><img src="../check.png" alt="En haut, la photo d'un schéma ; en dessous, le schéma redessiné. Le condensateur C1 est repéré sur les deux, avec la question « Same on your schematic? » (Est-ce pareil sur votre schéma ?)"></td>
    <td><img src="../build.png" alt="Étape 8 sur 20 : un condensateur au-dessus des trous c9 et c10, pattes plus et moins repérées"></td>
  </tr>
  <tr>
    <td valign="top">Prenez votre schéma en photo. Vous pouvez aussi ouvrir un fichier LTspice (<code>.asc</code>) ou KiCad (<code>.kicad_sch</code>), une netlist SPICE (<code>.cir</code>, <code>.net</code>), ou dessiner le circuit dans l'appli.</td>
    <td valign="top">Le résultat s'affiche avec votre photo. Passez les composants en revue un par un : c'est bon, continuez ; sinon, corrigez.</td>
    <td valign="top">Pour chaque patte, vous savez dans quel trou elle va. Placez les composants un par un en suivant la vue 3D, puis parcourez la liste de contrôle avant de mettre sous tension.</td>
  </tr>
</table>

Les fichiers sont lus directement dans votre navigateur, sans IA. Les photos, elles, sont lues par une IA, et
vous comparez chaque composant à votre photo avant de passer au montage.

## Ce que propose CircuitPlan

- **466 composants.** Tous les brochages viennent de la datasheet du fabricant et ont été vérifiés au moins
  deux fois. La liste est dans [`catalog/`](../../catalog/).
- **36 modules** de kits de démarrage et de robotique, comme le HC-SR04, un servo et un driver de moteurs. Leurs
  broches sont repérées par les inscriptions de votre propre carte, les fils d'un servo par leurs couleurs.
- **[Connect](https://circuitplan.com/#/connect).** Pas de schéma ? Choisissez votre carte et vos modules, et voyez où va chaque fil. Sans IA. Ensuite,
  vous montez le tout sur la plaque d'essai.
- **Cartes à microcontrôleur :** Arduino Uno et Nano, Raspberry Pi Pico et deux cartes ESP32.
- **Câbles jumper ou fils rigides.** Avec des fils rigides, chaque étape indique la longueur à couper, en mm.
- **Vérifications avant la mise sous tension :** LED ou condensateur électrolytique à l'envers, LED sans
  résistance, circuit intégré non alimenté, signal de 5 V sur une carte 3,3 V, moteur alimenté par la carte.
- **Partage.** Un lien court ouvre le circuit complet. Sur la [page
  Communauté](https://circuitplan.com/#/community), vous pouvez ouvrir les circuits publiés par d'autres, les
  vérifier et les monter.

**Quels composants utilisez-vous en TP ?** S'il en manque un que vous utilisez à la fac, en IUT, en BTS ou au
lycée, ouvrez une [issue](https://github.com/boraiks/circuitplan.com/issues) avec sa référence. Vous pouvez
aussi y coller telle quelle la liste de matériel de votre sujet de TP. N'hésitez pas à écrire en français. Je
vérifie deux fois la datasheet avant d'ajouter le composant.

## Les photos sont-elles bien lues ?

**Environ 97 % de précision, sur les schémas dessinés à la main comme sur ceux faits à l'ordinateur.** Mesuré en
décembre 2026 sur 33 schémas que l'IA n'avait jamais vus.

<details>
<summary>Détails</summary>

| | À la main | À l'ordinateur |
| --- | --- | --- |
| Composants bien lus (F1) | 95,5 % | 97,0 % |
| Connexions bien lues (F1) | 98,1 % | 96,6 % |

- Le pourcentage ci-dessus est la moyenne des deux scores F1. Le F1 pénalise aussi bien les oublis que les
  ajouts. Les bonnes réponses ont été écrites à la main avant la première lecture. Une puce dont le nom n'a pas
  été reconnu est comparée d'après les noms imprimés à ses broches.
- Les 16 schémas à la main viennent de [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) (DFKI, CC BY). Les
  17 schémas faits à l'ordinateur ont été créés avec des logiciels comme Proteus, KiCad, EasyEDA et Tinkercad,
  et viennent de Wikimedia Commons, GitHub et OSHWLab.
- Les erreurs les plus courantes sont un µ manuscrit lu comme un n, le contact mobile d'un interrupteur pris
  pour une autre de ses broches, et des fils qui se croisent sans point lus comme reliés. Quand les lectures ne
  s'accordent pas sur une valeur, un type de composant ou une broche, l'appli peut vous poser la question au
  moment de vérifier.
- Les jeux de test continuent de grossir : ces chiffres donnent un ordre de grandeur, pas une garantie.

</details>

## Limites

- CircuitPlan n'est pas un simulateur et ne vous dira pas si le circuit fait ce que vous attendez.
- Pour l'instant, seules les plaques d'essai pleine taille (830 points) sont prises en charge.
- Une photo peut être mal lue, surtout si le schéma est dessiné à la main. Comparez chaque étape à votre
  schéma avant de mettre sous tension.

## Confidentialité

Les fichiers LTspice et KiCad et les netlists ne quittent pas votre navigateur. Une photo n'est envoyée au
service d'IA (Anthropic) que lorsque vous appuyez sur « Read », et CircuitPlan ne la conserve que si vous
cochez la case prévue. Rien de ce que vous partagez n'indique qui vous êtes. Tous les détails (en anglais) :
[docs/privacy.md](../privacy.md).

## Vos retours

Le montage proposé est faux ? [Ouvrez une issue](https://github.com/boraiks/circuitplan.com/issues) et joignez
le schéma.

## Je cherche des sponsors

CircuitPlan est gratuit et sans publicité. Il s'adresse aux élèves et étudiants qui débutent en TP
d'électronique, à leurs enseignants et aux makers. Vous leur vendez des composants, des cartes ou des outils ?
Votre logo peut figurer sur toutes les pages du site, et ici.

**[Ce que reçoivent les sponsors (en anglais)](../sponsors.md)** ·
**[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## Licence

Copyright (C) 2026 boraiks. Logiciel libre sous [AGPL-3.0](../../LICENSE) (AGPL-3.0-only) : vous pouvez
l'utiliser, le modifier et le partager. Si vous mettez une version modifiée à la disposition d'autres
personnes, vous devez aussi publier vos modifications. Le nom et le logo ne sont pas couverts par la licence :
une version modifiée doit porter un autre nom.

En cas de différence, le README en anglais fait foi.
