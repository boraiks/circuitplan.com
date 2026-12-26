<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../logo-dark.svg">
  <img src="../logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Zeigt dir Schritt für Schritt, wie du deinen Schaltplan auf dem Steckbrett aufbaust.

<a href="https://circuitplan.com"><img src="../hero.webp" width="720" height="405" alt="Ein Foto eines Schaltplans wird gelesen, die Bauteile werden aufgelistet und geprüft und landen dann nacheinander auf einem 3D-Steckbrett, verbunden mit Jumperkabeln oder Drahtbrücken. Zum Schluss werden ein Board und ein Modul ausgewählt, ihre Kabel erscheinen, und auch sie kommen auf ein Steckbrett."></a>

**[circuitplan.com](https://circuitplan.com)** · kostenlos, ohne Konto · Open Source · [Sponsoren gesucht](#sponsoren-gesucht)

<a href="https://news.ycombinator.com/item?id=50818495"><img src="../hacker-news.svg" width="280" height="56" alt="Auf der Startseite von Hacker News, 108 Punkte, 11. Dezember 2026"></a>&nbsp;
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
    <td><img src="../snap.png" alt="Die Startseite auf dem Handy: ein 555-Schaltplan und ein Button, um den eigenen zu fotografieren"></td>
    <td><img src="../check.png" alt="Oben das Foto eines Schaltplans, darunter die neu gezeichnete Fassung. In beiden ist der Kondensator C1 markiert, dazu die Frage „Same on your schematic?“ (Ist das in deinem Schaltplan auch so?)"></td>
    <td><img src="../build.png" alt="Schritt 8 von 20: ein Kondensator über den Löchern c9 und c10, Plus- und Minusbeinchen sind markiert"></td>
  </tr>
  <tr>
    <td valign="top">Fotografiere deinen Schaltplan. Du kannst auch eine Datei aus LTspice (<code>.asc</code>) oder KiCad (<code>.kicad_sch</code>) oder eine SPICE-Netzliste (<code>.cir</code>, <code>.net</code>) öffnen oder die Schaltung in der App zeichnen.</td>
    <td valign="top">Das Ergebnis siehst du zusammen mit deinem Foto. Geh die Bauteile einzeln durch: Was stimmt, bestätigst du, was nicht stimmt, korrigierst du.</td>
    <td valign="top">Für jedes Beinchen steht fest, in welches Loch es kommt. Du steckst ein Bauteil nach dem anderen, immer mit der 3D-Ansicht vor Augen. Vor dem Einschalten gibt es noch eine Checkliste.</td>
  </tr>
</table>

Dateien werden direkt im Browser gelesen, ganz ohne KI. Fotos liest eine KI, und bevor du mit dem Aufbau
anfängst, vergleichst du jedes Bauteil mit deinem Foto.

## Was drin ist

- **466 Bauteile.** Jede Pinbelegung stammt aus dem Datenblatt des Herstellers und ist mindestens zweimal
  geprüft. Die Liste liegt in [`catalog/`](../../catalog/).
- **36 Module** aus Starter-Kits und der Robotik, zum Beispiel der HC-SR04, ein Servo und ein Motortreiber. Ihre
  Pins richten sich nach der Beschriftung auf deinem eigenen Modul, beim Servo nach den Kabelfarben.
- **[Connect](https://circuitplan.com/#/connect).** Kein Schaltplan? Wähl dein Board und deine Module aus und sieh, welches Kabel wohin kommt. Ganz ohne
  KI. Danach baust du alles auf dem Steckbrett auf.
- **Mikrocontroller-Boards:** Arduino Uno und Nano, Raspberry Pi Pico und zwei ESP32-Boards.
- **Jumperkabel oder Drahtbrücken.** Bei Drahtbrücken steht in jedem Schritt, auf wie viele Millimeter du den
  Draht kürzt.
- **Prüfung vor dem Einschalten:** LED oder Elko verpolt, LED ohne Vorwiderstand, IC ohne Versorgungsspannung,
  5-V-Signal an einem 3,3-V-Board, Motor direkt vom Board versorgt.
- **Teilen.** Ein Kurzlink öffnet die komplette Schaltung. Auf der
  [Community-Seite](https://circuitplan.com/#/community) findest du Schaltungen von anderen, die du prüfen und
  nachbauen kannst.

**Welche Bauteile nutzt ihr im Labor?** Fehlt hier etwas, das ihr an der Uni, der Hochschule oder der
Berufsschule verwendet? Dann schreib die Typenbezeichnung in ein
[Issue](https://github.com/boraiks/circuitplan.com/issues). Du kannst auch einfach die Materialliste aus der
Versuchsanleitung hineinkopieren, gern auf Deutsch. Ich prüfe das Datenblatt zweimal und nehme das Bauteil
auf.

## Wie zuverlässig werden Fotos gelesen?

**Rund 97 % Genauigkeit, bei handgezeichneten wie bei am Computer gezeichneten Schaltplänen.** Gemessen im
Dezember 2026 mit 33 Schaltplänen, die die KI noch nie gesehen hatte.

<details>
<summary>Details</summary>

| | Von Hand gezeichnet | Am Computer gezeichnet |
| --- | --- | --- |
| Richtig erkannte Bauteile (F1) | 95,5 % | 97,0 % |
| Richtig erkannte Verbindungen (F1) | 98,1 % | 96,6 % |

- Der Prozentwert oben ist der Durchschnitt der beiden F1-Werte. Bei F1 zählt beides als Fehler: was
  übersehen und was dazugedichtet wurde. Die richtigen Antworten wurden vor dem ersten Lesen von Hand
  aufgeschrieben. Chips, deren Name nicht erkannt wurde, werden anhand der Namen an ihren Pins verglichen.
- Die 16 Handzeichnungen stammen aus [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) (DFKI, CC BY). Die 17
  Computerzeichnungen entstanden in Programmen wie Proteus, KiCad, EasyEDA und Tinkercad und kommen von
  Wikimedia Commons, GitHub und OSHWLab.
- Typische Fehler: Ein handschriftliches µ wird als n gelesen, der bewegliche Kontakt eines Schalters mit einem
  anderen Anschluss verwechselt, oder Leitungen, die sich ohne Punkt kreuzen, gelten als verbunden. Sind sich
  die Durchgänge bei einem Wert, einer Bauteilart oder einem Anschluss uneinig, fragt die App beim Prüfen
  eventuell nach.
- Die Testsammlung wächst noch. Die Zahlen sind ein Anhaltspunkt, keine Garantie.

</details>

## Grenzen

- CircuitPlan ist kein Simulator und sagt dir nicht, ob die Schaltung tut, was sie soll.
- Bisher werden nur große Steckbretter mit 830 Kontakten unterstützt.
- Beim Lesen von Fotos passieren Fehler, vor allem bei Handzeichnungen. Vergleiche jeden Schritt mit deinem
  Schaltplan, bevor du einschaltest.

## Datenschutz

LTspice- und KiCad-Dateien sowie Netzlisten verlassen deinen Browser nicht. Ein Foto geht erst an den
KI-Dienst (Anthropic), wenn du auf „Read“ drückst. CircuitPlan speichert es nur, wenn du das entsprechende
Häkchen setzt. Wer eine Schaltung geteilt hat, ist nicht zu sehen. Alle Details (Englisch):
[docs/privacy.md](../privacy.md).

## Feedback

Der Aufbau stimmt nicht? [Öffne ein Issue](https://github.com/boraiks/circuitplan.com/issues) und häng den
Schaltplan an.

## Sponsoren gesucht

CircuitPlan ist kostenlos und werbefrei. Gedacht ist CircuitPlan für alle, die gerade ihr erstes
Elektronikpraktikum machen, für ihre Lehrkräfte und für Maker. Ihr verkauft Bauteile, Boards oder Werkzeug an
genau diese Leute? Dann kann euer Logo auf jeder Seite der Website und hier stehen.

**[Was Sponsoren bekommen (Englisch)](../sponsors.md)** ·
**[hello@circuitplan.com](mailto:hello@circuitplan.com)**

## Lizenz

Copyright (C) 2026 boraiks. Freie Software unter der [AGPL-3.0](../../LICENSE) (AGPL-3.0-only): Du darfst sie
nutzen, verändern und weitergeben. Wenn du eine veränderte Version für andere bereitstellst, musst du auch
deine Änderungen veröffentlichen. Name und Logo gehören nicht zur Lizenz, eine veränderte Version braucht also
einen eigenen Namen.

Bei Abweichungen gilt die englische README.
