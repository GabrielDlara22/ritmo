// Toca o seu ritmo de digitação como música: cada tecla vira uma nota.
let ctx = null;

// Escala pentatônica (soa bem em qualquer combinação)
const SCALE = [0, 2, 4, 7, 9];

function noteFor(char, i) {
  const code = char.toLowerCase().charCodeAt(0);
  const degree = (code * 7 + i) % 10;
  const semis = SCALE[degree % 5] + 12 * Math.floor(degree / 5);
  return 261.63 * 2 ** ((semis + (char === ' ' ? -12 : 0)) / 12);
}

/** keys: [{ key, down, up }] em ms. Retorna a duração total em segundos. */
export function playRhythm(keys, { speed = 1 } = {}) {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  const t0 = ctx.currentTime + 0.08;
  const start = keys[0].down;
  const master = ctx.createGain();
  master.gain.value = 0.22;
  master.connect(ctx.destination);

  keys.forEach((k, i) => {
    const at = t0 + ((k.down - start) / 1000) / speed;
    const dur = Math.max(0.06, ((k.up - k.down) / 1000) / speed);
    const f = noteFor(k.key, i);
    for (const [type, mult, vol] of [['sine', 1, 1], ['triangle', 2, 0.25]]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.value = f * mult;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.008);
      g.gain.setValueAtTime(vol * 0.7, at + dur);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.35);
      o.connect(g).connect(master);
      o.start(at);
      o.stop(at + dur + 0.4);
    }
  });
  const last = keys[keys.length - 1];
  return (last.up - start) / 1000 / speed + 0.4;
}

/** Monta uma sequência de teclas "média" a partir do modelo (para tocar o seu ritmo típico). */
export function keysFromModel(model, phrase) {
  const chars = [...phrase];
  const n = chars.length;
  let t = 0;
  return chars.map((key, i) => {
    const k = { key, down: t, up: t + model.mu[i] };
    if (i < n - 1) t += model.mu[n + i];
    return k;
  });
}
