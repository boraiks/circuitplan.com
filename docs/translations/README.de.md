<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Macht aus einem Schaltplan einen Steckbrett-Aufbau, den du Schritt für Schritt nachbauen kannst.

<a href="https://circuitplan.com"><img src="../hero.webp" width="960" alt="Ein Schaltplan wird eingelesen, und seine Bauteile werden nacheinander auf ein 3D-Steckbrett gesetzt, mit Jumper-Kabeln oder Drahtbrücken."></a>

**[circuitplan.com](https://circuitplan.com)** · kostenlos, ohne Konto · Open Source

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Auf Hacker News vorgestellt: Startseite, 11. Dezember 2026"></a><br>
<a href="https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/"><img src="../fabscene.svg" width="280" height="56" alt="Vorgestellt auf FabScene, Japan, 6. Dezember 2026"></a>

[English](../../README.md) · Deutsch · [Español](README.es.md) · [Français](README.fr.md) · [Português](README.pt-BR.md) · [Türkçe](README.tr.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

</div>

## So funktioniert's

<table>
  <tr>
    <th width="33%">1. Fotografieren</th>
    <th width="33%">2. Prüfen</th>
    <th width="33%">3. Aufbauen</th>
  </tr>
  <tr>
    <td><img src="../snap.png" alt="Die Startseite auf einem Handy: ein 555-Schaltplan und ein Button, um deinen eigenen zu fotografieren"></td>
    <td><img src="../check.png" alt="Ein Foto eines Schaltplans über dem neu gezeichneten. Kondensator C1 ist in beiden markiert, mit der Frage „Same on your schematic?“ (Genauso in deinem Schaltplan?)"></td>
    <td><img src="../build.png" alt="Schritt 8 von 20: ein Kondensator steht über den Löchern h7 und h8, sein Minus- und Plusbeinchen sind markiert"></td>
  </tr>
  <tr>
    <td valign="top">Fotografiere deinen Schaltplan, öffne eine LTspice-Datei (<code>.asc</code>) oder KiCad-Datei (<code>.kicad_sch</code>) oder zeichne ihn in der App.</td>
    <td valign="top">Sieh dir direkt neben deinem Foto an, was erkannt wurde, ein Bauteil nach dem anderen. Gleich? Weiter. Anders? Korrigieren.</td>
    <td valign="top">Jedes Beinchen bekommt ein Loch. Die Bauteile kommen nacheinander in 3D aufs Steckbrett, und vor dem Einschalten gibt es eine Checkliste.</td>
  </tr>
</table>

Dateien werden ohne KI direkt in deinem Browser eingelesen. Fotos liest Claude ein, und du vergleichst jedes
Bauteil mit deinem Foto, bevor du aufbaust.

## Was es kennt

- **466 Bauteile**, von Widerständen und 555ern bis zu Logik-ICs, Operationsverstärkern und MOSFETs. Jeder Pin
  stammt aus dem Datenblatt des Herstellers, das mindestens zweimal gelesen wurde. Die Liste liegt in
  [`catalog/`](../../catalog/).
- **Mikrocontroller-Boards.** Der Arduino Uno und zwei ESP32-Boards liegen neben dem Steckbrett; der Arduino
  Nano und der Raspberry Pi Pico stecken darauf.
- **Jumper-Kabel oder Drahtbrücken.** Jumper-Kabel spannen sich im Bogen über das Steckbrett; Drahtbrücken
  werden auf Länge geschnitten und liegen flach entlang der Reihen. Jeder Schritt sagt dir, wie lang du den
  Draht schneidest, in mm von Loch zu Loch. Drahtbrücken gehen auch neben einem Arduino oder ESP32: Nur die
  Verbindungen zum Board selbst bleiben Jumper-Kabel.
- **Prüfung vor dem Einschalten.** Warnt vor den Fehlern, bei denen Bauteile durchbrennen oder die Schaltung
  im Labor tot bleibt: eine LED falsch herum oder ohne Vorwiderstand, ein verpolter Elko, ein IC ohne
  Versorgung.
- **Ein kurzer Link zum Teilen.** Share gibt einen Link wie `circuitplan.com/s/k7Qm2xP`, der die ganze
  Schaltung öffnet. Dieselbe Schaltung bekommt immer denselben Link, und ein Link wird nie gelöscht.
- **Eine Community für Schaltungen.** Stell eine Schaltung ein, damit andere sie finden und aufbauen: siehe
  [Community](#community).

**Schreib uns, welche Bauteile ihr im Labor nutzt.** Wenn im Labor an deiner Uni, Hochschule oder Berufsschule
Bauteile verwendet werden, die hier noch fehlen, schreib die Typenbezeichnungen in ein
[Issue](https://github.com/boraiks/circuitplan.com/issues). Du kannst auch einfach die Stückliste aus deiner
Versuchsanleitung einfügen. Gern auf Deutsch. Wir lesen das Datenblatt zweimal und nehmen die Bauteile dann
auf.

## Community

Auf der [Community-Seite](https://circuitplan.com/#/community) teilen Studierende und Schüler Schaltungen, die
sie mit CircuitPlan gemacht haben, und jeder kann eine öffnen, prüfen und aufbauen. Kein Konto nötig.

- **Stell deine ein.** Drück auf dem Build-Bildschirm Share und dann *Post it in the community*. Gib ihr einen
  Titel und bis zu drei Themen: LED, Timer, Logic, Counter, Amplifier, Sensor, Motor, Sound, Power,
  Microcontroller oder Lab sheet. Sie steht sofort auf der Seite.
- **Finde eine.** Such nach einem Titel oder einer Teilenummer (`555`, `74LS04`) oder wähl ein Thema. Jede
  Karte zeigt den Schaltplan; ihr Pfeil dreht sie zum fertig bestückten Steckbrett, gezeichnet in deinem
  Browser.
- **Sag, dass sie funktioniert.** Du hast eine Schaltung aus der Community aufgebaut, und sie läuft? Drück im
  letzten Schritt *It works*. *Most built* zeigt zuerst die Schaltungen, die bei anderen funktioniert haben.
- **Melde, was nicht dorthin gehört.** Die rote Fahne auf einer Karte meldet sie; Meldungen aus drei Netzen
  blenden sie aus, bis wir sie angesehen haben. Aus Versehen gedrückt? *Undo* nimmt die Meldung am selben Tag
  zurück.

Nichts auf der Seite verrät, wer eine Schaltung eingestellt, aufgebaut oder gemeldet hat.

## Wie gut Fotos gelesen werden

**Handgezeichnete Schaltpläne werden zu etwa 96 % richtig gelesen, am Computer gezeichnete zu etwa 98 %.**

Gemessen im Dezember 2026 an Schaltplänen, die die KI noch nie gesehen hatte, Bauteil für Bauteil und
Verbindung für Verbindung, verglichen mit Lösungen, die vor dem ersten Lesen von Hand aufgeschrieben wurden.

<details>
<summary>Details</summary>

| | Handgezeichnet | Am Computer gezeichnet |
| --- | --- | --- |
| Bauteile richtig gelesen (F1) | 93,6 % | 98,3 % |
| Verbindungen richtig gelesen (F1) | 99,0 % | 98,8 % |

- Die Genauigkeit oben ist der Mittelwert der beiden F1-Werte. F1 zählt beide Seiten: Alles, was da ist, wird
  gefunden, und nichts wird hinzugefügt, was nicht da ist.
- Die handgezeichneten Fotos stammen aus [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) (DFKI,
  CC BY), die am Computer gezeichneten wurden zufällig aus den Schaltplänen auf Wikimedia Commons ausgewählt.
  Schaltpläne mit Bauteilen, die CircuitPlan nicht aufbauen kann, etwa einem Messgerät oder einer Anzeige, die
  es nur im Simulator gibt, wurden nicht gewertet.
- Typische Fehler bei Handzeichnungen: Ein handgeschriebenes µ wird als n gelesen, ein Pfeil als zusätzliches
  Bauteil. Im Schritt „Prüfen“ wird nachgefragt, wenn nur eine der beiden Lesungen ein Bauteil gesehen hat.
- Die Testsätze wachsen noch: Nimm die Zahlen als Anhaltspunkt, nicht als Versprechen.

</details>

## Grenzen

- Kein Simulator. Es sorgt dafür, dass das Steckbrett zum Schaltplan passt, und findet häufige
  Verdrahtungsfehler, kann aber nicht sagen, ob die Schaltung das tut, was du willst.
- Vorerst nur Steckbretter in voller Größe (830 Kontakte).
- Ein Foto kann trotzdem falsch gelesen werden, am ehesten eine Handzeichnung (siehe oben). Vergleiche im
  Schritt „Prüfen“ jedes Bauteil mit deinem Foto.
- Frühe Version. Vergleiche jeden Schritt mit deinem Schaltplan, bevor du einschaltest.

## Datenschutz

Kein Konto nötig. LTspice- und KiCad-Dateien verlassen nie deinen Browser. Ein Foto wird nur dann an Claude
(Anthropic) geschickt, wenn du auf „Read“ drückst; unser Server speichert nichts, und Anthropic löscht es
normalerweise innerhalb von 30 Tagen und verwendet es nicht zum Training. Wenn du Share drückst, wird die
Schaltung (nicht das Foto) unter ihrem kurzen Link auf unserem Server gespeichert, mit dem Tag, an dem sie
zuerst geteilt wurde, und ohne Angaben dazu, wer sie geteilt hat. Eine Schaltung, die du in der Community
einstellst, ist mit Titel und Themen für alle sichtbar, ebenfalls ohne Angaben zu dir. Für die Tageslimits wird
nicht deine Netzwerkadresse gespeichert, sondern ein Hash mit geheimem Schlüssel, der nach einem Tag gelöscht
wird. Außerdem zählt der Server für jeden Tag und jedes Land, wie oft etwas getan wurde (ein Foto gelesen,
ein Aufbau beendet, eine Schaltung geteilt), aber nie, wer es getan hat. Wenn du „Keep my photo to improve CircuitPlan“ ankreuzt, behalten wir dieses Foto
und seine Schaltung ein Jahr lang, ohne Angaben dazu, von wem es stammt.

## In der Presse

- [FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/), Japan, 6. Dezember 2026: eine App, die aus dem Foto eines Schaltplans die Schritte für das Steckbrett macht (auf Japanisch)

## Rückmeldung

Kam ein falscher Aufbau heraus? [Eröffne ein Issue](https://github.com/boraiks/circuitplan.com/issues) mit dem
Schaltplan. Wie du ein Bauteil hinzufügst, steht in [`catalog/README.md`](../../catalog/README.md) (auf Englisch).

## Lizenz

Copyright (C) 2026 boraiks. CircuitPlan ist freie Software unter der
[GNU Affero General Public License v3.0](../../LICENSE) (AGPL-3.0-only). Du darfst sie nutzen, verändern und
weitergeben. Wenn du eine veränderte Version für andere betreibst, zum Beispiel als Website, musst du deine
Änderungen unter derselben Lizenz teilen.

Der Name CircuitPlan und das Logo fallen nicht unter die Lizenz: Ein Fork oder ein Dienst auf Basis dieses
Codes braucht einen eigenen Namen.

Diese deutsche Fassung beruht auf der englischen README. Wenn sie sich unterscheiden, gilt die englische
Fassung.
