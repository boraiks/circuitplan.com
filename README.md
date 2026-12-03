# CircuitPlan

**Paper in. Breadboard out.**

Take a photo of your lab schematic and build it on a breadboard, one step at a time in 3D.
Every chip's pins come from its datasheet. None is guessed.

### [Try it at circuitplan.com](https://circuitplan.com)

Free, no account, nothing to install. Works on a phone or a computer.

![A 555 timer schematic on paper next to the same circuit built on a breadboard](web/public/og.png)

## How it works

1. **Snap.** Take a photo or a screenshot of your schematic. Copy our prompt and the photo into the
   AI chat you already use, then paste its answer back.
2. **Check.** CircuitPlan draws what was read next to your photo and goes through it with you, one
   part at a time. Anything unsure is highlighted. Every part, wire and supply can be changed.
3. **Build.** Follow the steps: power, chips, wires, parts. Each one shows what to pick up and
   which holes it goes in. A checklist comes before you turn the power on.

**Building with a partner?** Press Share and send the link. It opens the same circuit on their screen.

![Step 19 of a build: a red LED goes into holes i4 and i5, with its plus and minus legs marked](docs/build.png)

> **Early version.** It works, but it has been tried on only a few real lab sheets so far.

## Why you can trust the wiring

A wrong pin can burn a chip, so:

- **AI only reads.** It says which parts are in the picture and what connects to what. Fixed rules
  in code pick the pins and the holes.
- **Pins come from datasheets.** Every chip links to its maker's datasheet and the page its pins
  were read on. A chip that isn't in the catalog can't be built.
- **You see who checked it.** The app says if a person has compared a chip with its datasheet, or
  only AI so far.
- **Nothing is hidden.** Schematics often leave out a chip's power pins. CircuitPlan adds them only
  when they can mean one thing, and tells you.
- **It can really be built.** Legs reach their holes, chips sit across the middle, and no hole is
  used twice.
- **Every board is checked again.** A separate check compares the finished board with your
  schematic. A board with a mistake is never shown.

## What it can build

| | |
| --- | --- |
| **Basics** | resistors, capacitors, diodes, zener diodes, LEDs, potentiometer, push button, buzzer |
| **Transistors** | 2N3904, BC547, 2N3906 |
| **Displays** | 7-segment |
| **Timers** | 555 |
| **Op-amps** | 741, LM358, TLV9062 (on an adapter board) |
| **Logic chips** | 74LS00, 02, 04, 08, 32, 47, 74, 86, 90, 138, 153 |
| **Board** | full size, 830 holes |
| **Supply** | one (`+V`, `GND`) or two (`+V`, `GND`, `-V`) |

If your chip is missing, CircuitPlan offers one that does the same job, when there is one.
The full list, with datasheets, is in [`catalog/`](catalog/).

**Which pictures work?** Simulator screenshots (LTspice, Proteus, Multisim, Falstad) work best.
Photos of printed schematics and hand drawings have been tried little, so check those carefully.

## What it is not

- **Not a simulator.** It makes sure your board matches your schematic, not that your schematic is right.
- **Not a drawing tool.** Draw in LTspice, KiCad or Falstad and bring the picture here.
- **Not a replacement for your eyes.** Compare the board with the schematic before you power it on.

## Privacy

No account and no tracking. Your photo and circuit stay in your browser and are gone when you close
the tab. The photo only goes to the AI chat you paste it into. A share link holds the circuit itself,
not the photo, and nothing is uploaded to make it.

## What's next

- [ ] **Built-in reading:** no more copying to an AI chat and back.
- [ ] **More boards:** half size, and boards with their power rails split in the middle.
- [ ] **File imports:** LTspice `.asc`, Falstad and KiCad files, read without AI.
- [ ] **"I have these parts":** pick a board and sensors (STM32, ESP32, Arduino, Pico...) and get the wiring.
- [ ] **MCP server:** your AI chat hands the circuit to CircuitPlan and gives you a link to the build.

## Help out

- **Check a part.** Open one in the app and choose "Check it yourself". It takes a datasheet and a
  few minutes.
- **Add a part.** One JSON file with its datasheet. [How it works](catalog/README.md).
- **Share a real lab schematic.** Remove names and student numbers first. It becomes a test.
- **Report a wrong build.** [Open an issue](https://github.com/boraiks/circuitplan.com/issues) with
  the picture. Nothing is more urgent than these.

## Run it yourself

Needs [Node.js](https://nodejs.org) 22.18 or newer.

```bash
npm install
npm run dev
```

`npm test` runs the tests. `npm run build` makes the site in `web/dist`.

| Folder | What is in it |
| --- | --- |
| `catalog/` | the parts and their datasheet sources |
| `core/` | reading, checking, placing and steps, with no dependencies |
| `web/` | the site: React and Three.js |
| `fixtures/` | example circuits for the app and the tests |

## License

[MIT](LICENSE)
