// Wave Bench UI.
(() => {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], KEY = 'wave-bench:v1';
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let link = null, isSim = false, tab = 'gen', sweep = null, logging = false, rows = [], plotBox = null, polling = false;
  let st = { ch: [{ on: false, wave: 0, freq: 1000, amp: 5, offset: 0, duty: 50 }, { on: false, wave: 1, freq: 1000, amp: 3, offset: 0, duty: 25 }], phase: 0 };
  let arb = Core.fromFormula(PRESETS[0][1]), formula = PRESETS[0][1]; const undo = [], slots = {};
  function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 4500); }
  function status(m, bad) { $('#status').textContent = m; $('#status').classList.toggle('bad', !!bad); }
  const num = el => { const s = el.value.trim().replace(',', '.'), v = s === '' ? NaN : Number(s); return isFinite(v) ? v : null; };
  const fmt = (v, d = 7) => String(+(+v).toPrecision(d));
  function si(v, u) { const a = Math.abs(v); if (!a) return `0 ${u}`; const [k, p] = a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'k'] : a >= 1 ? [1, ''] : a >= 1e-3 ? [1e-3, 'm'] : a >= 1e-6 ? [1e-6, 'µ'] : [1e-9, 'n']; return `${fmt(v / k, 7)} ${p}${u}`; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ arb: Core.toCodes(arb), formula })); } catch (e) { /* storage unavailable */ } };
  // Wrap a user action: errors become a message and the display is re-read from the unit.
  const act = f => async (...a) => { try { await f(...a); } catch (e) { toast(e.message || String(e)); if (link) refresh().catch(() => {}); } };

  // ---------- connection ----------
  async function refresh() {
    const L = link; if (!L) return;
    const s = Core.decodeState(await L.read(20, 12)); if (link !== L) return;
    if (!sweep) st = s; else { st.ch[0].on = s.ch[0].on; st.ch[1].on = s.ch[1].on; }
    renderGen(); draw();
  }
  async function fetchArbs() { for (const c of st.ch) { const n = c.wave - 100; if (n > 0 && !slots[n]) { slots[n] = Core.fromCodes(await link.readArb(n)); draw(); } } }
  async function attach(tr, sim) {
    const L = new Device.Link(tr); let model;
    try { const id = await L.read(0, 2); model = id[0][0]; } catch (e) { await L.close(); throw new Error('That port did not answer like a JDS6600. Choose the other USB Serial port.'); }
    link = L; isSim = sim; for (const k in slots) delete slots[k];
    enable(); await refresh(); status(sim ? 'Simulator: no hardware connected' : `Connected, ${model} MHz model`); fetchArbs().catch(() => {});
  }
  function enable() { const on = !!link; for (const s of ['#offBtn', '#sweepBtn', '#rdBtn', '#wrBtn', '#use1', '#use2', '#logBtn']) $(s).disabled = !on; $('#connBtn span').textContent = on && !isSim ? 'Disconnect' : 'Connect'; $('#simBtn').textContent = on && isSim ? 'Leave simulator' : 'Simulator'; $('#simBtn').hidden = on && !isSim; }
  async function detach(msg, bad) { const L = link; if (sweep) sweep.stop = true; logging = false; renderLog(); link = null; isSim = false; enable(); if (L) await L.close().catch(() => {}); status(msg || 'Not connected', bad); }
  $('#connBtn').onclick = act(async () => {
    if (link && !isSim) { if (logging) await stopLog(); if (sweep) { sweep.stop = true; await sweep.done; } return detach(); }
    if (!navigator.serial) { toast('This browser cannot open USB serial ports. Use Chrome or Edge on a computer.'); return; }
    if (link) await detach();
    const known = (await navigator.serial.getPorts()).filter(p => p.connected !== false);
    let port = known.length === 1 ? known[0] : null;
    if (!port) try { port = await navigator.serial.requestPort({ filters: [{ usbVendorId: 0x1a86 }] }); } catch (e) { return; }
    status('Connecting');
    try { await attach(await Device.serialTransport(port, () => { if (link && !isSim) detach('Generator unplugged', true); }), false); }
    catch (e) { status('Not connected'); if (port.forget) await port.forget(); throw /open/i.test(e.message) ? new Error('The port is in use by another program, or access was refused.') : e; }
  });
  $('#simBtn').onclick = act(async () => { if (link) return detach(); await attach(Device.simTransport(), true); });
  // Follow front-panel changes while idle.
  setInterval(async () => { if (!link || polling || sweep || logging || document.hidden) return; polling = true; const L = link; try { await refresh(); await fetchArbs(); L.misses = 0; } catch (e) { if (link === L && (L.misses = (L.misses || 0) + 1) >= 3) await detach('Generator stopped answering', true); } polling = false; }, 1000);

  // ---------- generate ----------
  const REG = { wave: 21, freq: 23, amp: 25, offset: 27, duty: 29 };
  const waveOpts = () => Core.WAVES.map((w, i) => `<option value="${i}">${w}</option>`).join('') + '<optgroup label="Arbitrary">' + Array.from({ length: 60 }, (_, i) => `<option value="${101 + i}">Slot ${i + 1}</option>`).join('') + '</optgroup>';
  const unitFor = f => f >= 1e6 ? 1e6 : f >= 1e3 ? 1e3 : 1;
  const setVal = (el, v) => { if (document.activeElement !== el && el.value !== v) el.value = v; };
  function renderGen() {
    $$('.card').forEach((card, i) => { const c = st.ch[i], b = card.querySelector('[data-on]'); b.setAttribute('aria-pressed', c.on); b.textContent = c.on ? 'Output on' : 'Output off';
      const u = card.querySelector('[data-u]'), fi = card.querySelector('[data-k=freq]'); if (u.dataset.f !== String(c.freq) && document.activeElement !== fi && document.activeElement !== u) { if (!u.dataset.keep) u.value = unitFor(c.freq); u.dataset.f = c.freq; }
      setVal(card.querySelector('[data-k=wave]'), String(c.wave)); setVal(fi, fmt(c.freq / u.value, 12)); for (const k of ['amp', 'offset', 'duty']) setVal(card.querySelector(`[data-k=${k}]`), fmt(c[k])); });
    setVal($('#phase'), fmt(st.phase));
  }
  const LIM = { freq: [0, 60e6, 'Frequency must be 0 to 60 MHz'], amp: [0, 20, 'Amplitude must be 0 to 20 Vpp'], offset: [-9.99, 9.99, 'Offset must be −9.99 to 9.99 V'], duty: [0, 100, 'Duty cycle must be 0 to 100 %'] };
  // Settings apply strictly in the order they were entered, so a resend can never overwrite a newer value.
  let chain = Promise.resolve();
  const inOrder = f => (...a) => { const p = chain.then(() => f(...a)); chain = p.catch(() => {}); return p; };
  const setCh = inOrder(async (i, k, v, keepUnit) => {
    const u = $$('.card')[i].querySelector('[data-u]'); if (keepUnit) u.dataset.keep = '1';
    try { await applyCh(i, k, v); } finally { delete u.dataset.keep; }
  });
  const setPhase = inOrder(async v => { if (link) { await link.set(31, Core.enc.phase(v)); await refresh(); } else { st.phase = Core.enc.phase(v) / 10; renderGen(); draw(); } });
  async function applyCh(i, k, v) {
    if (LIM[k] && !(v >= LIM[k][0] && v <= LIM[k][1])) { renderGen(); throw new Error(LIM[k][2]); }
    if (!link) { st.ch[i][k] = v; renderGen(); draw(); return; }
    if (sweep && sweep.ch === i && k === 'freq') throw new Error('Stop the sweep before changing this frequency');
    await link.set(REG[k] + i, k === 'wave' ? v : Core.enc[k](v)); await refresh();
    const off = () => !sweep && Math.abs(st.ch[i][k] - v) > Math.max(1e-9, Math.abs(v) * 1e-6 + { wave: 0, freq: .006, amp: .0006, offset: .006, duty: .06 }[k]);
    if (off()) { await new Promise(r => setTimeout(r, 150)); await refresh(); }
    const got = st.ch[i][k]; if (off()) toast(`The generator set ${k === 'amp' ? 'amplitude' : k} to ${fmt(got, 9)} instead of ${fmt(v, 9)}`);
    if (k === 'wave') await fetchArbs();
  }
  async function setOn(a, b) { if (link) { const ok = await link.set(20, `${+a},${+b}`); await refresh(); if (!ok) throw new Error('The generator did not switch its outputs as asked. Check the front panel.'); } else { st.ch[0].on = a; st.ch[1].on = b; renderGen(); draw(); } }
  const commit = (el, f) => { el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); }); el.addEventListener('change', act(async () => { const v = num(el); if (v === null) { renderGen(); throw new Error('Enter a number'); } await f(v); })); };
  $$('.card').forEach((card, i) => {
    const w = card.querySelector('[data-k=wave]'), u = card.querySelector('[data-u]'), fi = card.querySelector('[data-k=freq]'); w.innerHTML = waveOpts();
    w.onchange = act(async () => { const v = +w.value; w.blur(); await setCh(i, 'wave', v); });
    card.querySelector('[data-on]').onclick = act(() => setOn(i ? st.ch[0].on : !st.ch[0].on, i ? !st.ch[1].on : st.ch[1].on));
    // Typing a frequency keeps the chosen unit; only changes made elsewhere pick a new one.
    commit(fi, v => setCh(i, 'freq', v * u.value, true)); u.onchange = () => { u.blur(); fi.value = fmt(st.ch[i].freq / u.value, 12); u.dataset.f = st.ch[i].freq; };
    for (const k of ['amp', 'offset', 'duty']) commit(card.querySelector(`[data-k=${k}]`), v => setCh(i, k, v));
  });
  commit($('#phase'), v => setPhase(v));
  $('#tb').onchange = () => draw();
  $('#offBtn').onclick = act(async () => { if (sweep) sweep.stop = true; await setOn(false, false); toast('Both outputs are off'); });
  $('#saveSet').onclick = () => offer('wave-bench-setup.json', JSON.stringify({ app: 'wave-bench', setup: st }, null, 1));
  $('#openSet').onclick = () => pick('.json', async text => {
    let s; try { s = JSON.parse(text).setup; } catch (e) { /* handled below */ }
    const good = s && Array.isArray(s.ch) && s.ch.length === 2 && isFinite(s.phase) && s.ch.every(c => Number.isInteger(c.wave) && (c.wave >= 0 && c.wave <= 16 || c.wave >= 101 && c.wave <= 160) && ['freq', 'amp', 'offset', 'duty'].every(k => typeof c[k] === 'number' && isFinite(c[k])));
    if (!good) throw new Error('That file is not a Wave Bench setup');
    if (sweep) throw new Error('Stop the sweep first');
    await setOn(false, false); for (const i of [0, 1]) for (const k in REG) await setCh(i, k, s.ch[i][k]);
    await setPhase(s.phase); toast('Setup loaded. Both outputs are off.');
  });

  // ---------- sweep ----------
  function sweepCfg() {
    const a = num($('#sA')), b = num($('#sB')), time = num($('#sT')); if (a === null || b === null || time === null) return null;
    const s = { ch: +$('#sCh').value, start: a * $('#sAu').value, stop: b * $('#sBu').value, time, mode: $('#sM').value, dir: $('#sD').value, rep: $('#sR').value === '1' };
    return s.start >= .01 && s.stop >= .01 && s.start <= 60e6 && s.stop <= 60e6 && s.time >= .1 ? s : null;
  }
  for (const s of ['#sCh', '#sA', '#sAu', '#sB', '#sBu', '#sT', '#sM', '#sD', '#sR']) $(s).oninput = () => draw();
  $('#sweepBtn').onclick = act(async () => {
    if (sweep) { sweep.stop = true; return; }
    const s = sweepCfg(); if (!s) throw new Error('Use 0.01 Hz to 60 MHz and a time of at least 0.1 s');
    if (logging) throw new Error('Stop logging first');
    await chain; if (sweep) return;
    const L = link, back = st.ch[s.ch].freq, me = sweep = { ch: s.ch, stop: false, t: 0, cfg: s }; let fin; me.done = new Promise(r => { fin = r; });
    $('#sweepBtn').textContent = 'Stop sweep'; $('#sweepBtn').className = 'stop'; let t0 = performance.now();
    try { while (!me.stop) { let t = (performance.now() - t0) / 1000; if (t >= s.time) { if (s.rep) { t0 += s.time * 1000 * Math.floor(t / s.time); t = (performance.now() - t0) / 1000; } else t = s.time; }
      me.t = t; me.f = Core.sweepFreq(s, t); await L.write(23 + s.ch, `${Math.round(me.f * 100)},0`); draw(); if (t >= s.time) break; await new Promise(r => setTimeout(r, 16)); } }
    finally { sweep = null; $('#sweepBtn').textContent = 'Start sweep'; $('#sweepBtn').className = 'go'; try { if (link === L) { const ok = await L.set(23 + s.ch, Core.enc.freq(back)); await refresh(); if (!ok) toast('The original frequency did not come back. Check it on the Generate tab.'); } } finally { fin(); } }
    draw();
  });

  // ---------- waveform editor ----------
  function setArb(y, text) { undo.push([arb, formula]); if (undo.length > 60) undo.shift(); arb = y; formula = text ?? ''; $('#formula').value = formula; $('#ferr').textContent = ''; save(); draw(); }
  $('#pre').innerHTML = '<option value="">Choose a shape</option>' + PRESETS.map((p, i) => `<option value="${i}">${p[0]}</option>`).join('');
  $('#pre').onchange = e => { if (e.target.value !== '') { const p = PRESETS[e.target.value]; setArb(Core.fromFormula(p[1]), p[1]); e.target.value = ''; } };
  $('#formula').oninput = e => { const s = e.target.value; if (!s.trim()) { $('#ferr').textContent = ''; return; } try { const y = Core.fromFormula(s); undo.push([arb, formula]); if (undo.length > 60) undo.shift(); arb = y; formula = s; const q = Core.stats(y); $('#ferr').textContent = q.max > 1.0001 || q.min < -1.0001 ? 'Goes past −1 to 1 and will be clipped. Use Fill range to fit it.' : ''; save(); draw(); } catch (x) { $('#ferr').textContent = x.message; } };
  $('#normBtn').onclick = () => setArb(Core.normalize(arb)); $('#smBtn').onclick = () => setArb(Core.smooth(arb)); $('#invBtn').onclick = () => setArb(arb.map(v => -v));
  $('#undoBtn').onclick = () => { const u = undo.pop(); if (u) { [arb, formula] = u; $('#formula').value = formula; $('#ferr').textContent = ''; save(); draw(); } };
  $('#impBtn').onclick = () => pick('.csv,.txt', async text => { const c = Core.parseCSV(text); setArb(Core.normalize(Core.resample(c.xs, c.ys))); toast(`Imported ${c.ys.length} points and scaled them to full range.` + (c.duration ? ` If the time column is in seconds, set the frequency to ${fmt(1 / c.duration, 6)} Hz for real-time playback.` : '')); });
  $('#expBtn').onclick = () => offer('waveform.csv', 'x,y\n' + Array.from(arb, (y, i) => `${(i / Core.N).toFixed(6)},${y.toFixed(6)}`).join('\n') + '\n');
  const busy = async f => { const bs = ['#rdBtn', '#wrBtn', '#use1', '#use2'].map($); bs.forEach(b => { b.disabled = true; }); try { await f(); } finally { bs.forEach(b => { b.disabled = !link; }); } };
  const readSlot = async n => Core.fromCodes(await link.readArb(n));
  $('#rdBtn').onclick = act(() => busy(async () => { const n = +$('#slot').value; slots[n] = await readSlot(n); setArb(slots[n]); toast(`Read slot ${n}`); }));
  $('#wrBtn').onclick = act(() => busy(async () => {
    const n = +$('#slot').value, codes = Core.toCodes(arb), old = await link.readArb(n), live = st.ch.flatMap((c, i) => c.wave === 100 + n && c.on ? [`CH${i + 1}`] : []);
    const used = old.some(v => v !== old[0]); if ((used || live.length) && !confirm(`Replace slot ${n}?` + (used ? ' It already holds a waveform.' : '') + (live.length ? ` It is playing on ${live.join(' and ')} now.` : ''))) return;
    delete slots[n]; await link.writeArb(n, codes); slots[n] = Core.fromCodes(codes); toast(`Wrote slot ${n} and checked all 2048 points`); }));
  [1, 2].forEach(c => { $('#use' + c).onclick = act(async () => { const n = +$('#slot').value; await setCh(c - 1, 'wave', 100 + n); toast(`CH${c} now uses slot ${n}` + (st.ch[c - 1].on ? '' : '. Its output is off.')); }); });

  // ---------- counter ----------
  const Q = { freq: ['Frequency', 'Hz', 1], period: ['Period', 's', 1e-6], high: ['High time', 's', 1e-6], low: ['Low time', 's', 1e-6], duty: ['Duty cycle', '%', 1] };
  const show = (k, v) => k === 'duty' ? `${fmt(v, 5)} %` : si(v * Q[k][2], Q[k][1]);
  function renderLog() {
    const last = rows[rows.length - 1], k = $('#qty').value;
    $('#meters').innerHTML = Object.keys(Q).map(q => `<div class="stat"><b>${last ? show(q, last[q]) : '–'}</b><span>${Q[q][0]}</span></div>`).join('');
    const s = Core.stats(rows.map(r => r[k])); $('#outputs').innerHTML = [['mean', 'Mean'], ['std', 'Std. deviation'], ['min', 'Minimum'], ['max', 'Maximum']].map(([q, n]) => `<div class="stat"><b>${s ? show(k, s[q]) : '–'}</b><span>${n}</span></div>`).join('');
    $('#logBtn').textContent = logging ? 'Stop logging' : 'Start logging'; $('#logBtn').className = logging ? 'stop' : 'go'; $('#csvBtn').disabled = $('#clrBtn').disabled = !rows.length;
  }
  let logDone = Promise.resolve(); const stopLog = async () => { logging = false; await logDone; };
  $('#logBtn').onclick = act(async () => {
    if (logging) return stopLog(); if (sweep) throw new Error('Stop the sweep first');
    const g = num($('#gate')); if (g === null || g < .01 || g > 10) throw new Error('Gate time must be 0.01 to 10 s');
    const L = link; let fin; logDone = new Promise(r => { fin = r; }); logging = true; rows = []; renderLog(); draw();
    try {
      await L.write(32, '0,0,0,0'); await L.write(36, $('#coup').value);
      await L.write(37, Math.round(g * 100));
      await L.write(33, 4);
      const t0 = performance.now(); let next = t0 + Math.max(200, g * 1000);
      while (logging) { await new Promise(r => setTimeout(r, Math.min(100, Math.max(0, next - performance.now())))); if (!logging || performance.now() < next) continue; next = performance.now() + Math.max(200, g * 1000);
        const m = Core.decodeMeasure(await L.read(81, 6)); rows.push({ t: (performance.now() - t0) / 1000, ...m }); renderLog(); draw(); }
    } finally { logging = false; renderLog(); try { if (!L.closed) { await L.write(33, 0); await refresh(); } } finally { fin(); } }
  });
  $('#coup').onchange = act(async () => { if (logging) await link.write(36, $('#coup').value); });
  $('#qty').onchange = () => { renderLog(); draw(); }; $('#clrBtn').onclick = () => { rows = []; renderLog(); draw(); };
  $('#csvBtn').onclick = () => offer('counter-log.csv', 'time_s,frequency_Hz,period_us,high_us,low_us,duty_pct\n' + rows.map(r => [r.t.toFixed(3), r.freq, r.period, r.high, r.low, r.duty].join(',')).join('\n') + '\n');

  // ---------- files ----------
  function offer(name, data) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  function pick(accept, f) { const i = $('#file'); i.accept = accept; i.value = ''; i.onchange = act(async () => { if (i.files[0]) await f(await i.files[0].text()); }); i.click(); }

  // ---------- plot ----------
  const cv = $('#cv'), ctx = cv.getContext('2d'); let W = 0, H = 0, hover = null;
  function ticks(a, b, n) { const r = (b - a) / n, p = 10 ** Math.floor(Math.log10(r)), s = [1, 2, 5, 10].map(m => m * p).find(v => v >= r * .999), o = []; for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + s * 1e-6; v += s) o.push(Math.abs(v) < s * 1e-6 ? 0 : v); return o; }
  function axes(x0, x1, y0, y1, xf, yf, xt, yt, log, ref = 0) {
    const L = 84, R = W - 34, T = 40, B = H - 46, ly = v => log ? Math.log10(v) : v, X = x => L + (x - x0) / (x1 - x0) * (R - L), Y = y => B - (ly(y) - ly(y0)) / (ly(y1) - ly(y0)) * (B - T);
    ctx.font = `12px ${css('--mono')}`; ctx.strokeStyle = css('--line'); ctx.fillStyle = css('--ink'); ctx.lineWidth = 1; ctx.beginPath();
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; for (const v of ticks(x0, x1, W < 600 ? 4 : 8)) { ctx.moveTo(X(v), T); ctx.lineTo(X(v), B); ctx.fillText(xf(v), X(v), B + 7); }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; let ys = log ? Array.from({ length: 12 }, (_, i) => 10 ** (i - 3)).filter(v => v >= y0 * .999 && v <= y1 * 1.001) : ticks(y0 - ref, y1 - ref, 8).map(v => v + ref); if (log && ys.length < 2) ys = [y0, y1]; for (const v of ys) { ctx.moveTo(L, Y(v)); ctx.lineTo(R, Y(v)); ctx.fillText(yf(v), L - 8, Y(v)); } ctx.stroke();
    ctx.font = `500 13px ${css('--sans')}`; ctx.textAlign = 'left'; ctx.fillText(yt, 14, 18); ctx.textAlign = 'right'; ctx.fillText(xt, R, H - 12);
    return { L, R, T, B, X, Y, x0, x1, y0, y1, xi: px => x0 + (px - L) / (R - L) * (x1 - x0), yi: py => y0 + (B - py) / (B - T) * (y1 - y0) };
  }
  function line(a, pts, color, dash) { ctx.save(); ctx.beginPath(); ctx.rect(a.L, a.T - 2, a.R - a.L, a.B - a.T + 4); ctx.clip(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; if (dash) ctx.setLineDash([6, 5]); ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(a.X(x), a.Y(y)) : ctx.moveTo(a.X(x), a.Y(y)))); ctx.stroke(); ctx.restore(); }
  function label(txt, x, y, color, align = 'left') { ctx.font = `500 13px ${css('--sans')}`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = color; ctx.fillText(txt, x, y); }
  function empty(m) { ctx.font = `15px ${css('--sans')}`; ctx.fillStyle = css('--ink'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(m, W / 2, H / 2); }
  let raf = 0; function draw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
  function paint() {
    ctx.clearRect(0, 0, W, H); plotBox = null; if (W < 50) return; const tf = v => si(+v.toPrecision(6), 's');
    if (tab === 'gen') {
      const f = st.ch[+$('#tb').value].freq; if (!(f > 0)) return empty('Set a frequency above 0 Hz to see the waveform'); const T = 2 / f;
      const lim = Math.max(1, ...st.ch.map(c => c.amp / 2 * (c.wave === 5 ? 2 : 1) + Math.abs(c.offset))) * 1.1, a = plotBox = axes(0, T, -lim, lim, tf, v => fmt(v, 3), 'Time', 'Volts (calculated)'), w = a.R - a.L;
      st.ch.forEach((c, i) => { ctx.globalAlpha = c.on ? 1 : .5; const ar = slots[c.wave - 100], ph = i ? st.phase : 0, over = c.freq * T > w / 6, n = Math.round(w * 2), col = css(i ? '--c2' : '--c1');
        if (over) { ctx.globalAlpha = c.on ? .3 : .14; ctx.fillStyle = col; const cmos = c.wave === 5; ctx.fillRect(a.L, a.Y(c.offset + (cmos ? c.amp : c.amp / 2)), w, a.Y(c.offset - (cmos ? 0 : c.amp / 2)) - a.Y(c.offset + (cmos ? c.amp : c.amp / 2))); }
        else line(a, Array.from({ length: n + 1 }, (_, j) => [T * j / n, Core.volts(c, T * j / n * (1 - 1e-12), ph, ar)]), col, !c.on); ctx.globalAlpha = 1;
        label(`CH${i + 1} ${c.on ? 'on' : 'off'}`, a.R - (i ? 0 : 84), 18, col, 'right'); });
    } else if (tab === 'sweep') {
      const s = sweep ? sweep.cfg : sweepCfg(); if (!s) return empty('Use 0.01 Hz to 60 MHz and a time of at least 0.1 s'); const lo = Math.min(s.start, s.stop), hi = Math.max(s.start, s.stop), log = s.mode === 'log', pad = hi === lo ? Math.max(hi * .1, .001) : 0;
      const a = plotBox = axes(0, s.time, log ? lo - pad : Math.max(0, lo - pad), hi + pad, v => `${fmt(v, 3)} s`, v => si(+v.toPrecision(4), 'Hz'), 'Time', `CH${s.ch + 1} frequency`, log);
      line(a, Array.from({ length: 201 }, (_, i) => [s.time * i / 200, Core.sweepFreq(s, s.time * i / 200)]), css(s.ch ? '--c2' : '--c1'));
      if (sweep && sweep.f) { ctx.fillStyle = css('--ink'); ctx.beginPath(); ctx.arc(a.X(sweep.t), a.Y(sweep.f), 6, 0, 7); ctx.fill(); label(si(+sweep.f.toPrecision(5), 'Hz'), a.R, 18, css('--ink'), 'right'); }
    } else if (tab === 'arb') {
      const a = plotBox = axes(0, 1, -1.1, 1.1, v => fmt(v, 3), v => fmt(v, 3), 'One cycle (x)', 'Level, −1 to 1'); line(a, Array.from(arb, (y, i) => [i / Core.N, Core.clamp(y, -1, 1)]), css('--accent'));
    } else {
      if (!rows.length) return empty(logging ? 'Waiting for the first reading' : link ? 'Connect a signal to Ext. In, then start logging' : 'Connect the generator to log its counter');
      const k = $('#qty').value, m = Q[k][2], v = rows.map(r => r[k] * m), s = Core.stats(v), pad = (s.max - s.min) * .1 || Math.abs(s.mean) * 1e-4 || 1, c = s.mean, rel = k !== 'duty' && (s.max - s.min) < Math.abs(c) * .001 && c !== 0;
      const a = plotBox = axes(0, Math.max(10, rows[rows.length - 1].t), s.min - pad, s.max + pad, x => `${fmt(x, 4)} s`, x => k === 'duty' ? fmt(x, 5) : rel ? (Math.abs(x - c) < (s.max - s.min) * 1e-3 ? '0' : `${x > c ? '+' : '−'}${si(+Math.abs(x - c).toPrecision(2), Q[k][1])}`) : si(+x.toPrecision(5), Q[k][1]), 'Time', rel ? `${Q[k][0]}, difference from ${si(c, Q[k][1])}` : `${Q[k][0]}${k === 'duty' ? ', %' : ''}`, false, rel ? c : 0);
      line(a, rows.map((r, i) => [r.t, v[i]]), css('--accent')); if (rows.length < 200) { ctx.fillStyle = css('--accent'); rows.forEach((r, i) => { ctx.beginPath(); ctx.arc(a.X(r.t), a.Y(v[i]), 2.5, 0, 7); ctx.fill(); }); }
      if (hover && hover[0] >= a.L) { const x = a.xi(hover[0]); let j = 0; rows.forEach((r, i) => { if (Math.abs(r.t - x) < Math.abs(rows[j].t - x)) j = i; }); ctx.strokeStyle = css('--ink'); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.X(rows[j].t), a.T); ctx.lineTo(a.X(rows[j].t), a.B); ctx.stroke(); label(`${rows[j].t.toFixed(2)} s: ${show(k, rows[j][k])}`, a.R, 18, css('--ink'), 'right'); }
    }
  }
  let pen = null;
  function ink(e) { const a = plotBox; if (!a) return; const i = Math.round(Core.clamp(a.xi(e.offsetX), 0, 1) * (Core.N - 1)), y = Core.clamp(a.yi(e.offsetY), -1, 1), [i0, y0] = pen || [i, y], n = Math.abs(i - i0); for (let k = 0; k <= n; k++) arb[i0 + Math.sign(i - i0) * k] = n ? y0 + (y - y0) * k / n : y; pen = [i, y]; draw(); }
  cv.addEventListener('pointerdown', e => { if (tab !== 'arb') return; cv.setPointerCapture(e.pointerId); setArb(Float64Array.from(arb)); pen = null; ink(e); });
  cv.addEventListener('pointermove', e => { hover = [e.offsetX, e.offsetY]; if (pen) ink(e); else if (tab === 'count') draw(); });
  for (const n of ['pointerup', 'pointercancel']) cv.addEventListener(n, () => { if (pen) { pen = null; save(); } }); cv.addEventListener('pointerleave', () => { hover = null; draw(); });
  function setTab(t) { tab = t; $$('nav button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t)); $$('.panel').forEach(p => p.classList.toggle('on', p.id === 'p-' + t)); cv.classList.toggle('draw', t === 'arb'); cv.style.touchAction = t === 'arb' ? 'none' : 'auto'; draw(); }
  $$('nav button').forEach(b => { b.setAttribute('role', 'tab'); b.onclick = () => setTab(b.dataset.tab); });
  new ResizeObserver(() => { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); paint(); }).observe(cv);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.arb.length === Core.N) { arb = Core.fromCodes(s.arb); formula = s.formula; } } catch (e) { /* first run */ }
  $('#formula').value = formula; renderGen(); renderLog(); setTab('gen'); if (document.fonts) document.fonts.ready.then(draw);
  if (!navigator.serial) status('This browser has no USB serial. Use Chrome or Edge.', true);
})();
