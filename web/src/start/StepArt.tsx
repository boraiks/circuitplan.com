import type { ReactNode } from 'react';

// The steps as the app itself shows them, drawn small: the phone reading a sheet (or a
// file opening instead), the Check screen with one value put right, and the build guide's
// step card beside the board (shown only where there is no 3D for BuildDemo.tsx).
// For Connect, its picker and its wires. Theme colours throughout, so they follow the dark theme too.
// All motion is CSS and stops at the finished picture for viewers who prefer less motion.

// The schematic every step shows: a resistor, a capacitor to ground, a chip.
const SCH = 'M70 40H80l2-4 3 8 3-8 3 8 2-4H112V58M70 40V78M64 78H76M64 82H76M70 82V96M65 96H75M67 99h6M110 80V96M104 96H116';

function FileChip({ x, y, name, kind }: { x: number; y: number; name: string; kind: string }) {
  return (
    <g>
      <rect x={x} y={y} width={100} height={26} rx={7} className="ui-card" />
      <path d={`M${x + 9} ${y + 6}h6.5l3.5 3.5V${y + 20}H${x + 9}Z M${x + 15.5} ${y + 6}v3.5H${x + 19}`} className="ui-doc" />
      <text x={x + 26} y={y + 11.5} className="ui-m">
        {name}
      </text>
      <text x={x + 26} y={y + 20.5} className="ui-s">
        {kind}
      </text>
    </g>
  );
}

export function SnapUI() {
  return (
    <svg viewBox="0 0 280 140" className="art ui snap-ui" role="img" aria-label="A phone reads a schematic on paper and finds its parts; LTspice, KiCad and SPICE netlist files open too">
      <defs>
        <clipPath id="su-screen">
          <rect x={60} y={9} width={62} height={122} rx={9} />
        </clipPath>
      </defs>
      <rect x={56} y={4} width={70} height={132} rx={13} className="ui-device" />
      <g clipPath="url(#su-screen)">
        <rect x={60} y={9} width={62} height={122} className="ui-screen" />
        <g transform="rotate(-4 91 66)">
          <path d={SCH} className="ui-sch" />
          <rect x={102} y={58} width={16} height={22} rx={1.5} className="ui-sch" />
        </g>
        <rect className="su-box su-b1" x={76} y={31} width={31} height={15} rx={3} />
        <rect className="su-box su-b3" x={98} y={53} width={23} height={29} rx={3} />
        <rect className="su-box su-b2" x={60.5} y={72} width={18} height={13} rx={3} />
        <rect className="su-line" x={60} y={9} width={62} height={2} />
        <path className="su-corners" d="M67 22v-5h5M115 22v-5h-5M67 106v5h5M115 106v5h-5" />
        <g className="su-pill">
          <rect x={67} y={114} width={48} height={12} rx={6} />
          <text x={91} y={122.3} textAnchor="middle">
            3 parts found
          </text>
        </g>
      </g>
      <rect x={82} y={12} width={18} height={4} rx={2} className="ui-island" />
      <text x={150} y={41} className="ui-s">
        or open a file
      </text>
      <FileChip x={150} y={48} name="blinker.asc" kind="LTspice" />
      <FileChip x={150} y={80} name="amp.kicad_sch" kind="KiCad" />
    </svg>
  );
}

// The Check screen's own drawing: +9V through R2, a capacitor to ground.
const CHECK_SCH = 'M30 58V46M24 46H36M30 58H52l2.5-5 4 10 4-10 4 10 4-10 2.5 5H120V84M112 84H128M112 88H128M120 88V104M114 104H126M117 107.5h6';

// An arrow pointer, its tip at the origin.
const POINTER = 'M0 0V13.5L3.4 10.4L5.8 15.8L8.2 14.7L5.9 9.5H10.4Z';

export function CheckUI() {
  return (
    <svg viewBox="0 0 280 140" className="art ui check-ui" role="img" aria-label="On the Check screen a value read wrong is tapped and put right, then the reading is confirmed">
      <rect x={14} y={5} width={252} height={130} rx={10} className="ui-card" />
      <text x={27} y={21} className="ui-t ui-b">
        Check what we read
      </text>
      <path d="M14 29H266M150 29V135" className="ui-rule" />
      <path d={CHECK_SCH} className="ui-sch" />
      <text x={30} y={41} textAnchor="middle" className="ui-s">
        +9V
      </text>
      <text x={64} y={48} textAnchor="middle" className="ui-s">
        R2
      </text>
      <text x={134} y={88} className="ui-s">
        C1
      </text>
      {/* The value on the schematic: unsure, then typed over, then agreed. */}
      <g className="ck2-old">
        <rect x={47} y={66} width={34} height={15} rx={4} className="ui-unsure" />
        <text x={64} y={76.3} textAnchor="middle" className="ui-m ui-warn">
          47k
        </text>
      </g>
      <g className="ck2-edit">
        <rect x={47} y={66} width={34} height={15} rx={4} className="ui-input" />
        <text x={53} y={76.3} className="ui-m ck2-t1">
          6
        </text>
        <text x={53} y={76.3} className="ui-m ck2-t2">
          68
        </text>
        <text x={53} y={76.3} className="ui-m ck2-t3">
          68k
        </text>
        <rect x={67} y={70} width={1} height={8} className="ck2-caret" />
      </g>
      <g className="ck2-ok">
        <circle cx={81} cy={66} r={5} className="ui-tick-bg" />
        <path d="M78.6 66.2l1.6 1.6 3-3.2" className="ui-tick" />
      </g>
      {/* The parts list beside it. */}
      <g>
        {[
          ['R1', '1k', 50],
          ['R2', '', 68],
          ['C1', '10u', 86],
        ].map(([ref, value, y]) => (
          <g key={ref as string}>
            <text x={164} y={y as number} className="ui-t">
              {ref}
            </text>
            {value && (
              <>
                <text x={190} y={y as number} className="ui-m">
                  {value}
                </text>
                <circle cx={248} cy={(y as number) - 2.6} r={3.2} className="ui-dot-ok" />
              </>
            )}
          </g>
        ))}
        <g className="ck2-row-old">
          <text x={190} y={68} className="ui-m ui-warn">
            47k
          </text>
          <circle cx={248} cy={65.4} r={3.2} className="ui-dot-unsure" />
        </g>
        <g className="ck2-row-new">
          <text x={190} y={68} className="ui-m">
            68k
          </text>
          <circle cx={248} cy={65.4} r={3.2} className="ui-dot-ok" />
        </g>
        <path d="M158 56.5H258M158 74.5H258" className="ui-rule" />
      </g>
      <g className="ck2-btn">
        <rect x={164} y={106} width={88} height={18} rx={9} className="ui-primary" />
        <text x={208} y={117.8} textAnchor="middle" className="ui-on-primary">
          Same as mine
        </text>
      </g>
      <circle className="ck2-ripple ck2-r1" cx={64} cy={73.5} r={9} />
      <circle className="ck2-ripple ck2-r2" cx={208} cy={115} r={11} />
      <g className="ck2-pointer">
        <path d={POINTER} className="ui-pointer" />
      </g>
    </svg>
  );
}

// The Connect screen's picker: a board and a module picked, two more beside them.
const Tile = ({ x, name, on, children }: { x: number; name: string; on?: boolean; children: ReactNode }) => (
  <g transform={`translate(${x} 42)`}>
    <rect width={53} height={76} rx={7} className={on ? 'cu-tile cu-on' : 'cu-tile'} />
    {children}
    <text x={26.5} y={67} textAnchor="middle" className={on ? 'ui-s cu-name' : 'ui-s'}>
      {name}
    </text>
    {on && (
      <g>
        <circle cx={47} cy={6} r={6} className="ui-tick-bg" />
        <path d="M44.2 6.2l1.9 1.9 3.5-3.8" className="ui-tick" />
      </g>
    )}
  </g>
);

export function PickUI() {
  return (
    <svg viewBox="0 0 280 140" className="art ui pick-ui" role="img" aria-label="An Arduino Uno and an HC-SR04 distance sensor are picked from the boards and modules">
      <rect x={14} y={5} width={252} height={130} rx={10} className="ui-card" />
      <text x={27} y={21} className="ui-t ui-b">
        What do you have?
      </text>
      <path d="M14 29H266" className="ui-rule" />
      <Tile x={25} name="Arduino Uno" on>
        <rect x={9} y={19} width={36} height={27} rx={2} className="cu-uno" />
        <path d="M18 22H42M23 43H42" className="cu-header" />
        <rect x={6} y={24} width={9} height={7} rx={1} className="cu-metal" />
        <rect x={24} y={34} width={17} height={5} rx={1} className="cu-black" />
      </Tile>
      <Tile x={84} name="ESP32">
        <rect x={7} y={22} width={39} height={21} rx={2} className="cu-black" />
        <path d="M10 24.5H43M10 40.5H43" className="cu-pins" />
        <rect x={28} y={27} width={14} height={11} rx={1} className="cu-metal" />
      </Tile>
      <Tile x={143} name="HC-SR04" on>
        <Sensor x={8} y={23} />
      </Tile>
      <Tile x={202} name="Servo">
        <path d="M9 30H44V34H9Z" className="cu-servo" />
        <rect x={14} y={25} width={25} height={22} rx={2} className="cu-servo" />
        <path d="M21 21H42" className="cu-horn" />
        <circle cx={21} cy={21} r={1.2} className="cu-black" />
      </Tile>
    </svg>
  );
}

// The distance sensor: its blue board and two eyes.
const Sensor = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <rect width={37} height={19} rx={2} className="cu-module" />
    {[9.5, 27.5].map((cx) => (
      <g key={cx}>
        <circle cx={cx} cy={9.5} r={7} className="cu-metal" />
        <circle cx={cx} cy={9.5} r={4.4} className="cu-black" />
      </g>
    ))}
  </g>
);

// Its four wires, as Connect itself puts them: from the pin on the Uno to the label on the module.
const WIRES = [
  { label: 'Echo', y: 37, d: 'M97 28V16Q97 12 101 12H168Q172 12 172 16V33Q172 37 176 37H191', at: [97, 28], c: 'cu-purple' },
  { label: 'Trig', y: 57, d: 'M111 28V24Q111 20 115 20H158Q162 20 162 24V53Q162 57 166 57H191', at: [111, 28], c: 'cu-green' },
  { label: 'GND', y: 77, d: 'M99 112V116Q99 120 103 120H158Q162 120 162 116V81Q162 77 166 77H191', at: [99, 112], c: 'cu-dark' },
  { label: 'VCC', y: 97, d: 'M83 112V124Q83 128 87 128H168Q172 128 172 124V101Q172 97 176 97H191', at: [83, 112], c: 'cu-red' },
];

export function WiresUI() {
  return (
    <svg viewBox="-4 0 280 140" className="art ui wires-ui" role="img" aria-label="Four coloured wires from an Arduino Uno to an HC-SR04: 8 to Echo, 7 to Trig, GND to GND and 5V to VCC">
      <rect x={18} y={22} width={126} height={96} rx={5} className="cu-uno" />
      <rect x={8} y={36} width={28} height={21} rx={2} className="cu-metal" />
      <rect x={12} y={88} width={24} height={18} rx={2} className="cu-black" />
      <rect x={56} y={25} width={80} height={6} rx={1} className="cu-black" />
      <rect x={66} y={109} width={70} height={6} rx={1} className="cu-black" />
      <rect x={70} y={74} width={62} height={13} rx={1.5} className="cu-black" />
      <text x={94} y={64} className="cu-uno-name">
        UNO
      </text>
      {[
        ['8', 97, 40],
        ['7', 111, 40],
        ['5V', 82, 105],
        ['GND', 100, 105],
      ].map(([pin, x, y]) => (
        <text key={pin} x={x} y={y} textAnchor="middle" className="cu-pin">
          {pin}
        </text>
      ))}
      <rect x={200} y={22} width={72} height={90} rx={9} className="ui-card" />
      <Sensor x={227} y={49} />
      <text x={245.5} y={82} textAnchor="middle" className="ui-s ui-b">
        HC-SR04
      </text>
      {WIRES.map((w) => (
        <g key={w.label} className={w.c}>
          <path d={w.d} className="cu-rim" />
          <path d={w.d} className="cu-wire" />
          <circle cx={w.at[0]} cy={w.at[1]} r={2.2} className="cu-end" />
          <rect x={191} y={w.y - 7} width={29} height={14} rx={3.5} className="cu-label" />
          <rect x={191} y={w.y - 7} width={3} height={14} rx={1.5} className="cu-end" />
          <text x={207} y={w.y + 2.7} textAnchor="middle" className="ui-s cu-name">
            {w.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function BuildUI() {
  return (
    <svg viewBox="0 0 280 140" className="art ui build-ui" role="img" aria-label="The build guide names the next part and its holes; green rings show where it goes on the board">
      <defs>
        <pattern id="bu-holes" width={7} height={7} patternUnits="userSpaceOnUse">
          <rect x={2.2} y={2.2} width={2.6} height={2.6} rx={0.6} className="bu-hole" />
        </pattern>
      </defs>
      {/* The board seen from above: two rails, two halves, the channel between them. */}
      <rect x={12} y={4} width={166} height={132} rx={7} className="ui-board" />
      <path d="M21 10.5H169" className="bu-plus" />
      <path d="M21 31.5H169" className="bu-minus" />
      <rect x={21} y={14} width={147} height={14} fill="url(#bu-holes)" />
      <rect x={21} y={35} width={147} height={35} fill="url(#bu-holes)" />
      <rect x={14} y={71} width={162} height={5} className="bu-channel" />
      <rect x={21} y={77} width={147} height={35} fill="url(#bu-holes)" />
      <path d="M21 115.5H169" className="bu-minus" />
      <rect x={21} y={119} width={147} height={14} fill="url(#bu-holes)" />
      {/* What is already in, wired as on a real board: + to column 4, the LED from b8 to
          b10, b10 to -, and a chip across the channel with its own supply wires. */}
      <path d="M45.5 17.5V45.5M143.5 17.5V52.5" className="bu-wire bu-red" />
      <path d="M87.5 24.5V38.5M122.5 87.5V122.5" className="bu-wire bu-black" />
      <rect x={120} y={62} width={26} height={23} rx={2} className="bu-chip" />
      <circle cx={123.5} cy={66} r={1.4} className="bu-chip-dot" />
      <path d="M73.5 45.5H87.5" className="bu-legs" />
      <g className="bu-led">
        <circle cx={80.5} cy={45.5} r={10} className="bu-glow" />
        <circle cx={80.5} cy={45.5} r={4.6} className="bu-lens" />
      </g>
      {/* This step: the rings, then the resistor going in. */}
      <circle cx={45.5} cy={59.5} r={4.4} className="bu-ring" />
      <circle cx={73.5} cy={59.5} r={4.4} className="bu-ring" />
      <g className="bu-res">
        <path d="M45.5 59.5H73.5" className="bu-legs" />
        <rect x={51} y={56} width={17} height={7} rx={3.5} className="bu-body" />
        <rect x={54} y={56} width={1.8} height={7} fill="#7a4b2a" />
        <rect x={57.5} y={56} width={1.8} height={7} fill="#16191d" />
        <rect x={61} y={56} width={1.8} height={7} fill="#d93b3b" />
        <rect x={64.6} y={56} width={1.4} height={7} fill="#c9a43a" />
      </g>
      {/* The step card, as the guide shows it. */}
      <rect x={188} y={12} width={80} height={116} rx={10} className="ui-card" />
      <text x={198} y={41} className="bu-n">
        4
      </text>
      <text x={213} y={41} className="ui-s">
        / 20
      </text>
      <text x={198} y={58} className="ui-t ui-b">
        Place R1
      </text>
      <text x={198} y={69} className="ui-s">
        1 kΩ resistor
      </text>
      <rect x={198} y={76} width={52} height={14} rx={4} className="ui-chip" />
      <text x={203} y={85.6} className="ui-m">
        d4 → d8
      </text>
      <rect x={198} y={98} width={60} height={3} rx={1.5} className="ui-track" />
      <rect x={198} y={98} width={60} height={3} rx={1.5} className="bu-progress" />
      <g className="bu-next">
        <rect x={198} y={107} width={60} height={14} rx={7} className="ui-primary" />
        <text x={228} y={116.6} textAnchor="middle" className="ui-on-primary">
          Next
        </text>
      </g>
    </svg>
  );
}
