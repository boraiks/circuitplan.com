# Parts catalog

One JSON file per part in `parts/`: chips, and parts with fixed feet, which have a `family`
(transistor, MOSFET, JFET, SCR, triac, PUT, UJT, regulator, sensor, potentiometer, push button, slide
switch, DIP switch, relay, 7-segment display, buzzer, speaker). Pin numbers and limits come only from the manufacturer's datasheet, and each
file says which page they were read on. Where the feet of each package go on the board is in
`core/src/packages.ts`. `basics.json` lists what any maker makes the same way: resistors,
capacitors, diodes, LEDs, inductors, photoresistors, thermistors, diacs, photodiodes, phototransistors,
electret microphones, small bulbs.

A wide chip (`"wide": true`, most chips with 24 pins or more) has its two rows 15.24 mm apart. It
still sits across the middle of the board, with its legs in rows c and g and its body over rows
d, e and f.

A DIP switch sits across the middle like a chip, with the side marked ON away from you. Its
datasheet numbers only the switches, so its pins are numbered like a chip's: switch 1 joins pin 1
and the last pin, straight across the channel.

A chip made for soldering (SOIC) goes on an adapter board: 8 pins, two rows 7.62 mm apart, with
pin 1 of the adapter joined to leg 1 of the chip, pin 2 to leg 2 and so on.

Some fields are there for the app, and are not printed in a pin table:

| Field | What it says |
| --- | --- |
| `printedAs` | other names schematics use for the part. The student always gets a note about it |
| `unit` | which gate or op-amp a pin belongs to, read off its name |
| `also` | other names other makers print for a pin, such as I0 for D0 on a 74151, so a schematic drawn from their datasheet is read right. `source.alsoReference` names those datasheets and pages |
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
| MOSFET | 26 | 2N7000, BS170, BS250P, IRF510, IRF520, IRF530N, IRF540N, IRF630, IRF740, IRFZ34N, IRFZ44N, IRL540N, IRLZ44N, IRF3205, IRF9520, IRF9530N, IRF9540N, IRF4905, IRF840 |
| 7404 | 21 | SN74LS04N, SN74HC04N |
| Inductor | 21 | basic part |
| Zener diode | 20 | basic part |
| 7432 | 19 | SN74LS32N, SN74HC32N |
| Transformer | 19 | no: it doesn't go on a breadboard |
| 7486 | 18 | SN74LS86AN, SN74HC86N |
| 7402 | 17 | SN74LS02N, SN74HC02N |
| 7408 | 17 | SN74LS08N, SN74HC08N |
| JFET | 16 | 2N5457, 2N5459, 2N5485, MPF102, BF245A, J113, J201, 2N3819 |
| 7-segment display | 15 | SA56-11EWA, SC56-11EWA |
| 7476 | 13 | SN74LS76AN |
| Push button | 13 | B3F-1000 |
| 555 | 12 | NE555P, ICM7555IPAZ (CMOS) |
| 7447 | 12 | SN74LS47N |
| 2N3904 | 11 | 2N3904 |
| Bridge rectifier | 11 | no: four diodes do the same |
| Speaker | 11 | AST-01508MR-R |
| 1N4148 | 10 | basic part |
| 2N2222 | 10 | PN2222A, P2N2222A (their legs are in opposite order) |
| 7474 | 10 | SN74LS74AN, SN74HC74N |
| CD4007 | 10 | CD4007UBE |
| 1N4001 | 9 | basic part |
| 7410 | 8 | SN74LS10N, SN74HC10N |
| 74153 | 8 | SN74LS153N, SN74HC153N |
| Thermistor | 8 | basic part |
| 1N4007 | 7 | basic part |
| 7420 | 7 | SN74LS20N, SN74HC20N |
| 7483 | 7 | DM74LS83AN |
| 7490 | 7 | SN74LS90N |
| 74151 | 7 | SN74LS151N, SN74HC151N |
| 74193 | 7 | SN74LS193N, CD74HC193E |
| Photoresistor | 7 | basic part |
| 7485 | 6 | SN74LS85N, CD74HC85E |
| 7493 | 6 | SN74LS93N |
| Relay | 6 | G5V-2 |
| Microphone | 6 | basic part (electret) |
| SCR | 6 | 2N5060, TYN612, BT151-500R |
| 7411 | 5 | SN74LS11N, SN74HC11N |
| 7473 | 5 | SN74LS73AN |
| 74138 | 5 | SN74LS138N, SN74HC138N |
| 74283 | 5 | SN74LS283N, CD74HC283E |
| 7805 | 5 | LM7805CT, LM2940CT-5.0 and L4940V5 (low dropout) |
| Schottky diode | 5 | basic part |
| TL081 | 5 | TL081CP |

Asked for but missing:

- **74154:** wide chips fit now, but TI has no datasheet for the SN74154, and sells its CD74HC154
  only for soldering (SOIC).
- **74147:** the 74LS147 is no longer sold. The CD74HC147E stands in for it: the same pins, on a 2 to
  6 V supply.
- **74192:** the 74LS192 is no longer sold. The CD74HC192E stands in for it: the same pins, on a 2 to
  6 V supply.
- **7451:** the SN74LS51N is in the catalog, but the 7451 has its pins in other places, so a 7451 is
  not built with it.
- **74181:** TI's datasheet now lists it only in a ceramic package, with no SN74LS181N.
- **7495:** TI and onsemi no longer publish a datasheet for the 74LS95.
- **74150:** TI's datasheet still shows its pins, but lists no 74150 you can order.
- **LM565:** TI and NXP have taken down its datasheets. The CD4046BE in the catalog is also a
  PLL, with other pins.
- **LM13700 and LM3080:** TI sells the LM13700 only for soldering (SOIC), and has no datasheet for
  the LM3080 any more.
- **LM101A and LM108:** TI has no datasheet for them, nor for the LM301A and LM308 that were their
  versions for plastic DIPs. They are in older electronics books; the LM741CN or TL081CP does the job
  of most of their circuits, with other pins for compensation.
- **2N6306:** a power transistor in a TO-3 metal case, which doesn't go on a breadboard.
- **LF351:** TI has no datasheet for it any more. The TL081CP stands in for it: the same pins.
- **Others in one or two sheets:** not yet.
