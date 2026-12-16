// Starting shapes for the waveform editor. x runs 0 to 1 over one cycle.
const PRESETS = [
  ['Sine', 'sin(2*pi*x)'],
  ['ECG-like beat', '0.12*gauss(x,0.2,0.025) - 0.12*gauss(x,0.365,0.008) + gauss(x,0.39,0.010) - 0.25*gauss(x,0.415,0.009) + 0.28*gauss(x,0.62,0.04)'],
  ['Biphasic stim pulse', 'if(x<0.1, 1, if(x<0.12, 0, if(x<0.22, -1, 0)))'],
  ['Charge-balanced stim (4:1 recovery)', 'if(x<0.05, 1, if(x<0.07, 0, if(x<0.27, -0.25, 0)))'],
  ['Damped ringing', 'exp(-6*x)*sin(2*pi*20*x)'],
  ['Chirp, 1 to 30 cycles', 'sin(2*pi*(x + 14.5*x^2))'],
  ['Gaussian pulse', '2*gauss(x,0.5,0.06)-1'],
  ['Tone burst, 8 cycles', 'if(x<0.4, sin(2*pi*20*x), 0)'],
  ['AM, 20 cycles at 80%', '(1+0.8*sin(2*pi*x))*sin(2*pi*20*x)/1.8'],
  ['Square, first 4 harmonics', '(sin(2*pi*x)+sin(6*pi*x)/3+sin(10*pi*x)/5+sin(14*pi*x)/7)'],
  ['Trapezoid', 'max(-1, min(1, 3*(1-abs(4*x-2))))'],
  ['Staircase, 10 steps', 'floor(10*x)/4.5-1'],
  ['Sine with noise', '0.8*sin(2*pi*x)+0.15*rand(x)']
];
if (typeof module !== 'undefined') module.exports = PRESETS;
