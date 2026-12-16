// Wave Bench core: JDS6600 protocol encoding, waveform math, sweep math, CSV import. No DOM.
const Core = (() => {
  'use strict';
  const N = 2048, FULL = 4095;
  const WAVES = ['Sine', 'Square', 'Pulse', 'Triangle', 'Partial sine', 'CMOS', 'DC', 'Half wave', 'Full wave', 'Positive ladder', 'Negative ladder', 'Noise', 'Exponential rise', 'Exponential decay', 'Multi-tone', 'Sinc', 'Lorentz'];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pad = n => String(n).padStart(2, '0');
  const readCmd = (reg, count = 1) => `:r${pad(reg)}=${count - 1}.\n`;
  const writeCmd = (reg, val) => `:w${pad(reg)}=${val}.\n`;
  const arbReadCmd = slot => `:b${pad(slot)}=0.\n`;
  const arbWriteCmd = (slot, codes) => {
    if (!(slot >= 1 && slot <= 60)) throw new Error('Slot must be 1 to 60');
    if (codes.length !== N || codes.some(c => !Number.isInteger(c) || c < 0 || c > FULL)) throw new Error('A waveform needs 2048 whole numbers from 0 to 4095');
    return `:a${pad(slot)}=${codes.join(',')}.\n`;
  };
  function parseLine(line) {
    const s = line.trim();
    if (s === ':ok') return { ok: true };
    const m = /^:([rb])(\d+)=([-\d,]*)\.?$/.exec(s);
    return m ? { kind: m[1], reg: +m[2], vals: m[3].split(',').filter(x => x !== '').map(Number) } : null;
  }
  // Register 23/24: value,multiplier. 0-2 are 0.01 Hz units (display only differs); 3 = 0.01 mHz, 4 = 0.01 µHz.
  function encFreq(f) {
    f = clamp(f, 0, 60e6);
    const near = k => Math.abs(f * k - Math.round(f * k)) < 1e-6 * Math.max(1, f * k * 1e-6);
    if (f > 80e3 || near(100)) return `${Math.round(f * 100)},0`;
    if (f > 80 || near(1e5)) return `${Math.round(f * 1e5)},3`;
    return `${Math.round(f * 1e8)},4`;
  }
  const decFreq = ([v, m = 0]) => v / (m === 3 ? 1e5 : m === 4 ? 1e8 : 100);
  const enc = {
    freq: encFreq, amp: v => Math.round(clamp(v, 0, 20) * 1000), offset: v => Math.round(clamp(v, -9.99, 9.99) * 100) + 1000,
    duty: v => Math.round(clamp(v, 0, 100) * 10), phase: v => Math.round((((v % 360) + 360) % 360) * 10) % 3600
  };
  // r20..r31 block -> state
  function decodeState(map) {
    const ch = i => ({ on: !!map[20][i], wave: map[21 + i][0], freq: decFreq(map[23 + i]), amp: map[25 + i][0] / 1000, offset: (map[27 + i][0] - 1000) / 100, duty: map[29 + i][0] / 10 });
    return { ch: [ch(0), ch(1)], phase: map[31][0] / 10 };
  }
  // r81..r86 block -> measurement. r82 is the fine (0.001 Hz) reading, documented as valid to about 2 kHz.
  function decodeMeasure(map) {
    const lo = map[81][0] / 10, hi = map[82][0] / 1000;
    return { freq: lo < 2000 && hi > 0 ? hi : lo, high: map[83][0] / 100, low: map[84][0] / 100, period: map[85][0] / 100, duty: map[86][0] / 10 };
  }
  const frac = x => x - Math.floor(x);
  const hash = n => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return 2 * frac(s) - 1; };
  // Unit shape (-1..1) at phase p (cycles). Preview only: the built-in table shapes are approximations.
  function shape(id, p, duty = 50, arb = null) {
    const x = frac(p), s = Math.sin(2 * Math.PI * x), d = duty / 100;
    if (id >= 101) return arb ? arb[Math.floor(x * N) % N] : 0;
    switch (id) {
      case 0: return s;
      case 1: case 2: return x < d ? 1 : -1;
      case 3: return x < .25 ? 4 * x : x < .75 ? 2 - 4 * x : 4 * x - 4;
      case 4: return x < d ? s : 0;
      case 5: return x < d ? 1 : 0;
      case 6: return 0;
      case 7: return Math.max(0, s);
      case 8: return Math.abs(Math.sin(Math.PI * x)) * 2 - 1;
      case 9: return Math.floor(x * 8) / 3.5 - 1;
      case 10: return 1 - Math.floor(x * 8) / 3.5;
      case 11: return hash(Math.floor(p * 512));
      case 12: return 1 - 2 * Math.exp(-6 * x);
      case 13: return 2 * Math.exp(-6 * x) - 1;
      case 14: return (Math.sin(2 * Math.PI * x) + Math.sin(6 * Math.PI * x) + Math.sin(10 * Math.PI * x)) / 2.5;
      case 15: { const u = (x - .5) * 16 * Math.PI; return Math.abs(u) < 1e-9 ? 1 : Math.sin(u) / u; }
      case 16: return 2 / (1 + ((x - .5) * 20) ** 2) - 1;
    }
    return 0;
  }
  const volts = (c, t, phaseDeg, arb) => c.offset + (c.wave === 6 ? 0 : (c.wave === 5 ? c.amp : c.amp / 2) * shape(c.wave, t * c.freq + phaseDeg / 360, c.duty, arb));

  const toCodes = ys => Array.from(ys, y => Math.round((clamp(y, -1, 1) + 1) / 2 * FULL));
  const fromCodes = cs => Float64Array.from(cs, c => c / FULL * 2 - 1);
  function normalize(ys) {
    let a = Infinity, b = -Infinity; for (const y of ys) { a = Math.min(a, y); b = Math.max(b, y); }
    return b - a < 1e-12 ? Float64Array.from(ys, () => 0) : Float64Array.from(ys, y => 2 * (y - a) / (b - a) - 1);
  }
  function smooth(ys, r = 8) { const n = ys.length; return Float64Array.from(ys, (_, i) => { let s = 0; for (let k = -r; k <= r; k++) s += ys[(i + k + n) % n]; return s / (2 * r + 1); }); }
  // xs need not be evenly spaced; linear interpolation onto N points
  function resample(xs, ys) {
    const out = new Float64Array(N), x0 = xs[0], span = xs[xs.length - 1] - x0; let j = 0;
    for (let i = 0; i < N; i++) { const x = x0 + span * i / (N - 1); while (j < xs.length - 2 && xs[j + 1] < x) j++; const w = xs[j + 1] - xs[j]; out[i] = w > 0 ? ys[j] + (ys[j + 1] - ys[j]) * clamp((x - xs[j]) / w, 0, 1) : ys[j]; }
    return out;
  }
  // CSV: last-but-first numeric columns; one column = evenly spaced samples, two or more = time,value.
  function parseCSV(text) {
    const rows = text.split(/\r?\n/).map(l => l.trim().split(/[,;\t ]+/).filter(Boolean).map(Number)).filter(r => r.length && r.every(isFinite));
    if (rows.length < 2) throw new Error('No numeric rows found in that file');
    const two = rows.filter(r => r.length >= 2).length > rows.length / 2, use = two ? rows.filter(r => r.length >= 2) : rows;
    const xs = two ? use.map(r => r[0]) : use.map((_, i) => i), ys = use.map(r => two ? r[1] : r[0]);
    for (let i = 1; i < xs.length; i++) if (xs[i] < xs[i - 1]) throw new Error('The time column must increase down the file');
    if (!(xs[xs.length - 1] > xs[0])) throw new Error('The time column does not change');
    return { xs, ys, duration: two ? xs[xs.length - 1] - xs[0] : null };
  }
  // Formula compiler: numbers, x (0..1), pi, e, + - * / ^, comparisons, functions. No eval.
  const FN = { sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, abs: Math.abs, sign: Math.sign, floor: Math.floor, tanh: Math.tanh, min: Math.min, max: Math.max, mod: (a, b) => a - b * Math.floor(a / b), gauss: (x, c, w) => Math.exp(-(((x - c) / w) ** 2) / 2), rand: x => hash(x * N), if: (c, a, b) => c ? a : b };
  function compile(src) {
    const tok = src.toLowerCase().match(/\d*\.?\d+(?:e[-+]?\d+)?|[a-z]+|<=|>=|[-+*/^(),<>]|\S/g) || []; let i = 0;
    const eat = t => tok[i] === t && (i++, true), need = t => { if (!eat(t)) throw new Error(`Expected "${t}"` + (tok[i] ? ` before "${tok[i]}"` : ' at the end')); };
    const cmp = () => { const a = add(), op = tok[i]; if (!['<', '>', '<=', '>='].includes(op)) return a; i++; const b = add(); return x => +(op === '<' ? a(x) < b(x) : op === '>' ? a(x) > b(x) : op === '<=' ? a(x) <= b(x) : a(x) >= b(x)); };
    const add = () => { let a = mul(); for (;;) { const l = a; if (eat('+')) { const r = mul(); a = x => l(x) + r(x); } else if (eat('-')) { const r = mul(); a = x => l(x) - r(x); } else return a; } };
    const mul = () => { let a = un(); for (;;) { const l = a; if (eat('*')) { const r = un(); a = x => l(x) * r(x); } else if (eat('/')) { const r = un(); a = x => l(x) / r(x); } else return a; } };
    const un = () => { if (eat('-')) { const a = un(); return x => -a(x); } eat('+'); return pow(); };
    const pow = () => { const a = atom(); if (eat('^')) { const b = un(); return x => Math.pow(a(x), b(x)); } return a; };
    const atom = () => {
      const t = tok[i++]; if (t === undefined) throw new Error('The formula ends too soon');
      if (/^[\d.]/.test(t) && isFinite(+t)) { const v = +t; return () => v; }
      if (t === '(') { const a = cmp(); need(')'); return a; }
      if (t === 'x') return x => x; if (t === 'pi') return () => Math.PI; if (t === 'e') return () => Math.E;
      if (Object.hasOwn(FN, t)) { need('('); const args = [cmp()]; while (eat(',')) args.push(cmp()); need(')'); const f = FN[t], want = { if: 3, gauss: 3, mod: 2 }[t]; if (want && args.length !== want) throw new Error(`${t}() needs ${want} values`); return x => f(...args.map(a => a(x))); }
      throw new Error(`"${t}" is not recognized`);
    };
    const f = cmp(); if (i < tok.length) throw new Error(`Unexpected "${tok[i]}"`); return f;
  }
  function fromFormula(src) {
    const f = compile(src), out = new Float64Array(N);
    for (let i = 0; i < N; i++) { const y = f(i / N); if (!isFinite(y)) throw new Error(`The formula has no finite value at x = ${(i / N).toFixed(3)}`); out[i] = y; }
    return out;
  }
  // Sweep frequency at time t. dir: up, down, both (up then down over T)
  function sweepFreq(s, t) {
    let u = clamp(t / s.time, 0, 1); if (s.dir === 'down') u = 1 - u; else if (s.dir === 'both') u = 1 - Math.abs(2 * u - 1);
    return s.mode === 'log' ? s.start * Math.pow(s.stop / s.start, u) : s.start + (s.stop - s.start) * u;
  }
  function stats(a) {
    const n = a.length; if (!n) return null; let m = 0, lo = Infinity, hi = -Infinity; for (const v of a) { m += v; lo = Math.min(lo, v); hi = Math.max(hi, v); } m /= n;
    let s = 0; for (const v of a) s += (v - m) ** 2; return { n, mean: m, min: lo, max: hi, std: n > 1 ? Math.sqrt(s / (n - 1)) : 0 };
  }
  return { N, FULL, WAVES, clamp, readCmd, writeCmd, arbReadCmd, arbWriteCmd, parseLine, enc, decFreq, decodeState, decodeMeasure, shape, volts, toCodes, fromCodes, normalize, smooth, resample, parseCSV, compile, fromFormula, sweepFreq, stats };
})();
if (typeof module !== 'undefined') module.exports = Core;
