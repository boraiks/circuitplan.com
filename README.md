# CircuitPlan

**Snap your schematic. Build it on a breadboard, step by step.**

*The breadboard guide that never guesses a pin.*

CircuitPlan reads a photo or screenshot of a circuit schematic and turns it into a
step-by-step breadboard build guide, like flat-pack furniture instructions for electronics.
Made for students who finished the pre-lab on paper and now have to wire it for real.

[Try it at circuitplan.com](https://circuitplan.com)

![A 555 timer schematic on paper next to the same circuit built on a breadboard](web/public/og.png)

> **Status:** early version. It works, but it has been tried on few real lab sheets so far.

---

## How it works

1. **Snap** - upload a photo or a screenshot of your schematic (lab sheet, textbook, LTspice, Proteus, Multisim...).
   Copy the ready-made prompt and your photo into the AI chat you already use, then paste its answer back.
2. **Check** - CircuitPlan draws what was read: every part and every connection, with your photo one tap away.
   Anything unsure is highlighted. Fix mistakes with a tap before going on.
3. **Place** - a layout engine puts every part on a real breadboard. No AI is involved in this step.
4. **Build** - follow the guide one step at a time: power rails, chips, passives, wires.
   Before you power it on there is a checklist.

Works in the browser of a phone or a computer, with nothing to install and no account.

## Why you can trust the wiring

A wrong pin can burn a chip. CircuitPlan is built around that:

- **AI reads, it never wires.** AI reads your image: which parts are there (`LM741`, `1k`, `100n`)
  and what connects to what. Pins come from the parts catalog and holes from the layout engine.
- **Parts from datasheets only.** Every chip in the catalog links to the manufacturer's datasheet
  and the exact page its pins were read on, and says whether a person has checked it or only AI.
  A chip that is not in the catalog can't be built. Its pins are never guessed.
- **No mirrored pinouts.** Every package is stored in one fixed orientation, and pin positions come
  from one tested place. Mixing up the top and bottom view is an easy way to wire a chip wrong;
  the tests watch for it.
- **Physically buildable.** Leg spans stay within what a real part can reach, chips straddle the
  center channel, and no strip gets more than its five holes.
- **Hidden connections shown.** Schematics often leave out a chip's power pins. CircuitPlan adds
  them where there is only one thing they can mean, and tells you.
- **Checked twice.** A separate check compares every finished board with your schematic. A board
  with a mistake is never shown.

## What it supports

| Input | How well |
| --- | --- |
| Screenshot from a simulator (LTspice, Proteus, Multisim, Falstad) | Works best |
| Clean photo or scan of a printed schematic | Tried little so far |
| Hand-drawn schematic | Tried little so far, check carefully |

It also depends on the AI chat you use.

**Parts:** resistors, ceramic and electrolytic capacitors, diodes, zener diodes, LEDs,
a potentiometer, a push button, a buzzer, 7-segment displays, NPN transistors (2N3904, BC547),
the 555 timer, op-amps (741, LM358) and 74LS logic chips. The exact list is in
[`catalog/`](catalog/), each part with its datasheet. If your chip is missing, CircuitPlan offers
one from the list that does the same job.

**Board and supply:** a full size breadboard (830 holes), with one supply (`+V`, `GND`) or two
(`+V`, `GND`, `-V`).

## What it is not

CircuitPlan does one job: getting a schematic onto a breadboard without mistakes.

- **Not a simulator.** It does not tell you if your design is right.
  It makes sure your breadboard matches your schematic.
- **Not a schematic editor or a PCB tool.** Use LTspice, KiCad or Falstad for that, then bring the result here.
- **Not a course.** It explains each step, but it is a lab companion, not a tutor.

## Limits

- It cannot read every image. Blurry photos and messy drawings will need fixing on the check screen.
- It does not replace your own eyes. Compare the build with the schematic before you power it on.

## Privacy

No account and no tracking. Your photo and your circuit stay in your browser and are gone when you
close the tab. The photo only goes to the AI chat you paste it into.

## Roadmap

- **Reading built in** - no more copying to an AI chat and back.
- **Share link** - send a circuit to your lab partner or your whole class.
- **Half size breadboard** - and boards with their power rails split in the middle.
- **File imports** - LTspice `.asc`, Falstad, KiCad schematics: read directly, no AI needed.
- **"I have these parts"** - pick a board and sensors (STM32, ESP32, Arduino, Raspberry Pi Pico,
  BMP280, MPU6050...) and get the wiring: I2C/SPI/UART pin assignment, voltage level checks,
  and module variants (the same sensor module ships with different pin orders from different makers).
- **MCP server** - let AI assistants place and check circuits through the same parts catalog.

## Contributing

The most useful contributions:

- **Add a part.** One JSON file in `catalog/` with the manufacturer, part number, package,
  datasheet link and pinout page. Its datasheet has to be read twice before the part is used.
- **Be the person who checks a part.** Many parts have only been compared with their datasheet by
  AI so far, and the app says so. Open a part and choose "Check it yourself".
- **Share a real pre-lab.** Schematic images (with names and student numbers removed) become
  test cases, so the reader gets better on the circuits students actually build.
- **Report a wrong build.** If CircuitPlan ever placed something wrong, open an issue with the
  image. These are treated as the most serious bugs.

## Run it yourself

Needs [Node.js](https://nodejs.org) 22.18 or newer.

```bash
npm install
npm run dev
```

`npm test` runs the tests, `npm run build` makes the site in `web/dist`.

## License

[MIT](LICENSE)
