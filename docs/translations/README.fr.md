<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Transforme un schéma en câblage sur plaque d'essai, à monter étape par étape.

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="Un schéma est lu, puis ses composants sont placés un par un sur une plaque d'essai en 3D, avec des câbles jumper ou des fils rigides."></a>

**[circuitplan.com](https://circuitplan.com)** · gratuit, sans compte · open source

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Mis en avant sur Hacker News : la une, 11 décembre 2026"></a><br>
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

## Ce qu'il connaît

- **466 composants**, des résistances et des 555 aux circuits logiques, aux amplificateurs opérationnels et
  aux MOSFET. Chaque broche vient de la datasheet du fabricant, lue au moins deux fois. La liste se trouve
  dans [`catalog/`](../../catalog/).
- **Cartes à microcontrôleur.** L'Arduino Uno et deux cartes ESP32 se posent à côté de la plaque ; l'Arduino
  Nano et le Raspberry Pi Pico s'enfichent dessus.
- **Câbles jumper ou fils rigides.** Les câbles jumper passent en arc au-dessus de la plaque ; les fils
  rigides sont coupés à longueur et posés à plat le long de ses rangées. Chaque étape vous indique la longueur
  à couper, en mm de trou à trou. Les fils rigides marchent aussi à côté d'un Arduino ou d'un ESP32 : seuls
  les fils de la carte elle-même restent des jumpers.
- **Vérifications avant la mise sous tension.** Il signale les erreurs qui grillent des composants ou
  empêchent un montage de TP de fonctionner : une LED à l'envers ou sans résistance, un condensateur
  électrolytique inversé, un circuit intégré non alimenté.
- **Un lien court à partager.** Share donne un lien comme `circuitplan.com/s/k7Qm2xP` qui ouvre tout le
  circuit. Le même circuit reçoit toujours le même lien, et un lien n'est jamais supprimé.
- **Une communauté de circuits.** Publiez un circuit pour que d'autres le trouvent et le montent : voir
  [Communauté](#communauté).

**Dites-nous quels composants vous utilisez en TP.** S'il manque des composants utilisés en TP à l'université,
en IUT, en BTS ou au lycée, donnez-nous leurs références dans une
[issue](https://github.com/boraiks/circuitplan.com/issues). Vous pouvez coller telle quelle la liste de
matériel de votre sujet de TP. Vous pouvez écrire en français. Nous lisons la datasheet deux fois avant de les
ajouter.

## Communauté

Sur la [page Communauté](https://circuitplan.com/#/community), des étudiants partagent des circuits faits avec
CircuitPlan, et chacun peut en ouvrir un, le vérifier et le monter. Aucun compte nécessaire.

- **Publiez le vôtre.** Sur l'écran Build, appuyez sur Share puis sur *Post it in the community*. Donnez-lui
  un titre et jusqu'à trois thèmes : LED, Timer, Logic, Counter, Amplifier, Sensor, Motor, Sound, Power,
  Microcontroller ou Lab sheet. Il apparaît aussitôt sur la page.
- **Trouvez-en un.** Cherchez un titre ou une référence de composant (`555`, `74LS04`), ou choisissez un
  thème. Chaque carte montre le schéma ; sa flèche la tourne vers la breadboard montée, dessinée dans votre
  navigateur.
- **Dites que ça marche.** Vous avez monté un circuit de la communauté et il fonctionne ? Appuyez sur
  *It works* à sa dernière étape. *Most built* met en premier les circuits qui ont marché chez d'autres.
- **Signalez ce qui n'a rien à faire là.** Le drapeau rouge d'une carte la signale ; des signalements venus de
  trois réseaux la masquent jusqu'à ce que nous l'ayons examinée. Appuyé par erreur ? *Undo* l'annule le jour
  même.

Rien sur la page n'indique qui a publié, monté ou signalé un circuit.

## Qualité de lecture des photos

**Environ 96 % de précision sur les schémas dessinés à la main, environ 98 % sur les schémas dessinés sur ordinateur.**

Mesuré en décembre 2026 sur des schémas que l'IA n'avait jamais vus, composant par composant et connexion par
connexion, en comparant avec des réponses écrites à la main avant la première lecture.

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

- Ce n'est pas un simulateur. Il fait correspondre la plaque d'essai au schéma et repère les erreurs de
  câblage courantes, mais il ne peut pas dire si le circuit fait ce que vous voulez.
- Plaques d'essai pleine taille (830 points) uniquement, pour l'instant.
- Une photo peut quand même être mal lue, surtout un dessin à la main (voir plus haut). Comparez chaque
  composant à votre photo à l'étape « Vérifiez ».
- Version préliminaire. Comparez chaque étape avec votre schéma avant la mise sous tension.

## Confidentialité

Aucun compte nécessaire. Les fichiers LTspice et KiCad ne quittent jamais votre navigateur. Une photo n'est
envoyée à Claude (Anthropic) que lorsque vous appuyez sur « Read » ; notre serveur ne conserve rien, et
Anthropic la supprime normalement sous 30 jours et ne l'utilise pas pour entraîner ses modèles. Quand vous
appuyez sur Share, le circuit (pas la photo) est conservé sur notre serveur sous son lien court, avec le jour où
il a été partagé pour la première fois et rien qui indique qui l'a partagé. Un circuit publié dans la
communauté est visible par tous avec son titre et ses thèmes, là encore sans rien qui vous désigne. Pour les
limites quotidiennes, nous ne gardons pas votre adresse réseau, mais un hachage à clé secrète, supprimé le
lendemain. Le serveur compte aussi, par jour et par pays, combien de fois chaque chose est faite (une photo
lue, un montage terminé, un circuit partagé), jamais qui l'a faite. Si vous cochez « Keep my photo to improve CircuitPlan », nous
gardons cette photo et son circuit pendant un an, sans rien qui indique à qui elle appartient.

## Dans la presse

- [FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/), Japon, 6 décembre 2026 : une application qui transforme la photo d'un schéma en étapes de montage sur plaque d'essai (en japonais)

## Vos retours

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
