<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" width="112" height="112" alt="">
</picture>

# CircuitPlan

### Paper in. Breadboard out.

**Take a photo of a schematic. Build it on a breadboard, hole by hole, in 3D.**

<a href="https://circuitplan.com"><img src="docs/hero.webp" width="960" alt="The app at work. A schematic on paper is scanned and its parts go into a 3D breadboard. Then three steps: 1 Snap, a photo of a schematic is taken and read. 2 Check, every part is compared with the photo. 3 Build, the parts go into the board one by one, each with its holes marked, and the LED blinks."></a>

### [Try it at circuitplan.com](https://circuitplan.com)

<table>
  <tr>
    <th width="25%">140 parts and counting</th>
    <th width="25%">Pins from datasheets</th>
    <th width="25%">Checked twice</th>
    <th width="25%">Free</th>
  </tr>
  <tr>
    <td align="center" valign="top">From a resistor to a 7-segment display</td>
    <td align="center" valign="top">Never guessed: each chip links to the page its pins were read on</td>
    <td align="center" valign="top">A second check compares every board with your schematic</td>
    <td align="center" valign="top">Open source, no account, on a phone or a computer</td>
  </tr>
</table>

</div>

**Your schematic says what connects. It doesn't say which of the 830 holes.** Working that out is
slow, and one leg in the wrong row can burn a chip. CircuitPlan picks every hole, checks the board
and shows you one step at a time. You only follow the steps.

> **Early version.** It works, but it has been tried on only a few real lab sheets so far.

## How it works

<table>
  <tr>
    <th width="33%">1. Snap</th>
    <th width="33%">2. Check</th>
    <th width="33%">3. Build</th>
  </tr>
  <tr>
    <td><img src="docs/snap.png" alt="The start page on a phone, with a button to take a photo of your schematic"></td>
    <td><img src="docs/check.png" alt="A photo of a schematic above the redrawn one. Capacitor C1 is marked in both, with the question: same on your schematic?"></td>
    <td><img src="docs/build.png" alt="Step 15 of 20: a capacitor stands over holes h7 and h8, with its plus and minus legs marked"></td>
  </tr>
  <tr>
    <td valign="top">Take a photo or a screenshot, and press Read. AI lists the parts and what connects to what. You can also use the AI chat you already have.</td>
    <td valign="top">See what was read next to your photo, one part at a time. Same? Go on. Different? Fix it. You can change every part and wire.</td>
    <td valign="top">Each step shows what to pick up and which holes it goes in. A checklist comes before you turn the power on.</td>
  </tr>
</table>

**No schematic yet?** Draw one. Pick parts, pull wires from leg to leg, and build it the same way,
with the same checks. Works with a finger too.

![A 555 circuit on the drawing sheet, with a wire being pulled from the chip to a resistor, and the list of parts next to it](docs/draw.png)

**Drew it in LTspice or KiCad?** Drop the `.asc` or `.kicad_sch` file on the start page instead of a
photo. It is read in your browser, without AI, and you check it the same way. A part made from your own
LTspice symbol needs its `.asy` file too: drop them together.

**Building with a partner?** Press Share (on a phone it is in the menu) and send the link. It opens the
same circuit on their screen.

## Why you can trust the wiring

No pin and no hole is guessed:

- **AI only reads.** It says which parts are in your photo and what connects to what. Fixed rules
  in code pick the pins and the holes.
- **It reads twice.** Where the two reads differ, a stronger AI looks closer, and the app asks you about
  the wires that are still unclear.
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

![The NE555P in 3D with all 8 pins named, and links to the datasheet pages they come from](docs/part.png)

## What it can build

![Twelve of the parts in 3D, from a resistor to a logic chip](docs/parts.png)

| | |
| --- | --- |
| **Basics** | resistors, capacitors, inductors, diodes, zener diodes, LEDs, photoresistor, thermistor, potentiometer, push button, slide switch, buzzer |
| **Transistors** | 2N3904, 2N3906, PN2222A, P2N2222A, BC237, BC327, BC337, BC547, BC557, BD135, TIP31C, TIP120 |
| **MOSFETs and JFETs** | 2N7000, BS170, IRF520, 2N5457, MPF102, BF245A, J113 |
| **Regulators** | 7805, 7812, 78L05, 7905, 7912, LM317, 723 |
| **Displays** | 7-segment |
| **Timers** | 555, 556 |
| **Op-amps** | 741, LM358, LM324, TL071, TL072, TL074, TL081, TL082, TL084, LF353, LF356, LF411, OP07, TLV9062 (on an adapter board) |
| **Comparators** | LM311, LM339, LM393 |
| **Logic gates** | 74LS00, 02, 03, 04, 06, 08, 10, 11, 14, 20, 21, 27, 30, 32, 86, 266; 74HC00, 02, 04, 08, 14, 32, 86; CD4001, 4011, 4071, 4081, 4093 |
| **Flip-flops and registers** | 74LS73, 74, 75, 76, 109, 112, 164, 165, 173, 174, 175, 194, 373, 374; 74HC74, 595; CD4013 |
| **Counters** | 74LS90, 93, 161, 163, 191, 193, 390, 393; CD4017, 4026 |
| **More logic** | 74LS47, 48, 83, 85, 125, 126, 138, 139, 148, 151, 153, 155, 157, 244, 245, 283; CD4007, 4066, 4511 |
| **Others** | LM35, LM386, 4N35, ADC0804, DAC0808 |
| **Board** | full size, 830 holes |
| **Supply** | one (`+V`, `GND`) or two (`+V`, `GND`, `-V`) |

These are the parts 75 university lab sheets ask for most ([the count](catalog/README.md)). If yours
is missing, CircuitPlan offers one that does the same job, when there is one. If your schematic only
says "MOSFET", it asks which one you have. The full list, with datasheets, is in [`catalog/`](catalog/).

**Which pictures work?** Clear pictures of circuits with one chip are read best. With more chips, or wires
that cross a lot, expect questions. Photos of printed schematics and hand drawings have been tried little,
so check those carefully.

## What it is not

- **Not a simulator.** It makes sure your board matches your schematic, not that your schematic is right.
- **Not a replacement for your eyes.** Compare the board with the schematic before you power it on.

## Privacy

No account and no tracking. Your circuit stays in your browser and is gone when you close the tab.
Your photo leaves it only to be read: it goes to the AI chat you paste it into, or, if you press "Read
this schematic", to our AI scan, which uses Claude by Anthropic. Our server passes it on and keeps
nothing, and Anthropic normally deletes it within 30 days and doesn't train on it. A share link holds the circuit
itself, not the photo, and nothing is uploaded to make it. An LTspice or KiCad file never leaves your
browser.

If you tick "Keep my photo to improve CircuitPlan", we keep that photo, what was read from it and the
circuit you build from it, for a year. Nothing says whose it is, only we can see it, and the box is never
ticked for you.

## What's next

- [ ] **More boards:** half size, and boards with their power rails split in the middle.
- [ ] **Check your build from a photo:** before you power on, a photo of your breadboard is compared with
  the guide, and only what doesn't match is pointed out. It never says "it's all correct".
- [x] **File imports:** LTspice `.asc` and KiCad `.kicad_sch` files, read without AI.
- [ ] **Falstad imports:** open a circuit from the Falstad simulator the same way.
- [ ] **"I have these parts":** pick a board and sensors (STM32, ESP32, Arduino, Pico...) and get the wiring.
- [ ] **MCP server:** your AI chat hands the circuit to CircuitPlan and gives you a link to the build.

## Help out

- **Check a part.** Open one in the app and choose "Check it yourself". It takes a datasheet and a
  few minutes.
- **Add a part.** One JSON file with its datasheet. [How it works](catalog/README.md).
- **Share a real lab schematic.** Remove names and student numbers first. It becomes a test.
- **Report a wrong build.** Choose "Something was wrong" on the last step of the build, or
  [open an issue](https://github.com/boraiks/circuitplan.com/issues) with the picture. Nothing is
  more urgent than these.

## Run it yourself

Needs [Node.js](https://nodejs.org) 22.18 or newer.

```bash
npm install
npm run dev
```

`npm test` runs the tests. `npm run build` makes the site in `web/dist`.

Built-in reading needs your own Claude API key. Copy `.env.example` to `.env.local` and put the key in
it. Without one, everything else still works.

| Folder | What is in it |
| --- | --- |
| `catalog/` | the parts and their datasheet sources |
| `core/` | reading, checking, placing and steps, with no dependencies |
| `web/` | the site: React and Three.js |
| `server/` | built-in reading: it has the key and the daily limits |
| `fixtures/` | example circuits for the app and the tests |

## License

[MIT](LICENSE)
