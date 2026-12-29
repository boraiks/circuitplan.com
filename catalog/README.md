# Parts catalog

One JSON file per part in `parts/`: chips, and parts with fixed feet, which have a `family`
(transistor, MOSFET, JFET, SCR, triac, PUT, UJT, regulator, sensor, potentiometer, push button, slide
switch, DIP switch, relay, 7-segment display, buzzer, speaker). Pin numbers and limits come only from the manufacturer's datasheet, and each
file says which page they were read on; a module, which has no such datasheet, is told below. Where the feet of each package go on the board is in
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

## Modules

A module (`"family": "module"`) is a little board from a starter kit, such as the HC-SR04. Boards sold
under one name can have their pins in different orders, and most have no maker's datasheet. So a
module is not plugged into the breadboard: it lies beside it, a female-to-male wire goes from each of
its pins, and the app only ever names what is printed at a pin, never where it is.

The rule for all of it: nothing is stated that its guides are not sure of, and where they are not, the app warns on
the safe side. So the loader refuses a supply pin without the most a guide allows, an output that does not say how
high it goes (or that no guide says), and an input without the most it takes. Its file says:

| Field | What it says |
| --- | --- |
| `pins` | the pins by what they do. No numbers and no order: `name` is the first of its `labels`, everything boards print at that pin. A label that could mean two pins is refused |
| `module.sets` | each set of labels seen on real boards, with who published the pictures (two publishers at least), where, and what they show. Its labels are listed as they are shown together, which says nothing of their order on a board |
| `id` in a set | where there are several, or `others` is set: what a circuit keeps of the student's answer. Links hold it, so it never changes |
| `labels` in a set | one for each pin. The first set has them all; a later one may leave pins out, where that kind of board has fewer |
| `board`, `limits`, `tell` in a set | what holds for that kind of board alone: its looks (needed where it has fewer pins), its supply, more lines for its step |
| `module.others` | `true` where a reading found a board of this kind with other labels than every set here, or with no label at a pin that is needed. The student is then asked which labels theirs has even if there is only one set. `source.pinoutReference` names those boards. Left out where none was found |
| `module.facts` | what its voltages were read in: `seller-guide`, `web-guide`, `board-maker` or `chip-datasheet`. The document is in `source`, without page numbers where it is a web page |
| `module.does` | what it does, in one short sentence |
| `module.words` | other words people look for it with |
| `module.tell` | more short lines for the step that lays it down, such as where to look for its labels |
| `package.board` | what it looks like, for the drawing: see below |
| `drive` | on an output pin, `"supply"`: its voltage goes by the module's own supply, as Echo's does, so on a 3.3 V board that supply matters. The same on a data or clock pin, which is held up to that supply |
| `i2c` | `data` or `clock`, on the two pins that go to one pin each of the microcontroller board (SDA and SCL). The app names those only where the board's own entry has pins with these names, as the Uno's does. DIO and CLK of a TM1637 are no such pins |
| `optional` | a pin that may stay open. `source.openPinsReference` says why, and the step that lays the module down says to leave it |
| `pullUp` | on an output pin that is only a switch to ground: the program turns on the pull-up of the board's pin |
| `drive`: `"unsaid"` | on an output pin of a module on 5 V: no guide says how high it goes, so on a 3.3 V board that is said |
| `gives` | on an output pin: how high it goes whatever the supply, where a reading says so, as at an HC-SR501's OUT |
| `maxVolts` | on an input pin: the most it takes. A 5 V board gives more than that at an HC-05's RXD, and a supply can anywhere |
| `disputed` | `true` beside `maxVolts`, where some guides allow more: it is then a warning, said once for the module |
| `wants` | on an input pin: the volts some guides want there for a high signal, or `"unsaid"` where none says that 3.3 V is enough. The student is told to test it first |
| `series` | on an input pin: the resistor its wire needs, as some boards of its name have none of their own (an RGB LED) |
| `shows` in a set | the labels on its button, where a board has too many for one: those that tell it apart |
| `module.blank` | `true` where one pin has nothing printed at it: see below |
| `module.fromSignal` | `true` for a sensor that a guide feeds from a signal pin while it is read. Any other module there is told to go to a supply pin |
| `module.look` | where to look for the labels, one short sentence said with the question |
| `end`, `slot`, `takes`, `leave`, `pair`, `holds` | on a pin that is no header pin, is one of several supply pins, or is never wired: see below |
| `module.wires`, `module.fits`, `module.jumpers`, `module.columns`, `module.fromBoard`, `module.drop` | for motors, servos and their drivers: see below |

### Motors, servos and motor drivers

A header pin takes the female end of a jumper wire. What takes a wire in another way says so with `end`:

| `end` | What it is | What goes there |
| --- | --- | --- |
| `screw` | a screw terminal on a board | the pin of a jumper wire, or a wire of another part, and it is tightened |
| `female` | a wire of the part's own with a contact at its end, as a servo has | the pin of a jumper wire |
| `bare` | a wire of the part's own with a bare end, as a motor has | it goes into a hole or a screw terminal itself |
| `socket`, `plug` | one contact of a socket, or of the plug on another part's wires | the plug goes into the socket as a whole |
| `column` | three upright pins in a row under one number, as on a servo driver: a signal, plus and ground | the plug of a servo, as a whole |

A bare wire goes straight into a screw terminal where the two are all there is on their net, and a plug into its
socket. Everything else goes by the breadboard (`core/src/direct.ts`). A battery whose plus goes straight to a
driver has its minus there too, where the driver's ground terminal `holds` two wires.

| Field | What it says |
| --- | --- |
| `module.wires` | the part has wires of its own instead of pins. `colours`: its labels are their colours, each a plain lower-case word (`brown`), and its pins are named by what they do (`GND`). The student is asked "Which colours are its wires?" where there are several sets. `alike`: two bare wires, either way round, with no labels. `labels`: they are told by what is printed where each comes out, as on a strip of LEDs |
| `module.fits` | on a socket and on the plug that goes into it: the same word. A contact has a `slot`, from 1, and contact 1 of the plug meets contact 1 of the socket. Neither has labels. A contact that the board joins to one of its pins says so with `joined` |
| `takes` | on a supply pin of a module with several: the voltage that one takes, from `min` to `max` |
| `volts` | on an output pin that gives a fixed voltage out |
| `leave` | a pin that is never wired: its `jumper` stays on it, or it stays `free`. It is an `optional` pin of the type `terminal`. The step says so, and a wire there stops the build |
| `pair` | `true` on both of two screw terminals with one label between them, either way round. Their names are the label and 1 or 2: `MOTOR A 1` |
| `holds` | `2` on a screw terminal with room for two thin wires |
| `module.columns` | which `supply` and which `ground` of the board the other two pins of each column are joined to, by the names of those pins |
| `module.fromBoard` | how many of it some guides let a microcontroller board's own 5 V pin feed, while others want a supply of its own: that is then said. `0`: every guide that speaks of it wants one. `"short"`: a short strip, and no guide says how short. Left out where guides say nothing of it. The 5 V a motor driver gives counts as such a pin too, and no guide speaks of a pin below 5 V |
| `module.drop` | about how many volts a driver's motors get less than it does |
| `limits.outputMilliamps`, `limits.stallMilliamps` | what one motor can draw from a driver all the time, the least any guide gives, and what a motor draws when it is held still |
| `limits.absoluteMaxSupplyVolts` | the most any guide allows: above it is wrong by every one of them. Needed where there is no `supplyVolts`. Beside it, what lies between the two is said to be more than some allow |
| `limits.mostGuides` | what most guides allow, where no range suits them all, as with a servo |
| `unit` | which motor a pin of a driver is for, counted from 1: the pins of a motor that is not there need no wire |
| `module.jumpers` | each jumper that changes what a pin is: an `id` that never changes, the `name` printed at it, or what it is for where nothing is printed there, and its `places`, each with an `id`, two words for its button (`says`) and what its `pins` are then. In place and off have the ids `on` and `off`. The student is asked where it is only when the wiring does not settle it |

`limits` holds only what every guide that was read allows. Where they disagree, the range all of them
allow is given, or `supplyVolts` with its `max` alone where they agree on that, and `source` says so. Where
no range suits them all, there is none.

### What a module needs of a board

For Connect (`core/src/connect.ts`), which works out the wires between a board and its modules. What a signal is
comes from the readings, never from its name: AO and DO are both of the type `output`. A signal without `needs` or
`i2c` is never wired by itself.

| Field | What it says |
| --- | --- |
| `needs` | on a signal pin, from the board's side: `digital-in` or `digital-out` (a pin that reads or sends), `digital` (both on one wire), `analog` (a changing voltage), `pwm`, `servo`, `rx` or `tx` (a pin that receives or sends serial data), `sck`, `mosi` or `miso` (the wires of SPI). SDA and SCL have `i2c` alone |
| `prefers` | `interrupt`: an interrupt pin is better, where a reading says so |
| `divider` | the two resistors that bring 5 V down for the other end, from the end that gives it and to ground, where a reading names a divider |
| `module.connect` | the sets of signals that make it useful, the fullest first. Each set is enough: a flame sensor's `DO` or `AO`. Left out where its signals need what no board's entry says yet: Connect says that it can't pick those pins. An input that takes less than the board sends, with no `divider`, is refused there: an RFID reader on a 5 V board. Nor does a 3.3 V board get an output that goes by a 5 V supply and has no `divider`: a set without it is taken where there is one, as with the `DO` of an MQ-2 |
| `module.milliamps` | the most it draws from a board's supply, where a guide gives more than 30 mA. A module without it counts as 30 mA, the most a guide gives for any of those. One servo runs from the board's 5 V pin only beside what draws less than 90 mA in all: 500 mA of USB, less 360 mA for the servo and 50 mA for the board. That holds for a servo that moves. A blocked one draws 360 mA at the least and 500 to 750 mA in most sources, which can reset the board |
| `module.feed` | the board supply it gets where it can. For modules on SDA and SCL, which others share: where `limits` has no range, or where a lower voltage suits all of them |
| `module.addresses` | every address its boards can have on SDA and SCL, only where two readings give the same |
| `source.needsReference` | where all this was read |

A module can be used once it was read twice, like any other part: here that is the photos of its boards and
its guides. `reviews` lists only readings that were really done. Until then the app, its pages and the MCP server
do not show it, and the circuits with it are in `fixtures/waiting`.

### A pin with no label, or with a symbol

A set can have `"no label"` at a pin with nothing printed at it, or `"ground symbol"` at one with the symbol for
ground. The pin is then named by what it does (`VCC`, `GND`), and the app says "the pin with no label" and "the pin
with the ground symbol". A pin with no label is entered only where all of this holds, and with `module.blank`:

- the board has exactly one such pin,
- both readings show that board on three independent publishers or more,
- every page that says what that pin is agrees.

`SHOW_BLANK_PINS` in `core/src/catalog.ts` hides all of these modules at once.

`package.board` is in millimetres, seen from above with its pins towards you, `x` from its left edge and `y`
from its far one, to the middle of a thing (`core/src/module-board.ts`):

| Field | What it says |
| --- | --- |
| `across`, `deep` | its size along its pins, and the other way |
| `colour` | `blue`, `green`, `red` or `black` |
| `outline` | its corners, where it is no plain rectangle |
| `header` | `upright` where it has a header, `none` where it has none. Its pins are always drawn standing up, near the edge, for all of them and their labels to be in sight; where a real board has them bent over or under it, `packageReference` says so |
| `row` | where the middle of its header is, if that is not the middle of its edge |
| `bare` | `true` for a motor or a servo, which is no board: only what it `holds` is drawn |
| `wires` | where wires of its own come out of it, if not at the middle of its near edge, and how `high` above the table |
| `hidden` | its labels can't be seen beside the pins, so none are drawn there |
| `holes` | each hole, with a `white` or `metal` `ring` or none |
| `print` | what is printed on it, each a `draw`: `text`, `frame`, `ring`, `strips` of bare metal, a row of solder `pads`, a `pad` to touch, the `coil` of an antenna, or the `waves` of a radio (`count` arcs to each side). Its labels at the pins are not listed: they are drawn from `module.sets` |
| `holds` | what stands on it, each a `shape`: `box`, `post`, `shaft`, `can`, `dome`, `lens` (a smooth low dome), `cap`, `mic`, `basket`, `crystal`, `capacitor`, `trimmer`, `transistor` (on three legs, flat towards the pins), `ldr` and `bead` (a photoresistor and a thermistor on two legs), `grille`, `fork` (a light sensor with a gap), `chip` (a square one has its `legs` on all four sides), `power` (a standing power chip), `smd` (a `dark` one is a resistor, a `tan` or `orange` one a capacitor, any other a lamp), `led` (lying down), `lamp` (an LED standing up), `radio` (a small radio board with its antenna), `lcd` (its `cells`: how many characters in a line, and lines), `glass` of a small display, `digits` (their `count`), `dots` (a block of round lamps, `count` in a row), `pixel` (a flat lamp of three colours), `buzzer`, `tube` (a round can lying down), `cell` (a coin cell in its holder), `terminals`, `socket` and `columns` (with the `pins` in it and the side it `faces`: `near`, `far`, `left` or `right`; terminals are `hidden` where their labels are on the underside alone), `heatsink`, `jumper` (a cap on two pins; with the id of a `jumper` of the module it is gone once that is off), `servo`, `gearmotor`, `stepper`, `holder` (for `count` batteries, or, with `block`, for one of 9 V) or a second `board`, with its `tone`, `from` how high it starts, `round` how round the edges of a box are, and `under` for one that hangs under the board |

Capitals make no other label: Vcc is VCC, and VRX is VRx. Nor do the letter O and the digit 0, or I and 1, which look
the same on a board: AO is A0, and 1N1 is IN1. The file lists one spelling, the one the app shows,
and `seen` says which boards print another.

With several sets, or one set and `others`, the student is asked which one is on their board ("Which labels
are on your board?", `core/src/ask-labels.ts`): a button for each set, and `Other`. Nothing is wired before
they have said so, and a board with other labels is not built. So `others` is also for a kind of board whose labels
are known but whose facts are not: an L298N board marked VCC, GND and 5V. The loader refuses `others` with any value but
`true`, and a set without an `id` where the student is asked. One label never means two pins, in one set or across them: such an entry is refused. Only a screw terminal can have
the label of a header pin, since a step says which of the two it means. The names tell them apart (`GND terminal`, `V+ pin`).

## What the pins of a microcontroller board can do

On the five boards, for Connect. Two readings of the makers' documents were made without each other, and a pin has
only what both give with a source.

| Field | What it says |
| --- | --- |
| `can` | `digital` (in and out, with a pull-up inside), `digital-in` (in alone, no pull-up), `analog`, `analog-no-wifi` (not while Wi-Fi is on), `pwm`, `interrupt`, `sda`, `scl`, `rx`, `tx`, `sck`, `mosi`, `miso` |
| `avoid` | why it is never handed out: `usb-serial` (the link that uploads the program), `boot` (it can keep the board from starting), `flash` (its own memory), `disputed` (its documents disagree) or `twin` (another pin again) |
| `canFrom` | where both were read: a key of `connect.documents` and the page or place there (`pinout 3`) |
| `bus`, `uart`, `pwmOut` | which I2C bus, serial link and PWM output a pin is, where the chip fixes that. Two pins with one `pwmOut` always carry the same signal |
| `maxMilliamps` | on a supply pin: the most it gives, where both readings say it |
| `connect.digital`, `connect.analog` | the pins in the order they are handed out, those that can do nothing scarcer first. The order is our choice, not a fact |
| `connect.i2c` | its `data` and `clock` pins: `fixed`, the only ones, or `usual`, what its software takes unless told otherwise |
| `connect.serial` | how serial links besides USB are made: by `software` on any digital pin, by the chip on `any` pin, or on the `pins` that say so. `most`: how many work at once |
| `connect.servo` | what a servo's signal needs, `digital` or `pwm`, and in `stopsPwm` the pins that lose their PWM once a program has a servo. `feedsOne`: the documents of two publishers or more, in both readings, that let one micro servo run from this board's 5 V pin, while it moves freely. The sources against it are in the board's reviews. Without it a servo gets a battery |
| `connect.spi` | its `sck`, `mosi` and `miso` pins: what its software takes unless told otherwise. Left out on the 5 V boards, where no module goes to them |

## Fields for the app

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
- **LF351:** TI has no datasheet for it any more. The TL081CP stands in for it: the same pins.
- **Others in one or two sheets:** not yet.
