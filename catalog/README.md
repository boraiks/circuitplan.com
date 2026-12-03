# Parts catalog

One JSON file per part in `parts/`: chips, and parts with fixed feet, which have a `family`
(transistor, MOSFET, JFET, regulator, sensor, potentiometer, push button, slide switch, 7-segment
display, buzzer). Pin numbers and limits come only from the manufacturer's datasheet, and each
file says which page they were read on. Where the feet of each package go on the board is in
`core/src/packages.ts`. `basics.json` lists what any maker makes the same way: resistors,
capacitors, diodes, LEDs, inductors, photoresistors, thermistors.

A chip made for soldering (SOIC) goes on an adapter board: 8 pins, two rows 7.62 mm apart, with
pin 1 of the adapter joined to leg 1 of the chip, pin 2 to leg 2 and so on.

Some fields are there for the app, and are not printed in a pin table:

| Field | What it says |
| --- | --- |
| `printedAs` | other names schematics use for the part. The student always gets a note about it |
| `unit` | which gate or op-amp a pin belongs to, read off its name |
| `gate` | what each of those is (NAND, op-amp, comparator, amplifier...), so schematics drawn gate by gate can be built with it |
| `usual` | this part comes first when there is a choice, because labs use it most |
| `openOutput` | the output only pulls down, so it needs a resistor up to the supply |
| `outputVolts` | the voltage a fixed regulator makes, from its part number |
| `note` | one sentence the student should see, such as that another maker's 2N2222 can have its legs the other way round |

A pin name is shortened only where a review says so.

A part can be used in the app after its datasheet has been read at least twice: by two people,
by a person and AI, or by AI twice without seeing this catalog. Each person counts once. The app
always says who checked a part. Where only AI has, it says so on the part's page, when you tap
the part and before you power on. To be the person who checks one, open the part in the app and
choose "Check it yourself".

## Which parts come first

Counted on 2026-12-04 in 75 lab sheets, lab manuals and parts lists from universities, mostly in
Turkey, North America and South Asia. The number is how many of the 75 mention the part.

| Part | Sheets | In the catalog |
| --- | --- | --- |
| Potentiometer | 40 | 3296W |
| LED | 39 | basic part |
| 741 | 30 | LM741CN, UA741CP |
| 7400 | 26 | SN74LS00N, SN74HC00N |
| MOSFET | 26 | 2N7000, BS170, IRF520 |
| 7404 | 21 | SN74LS04N, SN74HC04N |
| Inductor | 21 | basic part |
| Zener diode | 20 | basic part |
| 7432 | 19 | SN74LS32N, SN74HC32N |
| Transformer | 19 | no: it doesn't go on a breadboard |
| 7486 | 18 | SN74LS86AN, SN74HC86N |
| 7402 | 17 | SN74LS02N, SN74HC02N |
| 7408 | 17 | SN74LS08N, SN74HC08N |
| JFET | 16 | 2N5457, MPF102, BF245A, J113 |
| 7-segment display | 15 | SA56-11EWA, SC56-11EWA |
| 7476 | 13 | SN74LS76AN |
| Push button | 13 | B3F-1000 |
| 555 | 12 | NE555P |
| 7447 | 12 | SN74LS47N |
| 2N3904 | 11 | 2N3904 |
| Bridge rectifier | 11 | no: four diodes do the same |
| Speaker | 11 | not yet |
| 1N4148 | 10 | basic part |
| 2N2222 | 10 | PN2222A, P2N2222A (their legs are in opposite order) |
| 7474 | 10 | SN74LS74AN, SN74HC74N |
| CD4007 | 10 | CD4007UBE |
| 1N4001 | 9 | basic part |
| 7410 | 8 | SN74LS10N |
| 74153 | 8 | SN74LS153N |
| Thermistor | 8 | basic part |
| 1N4007 | 7 | basic part |
| 7420 | 7 | SN74LS20N |
| 7483 | 7 | DM74LS83AN |
| 7490 | 7 | SN74LS90N |
| 74151 | 7 | SN74LS151N |
| 74193 | 7 | SN74LS193N |
| Photoresistor | 7 | basic part |
| 7485 | 6 | SN74LS85N |
| 7493 | 6 | SN74LS93N |
| Relay | 6 | not yet |
| SCR | 6 | not yet |
| 7411 | 5 | SN74LS11N |
| 7473 | 5 | SN74LS73AN |
| 74138 | 5 | SN74LS138N |
| 74283 | 5 | SN74LS283N |
| 7805 | 5 | LM7805CT |
| Schottky diode | 5 | basic part |
| TL081 | 5 | TL081CP |

Asked for but missing:

- **74154:** we found no proof of a 24-pin one narrow enough to sit across the middle of a board.
- **74147, 74192:** no longer sold, so no datasheet says which package they come in.
- **7451, 7495, 74181, and others in one or two sheets:** not yet. [Adding one](#parts-catalog) takes
  one file and its datasheet.
