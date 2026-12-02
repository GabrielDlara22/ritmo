// Arte generativa: transforma o modelo do seu ritmo numa "impressão digital" visual única.
import { rhythmStats, modelHash } from './biometrics.js';

function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Curva fechada suave (Catmull–Rom) passando pelos pontos. */
function closedCurve(ctx, pts) {
  const n = pts.length;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    ctx.bezierCurveTo(
      p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6,
      p2[0], p2[1],
    );
  }
  ctx.closePath();
}

/**
 * Desenha a impressão rítmica.
 *  - cada tecla vira uma "pétala": o comprimento vem do tempo que você segura a tecla
 *  - os intervalos entre teclas deformam as camadas internas
 *  - a paleta vem da sua velocidade; as camadas, da sua consistência
 */
export function drawFingerprint(ctx, model, phrase, { size = 800, labels = true } = {}) {
  const s = rhythmStats(model);
  const rand = mulberry(modelHash(model));
  const cx = size / 2, cy = size / 2 - (labels ? size * 0.03 : 0);
  const R = size * 0.34;

  // Fundo
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.75);
  bg.addColorStop(0, '#15101f');
  bg.addColorStop(1, '#06050a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Paleta: cada ritmo tem seu matiz (do hash); a velocidade empurra para tons mais quentes.
  const speed = Math.max(0, Math.min(1, (s.cpm - 120) / 380));
  const hue0 = (rand() * 360 - speed * 90 + 360) % 360;
  const hue1 = (hue0 + 50 + rand() * 110) % 360;

  const n = s.n;
  const maxH = Math.max(...s.H), maxDD = Math.max(...s.DD, 1);
  const layers = Math.round(28 + s.consistency * 40);
  const twist = (rand() - 0.5) * 0.9;

  ctx.globalCompositeOperation = 'lighter';
  for (let L = 0; L < layers; L++) {
    const t = L / (layers - 1);
    const pts = [];
    const m = n * 2;
    for (let i = 0; i < m; i++) {
      const k = Math.floor(i / 2);
      const isPetal = i % 2 === 0;
      const ang = (i / m) * Math.PI * 2 - Math.PI / 2 + twist * t;
      const hold = s.H[k] / maxH;
      const flight = (s.DD[Math.min(k, s.DD.length - 1)] ?? 0) / maxDD;
      const r = isPetal
        ? R * (0.35 + 0.65 * hold) * (1 - 0.55 * t)
        : R * (0.12 + 0.35 * flight) * (1 - 0.4 * t) + R * 0.08 * Math.sin(t * Math.PI * 3 + k);
      pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
    }
    closedCurve(ctx, pts);
    const hue = hue0 + (hue1 - hue0) * t;
    ctx.strokeStyle = `hsla(${hue}, 85%, ${55 + 15 * t}%, ${0.08 + 0.22 * (1 - t)})`;
    ctx.lineWidth = 1 + 1.5 * (1 - t);
    ctx.stroke();
  }

  // "Sobreposições": quando você aperta a próxima tecla antes de soltar a anterior
  s.UD.forEach((ud, i) => {
    if (ud >= 0) return;
    const ang = ((2 * i + 1) / (2 * n)) * Math.PI * 2 - Math.PI / 2;
    const r = R * 1.12;
    ctx.fillStyle = `hsla(${hue1}, 95%, 70%, 0.9)`;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, 2 + Math.min(6, -ud / 12), 0, Math.PI * 2);
    ctx.fill();
  });

  // Núcleo
  ctx.globalCompositeOperation = 'source-over';
  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.18);
  core.addColorStop(0, `hsla(${hue1}, 100%, 85%, .9)`);
  core.addColorStop(1, 'transparent');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.18, 0, Math.PI * 2);
  ctx.fill();

  if (labels) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.font = `600 ${size * 0.032}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(`“${phrase}”`, cx, size * 0.9);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.font = `${size * 0.022}px ui-monospace, Menlo, monospace`;
    ctx.fillText(`${Math.round(s.cpm)} toques/min · ${Math.round(s.meanHold)} ms por tecla · #${modelHash(model).toString(16).slice(0, 6)}`, cx, size * 0.94);
  }
  return { hue0, hue1 };
}
