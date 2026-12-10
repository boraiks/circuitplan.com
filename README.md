<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" width="120" height="120" alt="">
</picture>

# CircuitPlan

Turns a schematic into a breadboard layout you can build one step at a time.

<a href="https://circuitplan.com"><img src="docs/hero.webp" width="960" alt="A schematic is read and its parts are placed on a 3D breadboard, one by one, with jumper wires or flat wires."></a>

**[circuitplan.com](https://circuitplan.com)** · free, no account · open source

English · [Deutsch](docs/translations/README.de.md) · [Español](docs/translations/README.es.md) · [Français](docs/translations/README.fr.md) · [Português](docs/translations/README.pt-BR.md) · [Türkçe](docs/translations/README.tr.md) · [日本語](docs/translations/README.ja.md) · [简体中文](docs/translations/README.zh-CN.md)

</div>

## How it works

<table>
  <tr>
    <th width="33%">1. Snap</th>
    <th width="33%">2. Check</th>
    <th width="33%">3. Build</th>
  </tr>
  <tr>
    <td><img src="docs/snap.png" alt="The start page on a phone: a 555 schematic and a button to take a photo of yours"></td>
    <td><img src="docs/check.png" alt="A photo of a schematic above the redrawn one. Capacitor C1 is marked in both, with the question: same on your schematic?"></td>
    <td><img src="docs/build.png" alt="Step 8 of 20: a capacitor stands over holes h7 and h8, with its minus and plus legs marked"></td>
  </tr>
  <tr>
    <td valign="top">Take a photo of your schematic, open an LTspice <code>.asc</code>, KiCad <code>.kicad_sch</code> or SPICE netlist (<code>.cir</code>, <code>.net</code>) file, or draw it in the app.</td>
    <td valign="top">See what was read next to your photo, one part at a time. Same? Go on. Different? Fix it.</td>
    <td valign="top">Every leg gets a hole. The parts go in one by one in 3D, and a checklist comes before the power goes on.</td>
  </tr>
</table>

Files are read in your browser without AI. Photos are read with Claude, and you check each part against
your photo before you build.

## What it knows

- **466 parts**, from resistors and 555s to logic chips, op-amps and MOSFETs. Every pin comes from the
  maker's datasheet, read at least twice. The list is in [`catalog/`](catalog/).
- **Microcontroller boards.** The Arduino Uno and two ESP32 boards lie beside the breadboard; the
  Arduino Nano and the Raspberry Pi Pico sit on it.
- **Jumper or flat wires.** Jumper wires arch over the board; flat wires are cut to length and lie along
  its rows. Flat wires work beside an Arduino or ESP32 too: only the board's own wires stay jumpers.
- **Checks before power.** It warns about the mistakes that burn parts or leave a lab circuit dead: an
  LED the wrong way round or without a resistor, a reversed electrolytic, a chip with no power.
- **A short link to share.** Share gives a link like `circuitplan.com/s/k7Qm2xP` that opens the whole
  circuit. The same circuit always gets the same link, and a link is never deleted. If the short link can't
  be made, you get a longer one that holds the circuit itself and works without our server.
- **A community of circuits.** Post a circuit for others to find and build: see [Community](#community).

## Community

On the [Community page](https://circuitplan.com/#/community), students share circuits they made with
CircuitPlan, and anyone can open one, check it and build it. No account needed.

- **Post yours.** On the Build screen press Share, then *Post it in the community*. Give it a title and up
  to three topics: LED, Timer, Logic, Counter, Amplifier, Sensor, Motor, Sound, Power, Microcontroller or
  Lab sheet. It is on the page at once.
- **Find one.** Search a title or a part number (`555`, `74LS04`), or pick a topic. Each card shows the
  schematic; its arrow turns it to the finished breadboard, drawn in your browser.
- **Say it works.** Built a community circuit and it works? Press *It works* on its last step. *Most built*
  puts the circuits that worked for others first.
- **Report what doesn't belong.** The red flag on a card reports it, and reports from three networks hide it
  until we have looked at it. Pressed it by mistake? *Undo* takes it back the same day.

Nothing on the page says who posted, built or reported a circuit.

<details>
<summary>Looking after posts</summary>

Posts are rows of the `links` table in the D1 database. In its console:

```sql
-- the most reported first
SELECT name, title, reports FROM links WHERE reports > 0 ORDER BY reports DESC;
-- take a post off for good: it can't be posted again, its short link still opens
UPDATE links SET listed = -1 WHERE name = 'k7Qm2xP';
-- keep a post on whatever the reports
UPDATE links SET listed = 2 WHERE name = 'k7Qm2xP';
-- show a hidden post again
UPDATE links SET reports = 0 WHERE name = 'k7Qm2xP';
```

</details>

## How well photos are read

**About 96% accurate on hand-drawn schematics, about 98% on computer-drawn ones.**

Measured in December 2026 on schematics the reader had never seen, part by part and connection by
connection, against answers written by hand before the first read.

<details>
<summary>Details</summary>

| | Hand-drawn | Computer-drawn |
| --- | --- | --- |
| Parts read right (F1) | 93.6% | 98.3% |
| Connections read right (F1) | 99.0% | 98.8% |

- The accuracy above is the average of the two F1 scores. F1 counts both sides: every part or connection
  that is there is found, and nothing is added that isn't.
- The hand-drawn photos are from [CGHD](https://huggingface.co/datasets/lowercaseonly/cghd) (DFKI, CC BY),
  the computer-drawn ones picked at random from Wikimedia Commons' circuit diagrams. Schematics with parts
  CircuitPlan can't build, such as a meter or a simulator-only display, were left out.
- The usual mistakes on hand drawings are a handwritten µ read as n and an arrow read as an extra part. The
  Check screen asks about a part when only one of the two reads saw it.
- The test sets are still growing: take the numbers as a guide, not a promise.

</details>

## Use it from an AI chat (MCP)

CircuitPlan is also an MCP server at `https://circuitplan.com/mcp`, so an AI chat or coding agent can use the
same catalog, checks and breadboard layout instead of making up pins. Nothing to install and no account.

- **claude.ai and Claude Desktop:** Settings, Connectors, Add custom connector, with the URL
  `https://circuitplan.com/mcp`.
- **ChatGPT** (on the web): in [Plugins](https://chatgpt.com/plugins), press + and Add custom MCP server. Give
  the server URL `https://circuitplan.com/mcp` with No authentication, then Create as a plugin.
- **Claude Code:** `claude mcp add --transport http circuitplan https://circuitplan.com/mcp`
- **Cursor:** add it to `~/.cursor/mcp.json`, or to `.cursor/mcp.json` in a project:

  ```json
  { "mcpServers": { "circuitplan": { "url": "https://circuitplan.com/mcp" } } }
  ```

Then ask, for example, "Build this on a breadboard" with a photo of a schematic. It has four tools:

| Tool | What it does |
| --- | --- |
| `find_part` | Looks a part up in the catalog: its pins by number and name, and the datasheet page they come from. |
| `import_schematic` | Turns an LTspice or KiCad file, a SPICE netlist, or the chat's own reading of a photo, into a circuit. |
| `check_circuit` | Runs the checks of the Check screen: unknown parts and pins, a reversed LED, a chip with no power. |
| `plan_breadboard` | Gives the hole of every leg, the build steps, and a link that opens the 3D build. |

The chat reads a photo with its own model and reports only what is printed; the catalog decides which
pin each number is. None of the tools change anything: they only look things up and work things out.

Each network can make 500 tool calls a day. To count them, the server keeps a number for the day under a
keyed hash of the date and your network's address, never the address itself, and deletes it a day later.
It also logs each call's tool, how it ended and how long it took. It calls no AI and keeps no circuit,
schematic or part it is sent.

## Limits

- Not a simulator. It makes the breadboard match the schematic and catches common wiring mistakes, but it
  can't tell whether the circuit does what you want.
- Full-size (830-hole) breadboards only for now.
- A photo can still be read wrong, most often a hand drawing (see above). Check each part on the Check screen.
- Early version. Compare each step with your schematic before you power on.

## Privacy

No account needed. LTspice, KiCad and netlist files never leave your browser. A photo is sent to Claude (Anthropic)
only when you press Read; our server keeps nothing, and Anthropic normally deletes it within 30 days without
training on it. When you press Share, the circuit (not the photo) is kept on our server under its short
link, with the day it was first shared and nothing that says who shared it. To allow at most 50 links a day
from one network, the server keeps a count under a keyed hash of the date and your network's address, never
the address itself, and deletes it a day later. A circuit you post to the community is shown to everyone with
its title and topics, still with nothing that says who posted it; we take off posts that don't belong there.
Pressing "It works" at the end of a build of a circuit opened from someone's link sends that circuit, so it
is counted if it is a community post. "It works" and reports count once a day per network, kept under the
same kind of keyed hash and deleted a day later.
If you tick "Keep my photo to improve CircuitPlan", we keep that photo and its circuit for a year, with
nothing that says whose it is.
The MCP server calls no AI and keeps no circuit or schematic it is sent; for its daily limit it counts tool
calls per network (see [Use it from an AI chat](#use-it-from-an-ai-chat-mcp)).

## In the press

- [FabScene](https://fabscene.com/new/make/circuitplan-schematic-photo-to-breadboard-web-app/), Japan, 6 December 2026: an app that turns a photo of a schematic into breadboard build steps (in Japanese)

## Feedback

Got a wrong build? [Open an issue](https://github.com/boraiks/circuitplan.com/issues) with the schematic.
To add a part, see [`catalog/README.md`](catalog/README.md).

## License

Copyright (C) 2026 boraiks. CircuitPlan is free software under the
[GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). You can use, change and share it. If you
run a changed version for other people, for example as a website, you share your changes under the same
license.

The CircuitPlan name and logo are not covered by the license. You can fork the code to contribute or for your
own use as it is. If you run a changed version for other people or share it, give it a name and logo of its
own; saying it is based on CircuitPlan is fine, and a link back to circuitplan.com is always appreciated.
