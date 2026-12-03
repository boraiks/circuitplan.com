# Parts catalog

One JSON file per part in `parts/`: chips, and parts with fixed feet (transistor, potentiometer,
push button, 7-segment display, buzzer), which have a `family`. Pin numbers and limits come only
from the manufacturer's datasheet, and each file says which page they were read on. Where the
feet of each package go on the board is in `core/src/packages.ts`.

A chip made for soldering (SOIC) goes on an adapter board: 8 pins, two rows 7.62 mm apart, with
pin 1 of the adapter joined to leg 1 of the chip, pin 2 to leg 2 and so on.

Not from the datasheet: `printedAs` (other names schematics use for the chip, always shown to
the student as a note), `unit` (which gate or op-amp a pin belongs to, read off its name), `gate`
(what each of those is, so schematics drawn gate by gate can be built with it), and shortened
names where a review says so.

A part can be used in the app after its datasheet has been read at least twice: by two people,
by a person and AI, or by AI twice without seeing this catalog. Each person counts once. The app
always says who checked a part. Where only AI has, it says so on the part's page, when you tap
the part and before you power on. To be the person who checks one, open the part in the app and
choose "Check it yourself".

## Which parts come first

Counted on 2026-12-03 in 26 lab manuals, parts lists and student kits from universities in
Turkey, North America and South Asia. The number is how many of the 26 mention the part.

| Part | Sources | In the catalog |
| --- | --- | --- |
| 7400 | 15 | SN74LS00N |
| Potentiometer | 15 | 3296W |
| 741 | 13 | LM741CN, UA741CP |
| 7404 | 13 | SN74LS04N |
| 7432 | 12 | SN74LS32N |
| 7402 | 11 | SN74LS02N |
| 7408 | 10 | SN74LS08N |
| 7486 | 10 | SN74LS86AN |
| 7447 | 9 | SN74LS47N |
| 7-segment display | 8 | SA56-11EWA, SC56-11EWA |
| 7476 | 8 | not yet: TI no longer publishes a datasheet |
| Zener diode | 8 | basic part, any maker |
| 555 | 7 | NE555P |
| 7474 | 6 | SN74LS74AN |
| 7490 | 5 | SN74LS90N |
| 74138 | 5 | SN74LS138N |
| 74153 | 5 | SN74LS153N |
| Push button | 5 | B3F-1000 |
| 2N3904 | 4 | 2N3904 |
| LM358 | 4 | LM358P |
