// Link: request/reply queue over any transport {send(text), onData, close}. Web Serial and a simulator.
const Device = (() => {
  'use strict';
  class Link {
    constructor(tr) { this.tr = tr; this.buf = ''; this.q = Promise.resolve(); this.want = null; this.closed = false; tr.onData = t => this.feed(t); }
    feed(t) {
      this.buf += t; let i;
      while ((i = this.buf.indexOf('\n')) >= 0) { const line = this.buf.slice(0, i); this.buf = this.buf.slice(i + 1); if (this.want && line.trim()) this.want(line); }
    }
    // Send one command, collect n lines that pass `accept`; stray lines are dropped.
    ask(cmd, n, accept, ms) {
      const run = () => new Promise((res, rej) => {
        if (this.closed) return rej(new Error('Not connected'));
        const got = []; this.buf = '';
        const done = (f, v) => { clearTimeout(h); this.want = null; f(v); };
        const h = setTimeout(() => done(rej, new Error('The generator did not answer')), ms);
        this.want = line => { const p = Core.parseLine(line); if (p && accept(p, got.length)) { got.push(p); if (got.length === n) done(res, got); } };
        Promise.resolve(this.tr.send(cmd)).catch(e => done(rej, e));
      });
      const p = this.q.then(run); this.q = p.catch(() => {}); return p;
    }
    // The real unit very occasionally leaves a read unanswered (seen about once in thousands), so try twice.
    async read(reg, n = 1) { const go = () => this.ask(Core.readCmd(reg, n), n, (p, i) => p.kind === 'r' && p.reg === reg + i, 600), r = await go().catch(go), m = {}; for (const p of r) m[p.reg] = p.vals; return m; }
    write(reg, val) { return this.ask(Core.writeCmd(reg, val), 1, p => p.ok, 1500); }
    // The real unit sometimes answers ":ok" but stores 0 (about 1 in 25 frequency writes spaced 250 ms apart).
    // Read the register back and resend until it matches. Returns false if it never does.
    async set(reg, val) {
      const want = String(val).split(',').map(Number);
      for (let i = 0; i < 4; i++) { if (i) await new Promise(r => setTimeout(r, 60)); await this.write(reg, val); const got = (await this.read(reg))[reg]; if (want.every((v, j) => v === got[j])) return true; }
      return false;
    }
    async readArb(slot) { const [p] = await this.ask(Core.arbReadCmd(slot), 1, p => p.kind === 'b' && p.reg === slot, 5000); if (p.vals.length !== Core.N) throw new Error(`Slot ${slot} returned ${p.vals.length} points instead of 2048`); return p.vals; }
    // Write, then read back and compare every point.
    async writeArb(slot, codes) { await this.ask(Core.arbWriteCmd(slot, codes), 1, p => p.ok, 10000); const back = await this.readArb(slot); let bad = 0; back.forEach((v, i) => { if (v !== codes[i]) bad++; }); if (bad) throw new Error(`Slot ${slot} read back with ${bad} points different`); }
    async close() { this.closed = true; await this.tr.close(); }
  }
  async function serialTransport(port, onLost) {
    await port.open({ baudRate: 115200, bufferSize: 65536 });
    const w = port.writable.getWriter(), r = port.readable.getReader(), te = new TextEncoder(), td = new TextDecoder(); let closing = false;
    const tr = { onData: () => {}, send: t => w.write(te.encode(t)),
      async close() { closing = true; try { await r.cancel(); } catch (e) { /* already gone */ } await loop; try { w.releaseLock(); } catch (e) { /* already released */ } try { await port.close(); } catch (e) { /* unplugged */ } } };
    const loop = (async () => { try { for (;;) { const { value, done } = await r.read(); if (done) break; tr.onData(td.decode(value, { stream: true })); } } catch (e) { /* reported below */ } finally { r.releaseLock(); if (!closing) onLost(); } })();
    return tr;
  }
  // Simulator: same registers, with a slowly wandering 1 kHz source on the counter input.
  function simTransport() {
    const reg = { 0: '60', 1: '0', 20: '0,0', 21: '0', 22: '1', 23: '100000,0', 24: '100000,0', 25: '5000', 26: '3000', 27: '1000', 28: '1000', 29: '500', 30: '250', 31: '0', 32: '0,0,0,0', 33: '0', 36: '0', 37: '100', 38: '0' }, arb = {}; let k = 0;
    const tr = { onData: () => {}, reg, arb, async close() {}, async send(t) {
      const m = /^:([rwab])(\d+)=(.*)\.\n$/.exec(t); if (!m) return; const n = +m[2]; let out = ':ok\r\n';
      if (m[1] === 'w') reg[n] = n === 33 ? String(+m[3] * 16) : m[3];
      else if (m[1] === 'a') arb[n] = m[3];
      else if (m[1] === 'b') out = `:b${m[2]}=${arb[n] || Array(Core.N).fill(4095).join(',')},\r\n`;
      else { out = ''; if (n === 81) { const f = 1000 + .4 * Math.sin(++k / 9) + .05 * Math.sin(k * 2.3); Object.assign(reg, { 81: Math.round(f * 10), 82: Math.round(f * 1000), 83: Math.round(5e7 / f), 84: Math.round(5e7 / f), 85: Math.round(1e8 / f), 86: 500 }); }
        for (let i = n; i <= n + +m[3]; i++) out += `:r${String(i).padStart(2, '0')}=${reg[i] ?? 0}.\r\n`; }
      setTimeout(() => tr.onData(out), 4);
    } };
    return tr;
  }
  return { Link, serialTransport, simTransport };
})();
if (typeof module !== 'undefined') module.exports = Device;
