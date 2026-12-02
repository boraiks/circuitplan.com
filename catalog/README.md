# Parts catalog

One JSON file per chip in `parts/`. Pin numbers and limits come only from the
manufacturer's datasheet, and each file says which page they were read on.

Not from the datasheet: `printedAs` (other names schematics use for the chip, always shown to
the student as a note), `unit` (which gate or op-amp a pin belongs to, read off its name), and
shortened names where a review says so.

A chip can be used in the app only after two different people have compared it with its
datasheet. Open the app with `?review` to see the chips that wait for a second person.

## Which parts come first

Counted on 2026-12-03 in 26 lab manuals, parts lists and student kits from universities in
Turkey, North America and South Asia. The number is how many of the 26 mention the part.

| Part | Sources | In the catalog |
| --- | --- | --- |
| 7400 | 15 | SN74LS00N |
| Potentiometer | 15 | not yet |
| 741 | 13 | LM741CN, UA741CP |
| 7404 | 13 | SN74LS04N |
| 7432 | 12 | SN74LS32N |
| 7402 | 11 | SN74LS02N |
| 7408 | 10 | SN74LS08N |
| 7486 | 10 | SN74LS86AN |
| 7447 | 9 | SN74LS47N |
| 7-segment display | 8 | not yet |
| 7476 | 8 | not yet: TI no longer publishes a datasheet |
| Zener diode | 8 | not yet |
| 555 | 7 | NE555P |
| 7474 | 6 | SN74LS74AN |
| 7490 | 5 | SN74LS90N |
| 74138 | 5 | SN74LS138N |
| 74153 | 5 | SN74LS153N |
| Push button | 5 | not yet |
| 2N3904 | 4 | not yet: three-legged parts are not supported |
| LM358 | 4 | LM358P |
