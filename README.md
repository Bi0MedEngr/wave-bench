# Wave Bench

A browser controller for JDS6600-family signal generators (sold as Koolertron, Joy-IT and others). One HTML file, nothing to install. Needs Chrome or Edge on a computer, for Web Serial.

- **Generate:** both channels, with every setting read back from the unit. Front-panel changes show up within about a second.
- **Sweep:** linear or logarithmic, stepped by the computer about 40 times a second.
- **Waveforms:** formulas, freehand drawing, CSV import and 60 memory slots. Every write is read back and compared.
- **Counter:** logs the Ext. In measurement with a live plot, statistics and CSV export.
- **Simulator:** try it without hardware.

Build with `./build.sh`. Tests: `node tests/test_core.js`, `tests/browser_test.py <out>` (simulator), `tests/hardware_test.py <port> <out>` (real unit).

The unit sometimes acknowledges a write but stores 0, so the app reads each setting back and resends it if needed. Sweep steps are not checked one by one, so a sweep may occasionally drop a step.

Not covered: the unit's own pulse and burst modes. The built-in shapes in the preview are approximate. Counter scaling follows the published register notes and has not been checked against a known signal.

Protocol reference: [on1arf/jds6600_python](https://github.com/on1arf/jds6600_python). Fonts: IBM Plex (OFL).
