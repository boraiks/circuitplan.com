<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" width="112" height="112" alt="">
</picture>

# CircuitPlan

Turns a schematic into a breadboard layout you can build one step at a time.

<a href="https://circuitplan.com"><img src="docs/hero.webp" width="960" alt="A schematic is read and its parts are placed on a 3D breadboard, one by one, with jumper wires or flat wires."></a>

**[circuitplan.com](https://circuitplan.com)** · free, no account

</div>

## What it does

Give it a schematic: an LTspice `.asc` or KiCad `.kicad_sch` file, a photo, or one you draw in the app.
It picks a hole for every leg, lays out the wires (jumper or flat) and shows the build part by part in 3D.

Files are read in your browser without AI. Photos are read with Claude, and you compare each part with
your photo before you build.

It knows 145 parts, from resistors and 555s to logic chips, plus the Arduino Uno and Nano, two ESP32
boards and the Raspberry Pi Pico. The list, with datasheets, is in [`catalog/`](catalog/).

## Limits

- Not a simulator. It makes the breadboard match the schematic; it doesn't check the schematic.
- Full-size (830-hole) breadboards only for now.
- Hand-drawn and printed schematics have had little testing. Check those carefully.
- Early version. Compare each step with your schematic before you power on.

## Privacy

No account and no tracking. LTspice and KiCad files never leave your browser. A photo is sent to Claude
(Anthropic) only when you press Read; our server keeps nothing, and Anthropic normally deletes it within
30 days without training on it. A share link holds the circuit, not the photo. If you tick "Keep my photo
to improve CircuitPlan", we keep that photo and its circuit for a year, with nothing that says whose it is.

## Development

Needs Node.js 22.18 or newer.

```bash
npm install
npm run dev    # http://localhost:5173
npm test
```

Reading photos needs a Claude API key in `.env.local` (copy `.env.example`). Everything else works without one.

Got a wrong build? [Open an issue](https://github.com/boraiks/circuitplan.com/issues) with the schematic.
To add a part, see [`catalog/README.md`](catalog/README.md).

## License

[MIT](LICENSE)
