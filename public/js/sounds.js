const PRESETS = {
  shot:  { freq: 520, endFreq: 160, duration: 0.08, type: "sawtooth", vol: 0.06 },
  jump:  { freq: 240, endFreq: 480, duration: 0.12, type: "triangle", vol: 0.07 },
  slide: { freq: 140, endFreq: 80,  duration: 0.22, type: "sine",     vol: 0.08 },
  hook:  { freq: 220, endFreq: 680, duration: 0.18, type: "square",   vol: 0.04 },
  hit:   { freq: 120, endFreq: 60,  duration: 0.15, type: "sawtooth", vol: 0.09 }
};

export function playSound(type) {
  try {
    const ctx = playSound.ctx || (playSound.ctx = new (window.AudioContext || window.webkitAudioContext)());
    if (ctx.state === "suspended") ctx.resume();

    const p = PRESETS[type] || PRESETS.shot;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = p.type;
    osc.frequency.setValueAtTime(p.freq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(p.endFreq, ctx.currentTime + p.duration);

    gain.gain.setValueAtTime(p.vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + p.duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + p.duration);
  } catch {}
}
