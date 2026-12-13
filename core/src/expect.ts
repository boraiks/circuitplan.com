// What a finished circuit should do, for the few cases that can be said for sure: an LED
// with its resistor between two supplies, or on the output of a 555 timer that runs by
// itself. Anything else is left to the student's lab sheet, never guessed.

import type { Circuit } from './circuit.ts';
import { compareRefs } from './mounting.ts';
import { listed } from './naming.ts';
import { capacitance, parseValue } from './values.ts';

export type LedBehaviour =
  | { kind: 'on' }
  // Seconds lit and dark, and whether it starts lit: two LEDs on one output can take turns.
  | { kind: 'blink'; lit: number; dark: number; first: boolean };

export interface Expected {
  leds: Record<string, LedBehaviour>;
  sentences: string[];
}

// Faster than this an eye sees a steady light.
const TOO_FAST = 25;
// Enough voltage to light an LED of any colour, and a current that shows without burning it.
const ENOUGH_VOLTS = 4.5;
const LED_VOLTS = 2;
const MILLIAMPS = { min: 0.5, max: 30 };

type Source = { volts: number } | { timer: string };
interface Timer {
  high: number;
  low: number;
  volts: number;
}

export function expected(c: Circuit): Expected {
  const netOf = (pin: string) => c.nets.find((n) => n.pins.includes(pin));
  const voltsOf = (net: { name: string } | undefined) => (net ? c.supplies.find((s) => s.net === net.name)?.volts : undefined);
  const partOf = (pin: string) => c.parts.find((p) => p.ref === pin.slice(0, pin.indexOf('.')));
  const other = (pin: string) => (pin.endsWith('.1') ? pin.replace(/1$/, '2') : pin.replace(/2$/, '1'));

  const timers = new Map(c.parts.flatMap((p) => (p.part === 'NE555P' ? [[p.ref, timing(p.ref)] as const] : [])));

  // A timer wired to run by itself, exactly as in the datasheet (TI SLFS022K, figure 6-5 on
  // page 12); the two times are equations 1 and 2 there. Undefined for any other wiring.
  function timing(ref: string): Timer | undefined {
    const at = (pin: string) => netOf(`${ref}.${pin}`);
    const volts = voltsOf(at('VCC'));
    if (volts === undefined || volts < 5 || volts > 15 || voltsOf(at('GND')) !== 0 || voltsOf(at('RESET')) !== volts) return undefined;
    const [cap, dis, cont] = [at('THRES'), at('DISCH'), at('CONT')];
    if (!cap || !dis || cap === dis || voltsOf(cap) !== undefined || voltsOf(dis) !== undefined) return undefined;
    const rest = (net: { pins: string[] }, own: string[]) => net.pins.filter((p) => !own.includes(p));
    const onCap = rest(cap, [`${ref}.THRES`, `${ref}.TRIG`]);
    const onDis = rest(dis, [`${ref}.DISCH`]);
    if (!cap.pins.includes(`${ref}.TRIG`) || onCap.length !== 2 || onDis.length !== 2) return undefined;

    const isR = (pin: string) => partOf(pin)?.kind === 'resistor';
    const rbEnd = onCap.find(isR);
    const cEnd = onCap.find((p) => p !== rbEnd);
    if (!rbEnd || !cEnd || !onDis.includes(other(rbEnd))) return undefined;
    const raEnd = onDis.find((p) => p !== other(rbEnd))!;
    if (!isR(raEnd) || voltsOf(netOf(other(raEnd))) !== volts) return undefined;
    const c1 = partOf(cEnd)!;
    if (c1.kind !== 'capacitor' && c1.kind !== 'capacitor-polarized') return undefined;
    const far = cEnd.endsWith('.+') ? cEnd.replace(/\+$/, '-') : cEnd.endsWith('.-') ? undefined : other(cEnd);
    if (!far || voltsOf(netOf(far)) !== 0) return undefined;
    // The control pin may only have its small capacitor to ground.
    if (cont && rest(cont, [`${ref}.CONT`]).some((p) => partOf(p)?.kind !== 'capacitor' || voltsOf(netOf(other(p))) !== 0)) return undefined;

    const [ra, rb] = [partOf(raEnd)!, partOf(rbEnd)!].map((p) => parseValue(p.value ?? ''));
    const farads = capacitance(c1.value);
    if (!ra || !rb || !farads) return undefined;
    return { high: 0.693 * (ra + rb) * farads, low: 0.693 * rb * farads, volts };
  }

  // Where a leg of an LED ends up, through any resistors in a row.
  function follow(pin: string, ohms = 0, depth = 0): { source: Source; ohms: number } | undefined {
    const net = netOf(pin);
    if (!net || depth > 4) return undefined;
    const volts = voltsOf(net);
    if (volts !== undefined) return { source: { volts }, ohms };
    const out = [...timers].find(([ref, t]) => t && net.pins.includes(`${ref}.OUT`));
    if (out) return { source: { timer: out[0] }, ohms };
    const next = net.pins.filter((p) => p !== pin);
    const r = next.length === 1 ? partOf(next[0]) : undefined;
    const value = r?.kind === 'resistor' ? parseValue(r.value ?? '') : undefined;
    return value ? follow(other(next[0]), ohms + value, depth + 1) : undefined;
  }

  const leds: Record<string, LedBehaviour> = {};
  const rate = new Map<string, number>(); // blinks per second
  for (const led of c.parts.filter((p) => p.kind === 'led').sort((a, b) => compareRefs(a.ref, b.ref))) {
    const a = follow(`${led.ref}.A`);
    const k = follow(`${led.ref}.K`);
    if (!a || !k) continue;
    const shines = (drop: number) => {
      const milliamps = ((drop - LED_VOLTS) / (a.ohms + k.ohms)) * 1000;
      return drop >= ENOUGH_VOLTS && milliamps >= MILLIAMPS.min && milliamps <= MILLIAMPS.max;
    };
    const [from, to] = [a.source, k.source];
    if ('volts' in from && 'volts' in to) {
      if (shines(from.volts - to.volts)) leds[led.ref] = { kind: 'on' };
    } else if ('timer' in from && 'volts' in to && to.volts === 0) {
      blink(led.ref, timers.get(from.timer)!, true);
    } else if ('volts' in from && 'timer' in to && from.volts === timers.get(to.timer)!.volts) {
      blink(led.ref, timers.get(to.timer)!, false);
    }

    // Lit while the output is high, or while it is low.
    function blink(ref: string, t: Timer, whenHigh: boolean) {
      if (!shines(t.volts)) return;
      const perSecond = 1 / (t.high + t.low);
      rate.set(ref, perSecond);
      leds[ref] = perSecond > TOO_FAST ? { kind: 'on' } : { kind: 'blink', lit: whenHigh ? t.high : t.low, dark: whenHigh ? t.low : t.high, first: whenHigh };
    }
  }

  return { leds, sentences: describe(leds, rate) };
}

function describe(leds: Record<string, LedBehaviour>, rate: Map<string, number>): string[] {
  const out: string[] = [];
  const refs = Object.keys(leds);
  const steady = refs.filter((r) => leds[r].kind === 'on' && !rate.has(r));
  if (steady.length) out.push(`${listed(steady)} ${steady.length === 1 ? 'lights' : 'light'} up and ${steady.length === 1 ? 'stays' : 'stay'} on.`);
  const fast = refs.filter((r) => leds[r].kind === 'on' && rate.has(r));
  if (fast.length) out.push(`${listed(fast)} ${fast.length === 1 ? 'blinks' : 'blink'} too fast to see, so ${fast.length === 1 ? 'it looks' : 'they look'} dim and steady.`);
  const blinking = refs.filter((r) => leds[r].kind === 'blink');
  for (const often of new Set(blinking.map((r) => howOften(rate.get(r)!)))) {
    const same = blinking.filter((r) => howOften(rate.get(r)!) === often);
    const turns = new Set(same.map((r) => (leds[r] as { first: boolean }).first)).size > 1;
    if (turns) out.push(`${listed(same)} take turns, ${often}.`);
    else out.push(`${listed(same)} ${same.length === 1 ? 'blinks' : 'blink'} ${often}.`);
  }
  return out;
}

const short = (n: number) => String(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);
const howOften = (perSecond: number) => (perSecond >= 0.95 ? `about ${short(perSecond)} times a second`.replace('about 1 times', 'about once') : `about once every ${short(1 / perSecond)} seconds`);
