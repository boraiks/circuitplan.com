# How CircuitPlan draws schematics

CircuitPlan reads schematics in any style: a zigzag resistor from an American lab sheet, a box from a
European one, a hand drawing. It draws them in one style: the symbols of KiCad's standard library, the
free schematic program most students and makers know. Every symbol, wire and label the app draws
follows the rules below.

## Symbols

Parts follow IEC 60617, the standard in most of the world:

- **Resistor:** a box. A potentiometer adds an arrow for the wiper; a photoresistor adds two arrows of
  light coming in; a thermistor adds a slanted line with a foot.
- **Capacitor:** two straight plates. An electrolytic capacitor has a + by its positive plate; both
  plates stay straight.
- **Inductor:** a row of loops.
- **Diode:** a triangle against a bar, pointing from anode to cathode. An LED adds two arrows of light
  going out, a photodiode two coming in, a Zener diode bends the ends of the bar.
- **Transistors and FETs:** inside a circle. The arrow of a BJT is on the emitter: out for NPN, in for
  PNP.
- **Battery:** a long plate and a short plate. The long one is plus.
- **Lamp:** a circle with an X in it.
- **Switch and push button:** a contact that swings open, or a bar that presses down.
- **Chip:** a box with its pins around it, each with its number outside and its name inside.

Logic gates and op-amps are the exception: they use the shaped symbols (an AND gate's half round, an OR
gate's crescent, a triangle for an op-amp), as KiCad and almost every schematic program do. A chip with
several flip-flops, such as the 74LS76, is drawn one flip-flop at a time, as logic diagrams do: a box with
set on top, reset below, the inputs and clock on the left and Q and Q' on the right.

## Names

Each part has a letter and a number: R resistor, C capacitor, L inductor, D diode or LED, Q transistor or
FET, U chip, SW switch or button, BT battery, LA lamp, K relay, J connector, LS speaker, BZ buzzer. A
name printed on the schematic is kept as it is. A part's value is written next to it.

## Power

- **Ground:** three bars, each shorter than the one above.
- **A supply:** a bar with its voltage beside it (+9V, -12V).
- Supplies with the same voltage are one supply, wherever they are drawn.
- A chip's power pins may be left out, as logic diagrams do and as KiCad's 74xx symbols hide them. They go
  to the supply the chip runs on and to ground.
- A battery may power a circuit instead, drawn as a part (BT1) with its voltage beside it. When no ground is
  drawn, its minus is ground; for cells in a row, the minus of the last one.

## Wires

- Wires run straight, across and up and down.
- A dot joins wires where three of them meet. Wires that cross without a dot are not joined.
- No four wires meet at one dot: one of them moves along a little, making two dots of three.
- A wire may end on another wire, which makes a dot there.
- Wires with the same label are joined, as if a wire ran between them.
