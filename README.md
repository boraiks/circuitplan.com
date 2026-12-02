# CircuitPlan

**Snap your schematic. Build it on a breadboard, step by step.**

*The breadboard guide that never guesses a pin.*

CircuitPlan reads a photo or screenshot of a circuit schematic and turns it into a
step-by-step breadboard build guide, like flat-pack furniture instructions for electronics.
Made for students who finished the pre-lab on paper and now have to wire it for real.

[Try it at circuitplan.com](https://circuitplan.com)

<!-- TODO: 10-second demo GIF: schematic photo -> check screen -> 3D breadboard steps -->

> **Status:** early development. Nothing here is released yet; this README describes v0.1.

---

## How it works

1. **Snap** - upload a photo or a screenshot of your schematic (lab sheet, textbook, LTspice, Proteus, Multisim...).
2. **Check** - CircuitPlan shows what it read next to your image: every part and every connection.
   Anything it is unsure about is highlighted. Fix mistakes with a click before going on.
3. **Place** - a deterministic engine puts every part on a real breadboard. No AI is involved in this step.
4. **Build** - follow the guide one step at a time: power rails, chips, passives, wires.
   The last step is a checklist to run *before* you power it on.

Works on your phone, so you can keep it next to the breadboard in the lab.
Every circuit gets a link you can share with your lab partner or your whole class.

## Why you can trust the wiring

A wrong pin can burn a chip. CircuitPlan is built around that:

- **AI reads, it never wires.** AI is only used to read your image: which parts are there
  (`LM741`, `1k`, `100n`) and what connects to what. It never decides a pinout or a hole.
- **Verified parts only.** Pin order and package shape come from a closed parts catalog.
  Every entry links to the manufacturer's datasheet and the exact page it was checked against.
  A part that is not in the catalog is rejected with "not supported yet". It is never guessed.
- **No mirrored pinouts.** All parts are stored in one orientation (top view, notch to the left),
  and chip pin positions come from a single tested function. Top/bottom view mix-ups are the
  most common way generated wiring goes wrong; they are tested against here.
- **Physically buildable.** Leg spans stay within what a real part can reach, chips straddle the
  center channel, and no strip gets more than its five holes.
- **Hidden connections shown.** Schematics often leave out chip power pins (an op-amp's V+ and V-,
  a 555's reset pin). CircuitPlan adds them and tells you why.

## What v0.1 supports

| Input | Status |
| --- | --- |
| Screenshot from a simulator (LTspice, Proteus, Multisim, Falstad) | Main target |
| Clean photo or scan of a printed schematic | Supported |
| Hand-drawn schematic | Best effort, check carefully |
| Typing the circuit in by hand | Supported (same check screen) |

**Parts:** resistors, ceramic and electrolytic capacitors, potentiometers, diodes, LEDs,
push buttons, common NPN/PNP transistors, DIP-8 op-amps and timers, DIP-14 logic chips,
a dual power supply (`+V`, `GND`, `-V`) and oscilloscope/multimeter probe points.
The exact list lives in [`catalog/`](catalog/), each part with its datasheet source.

**Breadboards:** full size (830 holes) and half size (400 holes), with or without power rails
split in the middle.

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

Your image is sent to a vision model only to read the schematic, and it is not stored.
If you prefer, use **Copy prompt** mode: you paste the prompt into your own AI chat and paste
the answer back, so nothing leaves your browser through CircuitPlan.

## Roadmap

- **File imports** - LTspice `.asc`, Falstad, KiCad schematics: read directly, no AI needed.
- **"I have these parts"** - pick a board and sensors (STM32, ESP32, Arduino, Raspberry Pi Pico,
  BMP280, MPU6050...) and get the wiring: I2C/SPI/UART pin assignment, voltage level checks,
  and module variants (the same sensor module ships with different pin orders from different makers).
- **MCP server** - let AI assistants place and check circuits through the same verified catalog.

## Contributing

The most useful contributions:

- **Add a part.** One JSON file in `catalog/` with the manufacturer, part number, package,
  datasheet link and pinout page. Every new part needs a second person to check it against
  the datasheet before it is merged.
- **Share a real pre-lab.** Schematic images (with names and student numbers removed) become
  test cases, so the reader gets better on the circuits students actually build.
- **Report a wrong build.** If CircuitPlan ever placed something wrong, open an issue with the
  image. These are treated as the most serious bugs.

## License

MIT
