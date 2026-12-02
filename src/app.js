import { extractFeatures, train, verify, adapt, featureDeviations, rhythmStats } from './biometrics.js';
import { KeystrokeRecorder } from './capture.js';
import { drawFingerprint } from './art.js';
import { playRhythm, keysFromModel } from './sound.js';

const $ = (s) => document.querySelector(s);
const ENROLL = 6;
const STORE = 'ritmo:v1';

const state = {
  phrase: 'jabuti voa alto',
  samples: [], // [{ keys, vector }]
  model: null,
  lastAttempt: null,
  who: 'me',
  score: { meOk: 0, meNo: 0, otherOk: 0, otherNo: 0 },
};

// ---------- Persistência ----------
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ phrase: state.phrase, samples: state.samples, model: state.model }));
  } catch { /* sem storage */ }
}
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE) ?? 'null');
    if (data?.phrase) Object.assign(state, { phrase: data.phrase, samples: data.samples ?? [], model: data.model ?? null });
  } catch { /* ignorado */ }
}

// ---------- Desenho do ritmograma ----------
function setupCanvas(canvas) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

const HUES = [30, 350, 270, 200, 160, 50, 320];

/** Cada tentativa é uma "faixa"; cada tecla, uma barra do momento em que foi apertada até ser solta. */
function drawRhythm(canvas, lanes, { live = null, maxMs = null } = {}) {
  const { ctx, w, h } = setupCanvas(canvas);
  if (w < 20 || h < 20) return; // canvas escondido
  const all = live ? [...lanes, live] : lanes;
  const span = maxMs ?? Math.max(1500, ...all.filter((l) => l.length).map((l) => {
    const last = l[l.length - 1];
    return (last.up ?? last.down + 120) - l[0].down;
  })) * 1.06;
  const rows = Math.max(ENROLL + 1, all.length);
  const pad = 10, laneH = (h - pad * 2) / rows;
  const x = (t) => pad + 18 + (t / span) * (w - pad * 2 - 18);

  // grade de tempo a cada 250 ms
  ctx.strokeStyle = '#ffffff0d';
  ctx.fillStyle = '#ffffff40';
  ctx.font = '10px ui-monospace, monospace';
  for (let t = 0; t <= span; t += 250) {
    ctx.beginPath(); ctx.moveTo(x(t), pad); ctx.lineTo(x(t), h - pad); ctx.stroke();
    if (t % 1000 === 0) ctx.fillText(`${t / 1000}s`, x(t) + 3, h - 3);
  }

  all.forEach((lane, r) => {
    if (!lane.length) return;
    const isLive = live && r === all.length - 1;
    const y = pad + r * laneH + laneH * 0.15;
    const bh = laneH * 0.7;
    ctx.fillStyle = '#ffffff55';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText(isLive ? '▶' : String(r + 1), pad, y + bh * 0.7);
    const t0 = lane[0].down;
    lane.forEach((k, i) => {
      const up = k.up ?? performance.now();
      const x0 = x(k.down - t0), x1 = Math.max(x0 + 3, x(up - t0));
      const hue = HUES[i % HUES.length];
      ctx.fillStyle = isLive ? `hsla(${hue}, 90%, 62%, ${k.bad ? 0.35 : 0.95})` : `hsla(${hue}, 70%, 60%, .55)`;
      if (k.bad) ctx.fillStyle = 'rgba(244,63,94,.85)';
      ctx.beginPath();
      ctx.roundRect(x0, y, x1 - x0, bh, Math.max(0, Math.min(4, bh / 3)));
      ctx.fill();
      if (x1 - x0 > 9 && bh > 11) {
        ctx.fillStyle = '#0a0810';
        ctx.font = `600 ${Math.min(12, bh * 0.6)}px ui-monospace, monospace`;
        ctx.fillText(k.key === ' ' ? '␣' : k.key, x0 + 3, y + bh * 0.72);
      }
    });
  });
}

/** Comparação: faixa do seu normal (média ± variação) vs. a tentativa atual, para pausas e pressões. */
function drawComparison(canvas, model, vector, phrase) {
  const { ctx, w, h } = setupCanvas(canvas);
  if (w < 20 || h < 20) return;
  const chars = [...phrase].map((c) => (c === ' ' ? '␣' : c));
  const n = chars.length;
  const pad = { l: 46, r: 14, t: 16, b: 28 };
  const mid = pad.t + (h - pad.t - pad.b) * 0.62;
  const plots = [
    { label: 'pausa', idx: (i) => n + i, count: n - 1, top: pad.t, bottom: mid - 10, xs: (i) => i + 0.5 },
    { label: 'pressão', idx: (i) => i, count: n, top: mid + 6, bottom: h - pad.b, xs: (i) => i },
  ];
  const X = (i) => pad.l + (i / (n - 1)) * (w - pad.l - pad.r);

  for (const p of plots) {
    const vals = [];
    for (let i = 0; i < p.count; i++) {
      const j = p.idx(i);
      vals.push(model.mu[j] + model.mad[j] * 2, vector[j]);
    }
    const max = Math.max(...vals, 1) * 1.08;
    const Y = (v) => p.bottom - (Math.max(0, v) / max) * (p.bottom - p.top);
    ctx.fillStyle = '#ffffff55';
    ctx.font = '10px ui-sans-serif, system-ui';
    ctx.fillText(p.label, 6, (p.top + p.bottom) / 2 + 3);
    ctx.fillText(`${Math.round(max)}ms`, 6, p.top + 8);

    // faixa do seu normal
    ctx.beginPath();
    for (let i = 0; i < p.count; i++) { const j = p.idx(i); ctx.lineTo(X(p.xs(i)), Y(model.mu[j] + model.mad[j] * 1.2)); }
    for (let i = p.count - 1; i >= 0; i--) { const j = p.idx(i); ctx.lineTo(X(p.xs(i)), Y(model.mu[j] - model.mad[j] * 1.2)); }
    ctx.closePath();
    ctx.fillStyle = 'rgba(52,211,153,.16)';
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < p.count; i++) { const j = p.idx(i); ctx.lineTo(X(p.xs(i)), Y(model.mu[j])); }
    ctx.strokeStyle = 'rgba(52,211,153,.6)';
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // tentativa
    ctx.beginPath();
    for (let i = 0; i < p.count; i++) ctx.lineTo(X(p.xs(i)), Y(vector[p.idx(i)]));
    ctx.strokeStyle = '#f1edf9';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.lineWidth = 1;
    for (let i = 0; i < p.count; i++) {
      const j = p.idx(i);
      const dev = Math.abs(vector[j] - model.mu[j]) / model.mad[j];
      ctx.fillStyle = dev > 2.2 ? '#f43f5e' : dev > 1.2 ? '#f59e0b' : '#34d399';
      ctx.beginPath();
      ctx.arc(X(p.xs(i)), Y(vector[j]), 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#ffffff99';
  ctx.font = '600 12px ui-monospace, monospace';
  ctx.textAlign = 'center';
  chars.forEach((c, i) => ctx.fillText(c, X(i), h - 9));
  ctx.textAlign = 'left';
}

// ---------- Campo de digitação ----------
class TypingField {
  constructor(root, { canvas, lanes = () => [], onComplete }) {
    this.root = root;
    this.input = root.querySelector('.type-input');
    this.ghost = root.querySelector('.phrase-ghost');
    this.hint = root.querySelector('.hint');
    this.defaultHint = this.hint.textContent;
    this.canvas = canvas;
    this.lanes = lanes;
    this.onComplete = onComplete;
    this.raf = null;

    this.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') e.preventDefault();
      this.rec.keydown(e);
    });
    this.input.addEventListener('keyup', (e) => { e.preventDefault(); this.rec.keyup(e); });
    this.input.addEventListener('focus', () => this.render());
    this.input.addEventListener('blur', () => this.render());
    root.addEventListener('click', () => this.input.focus());
    this.setPhrase(state.phrase);
  }

  setPhrase(phrase) {
    this.phrase = phrase;
    this.rec = new KeystrokeRecorder(phrase, {
      onKey: () => { this.render(); this.animate(); },
      onInvalid: (reason) => this.fail(reason),
      onComplete: (keys) => this.complete(keys),
    });
    this.render();
  }

  render() {
    const typed = this.rec.keys;
    const chars = [...this.phrase];
    const focused = document.activeElement === this.input;
    let html = '';
    chars.forEach((c, i) => {
      const k = typed[i];
      const ch = c === ' ' ? ' ' : c.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const cursor = focused && i === typed.length ? ' cursor' : '';
      if (!k) html += `<span class="${cursor.trim()}">${ch}</span>`;
      else html += `<span class="${k.key === c ? 'done' : 'bad'}">${k.key === ' ' ? ' ' : k.key.replace(/</g, '&lt;')}</span>`;
    });
    if (focused && typed.length >= chars.length) html += '<span class="cursor"> </span>';
    this.ghost.innerHTML = html;
    this.drawLive();
  }

  drawLive() {
    if (!this.canvas) return;
    const live = this.rec.keys.map((k, i) => ({ ...k, bad: k.key !== [...this.phrase][i] }));
    drawRhythm(this.canvas, this.lanes(), { live });
  }

  animate() {
    cancelAnimationFrame(this.raf);
    const loop = () => {
      this.drawLive();
      if (this.rec.pending.size) this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  fail(reason) {
    this.hint.textContent = `✋ ${reason}`;
    this.hint.classList.add('err');
    this.root.classList.add('shake');
    setTimeout(() => {
      this.root.classList.remove('shake');
      this.hint.classList.remove('err');
      this.hint.textContent = this.defaultHint;
      this.rec.reset();
      this.render();
    }, 1100);
  }

  complete(keys) {
    this.root.classList.add('ok');
    setTimeout(() => {
      this.root.classList.remove('ok');
      this.rec.reset();
      this.render();
    }, 450);
    this.onComplete(keys);
  }
}

// ---------- Etapa 1: cadastro ----------
const enrollCanvas = $('#enroll-canvas');
const enrollField = new TypingField($('#enroll-typing'), {
  canvas: enrollCanvas,
  lanes: () => state.samples.map((s) => s.keys),
  onComplete: (keys) => {
    const f = extractFeatures(keys);
    if (!f) return;
    state.samples.push({ keys, vector: f.vector });
    updateEnroll();
    if (state.samples.length >= ENROLL) finishEnrollment();
    else enrollField.hint.textContent = `Boa! Mais ${ENROLL - state.samples.length}. Digite de novo do mesmo jeito natural.`;
  },
});

function updateEnroll() {
  $('#dots').innerHTML = Array.from({ length: ENROLL }, (_, i) => `<i class="${i < state.samples.length ? 'on' : ''}"></i>`).join('');
  $('#samples-label').textContent = `${Math.min(state.samples.length, ENROLL)} de ${ENROLL} amostras`;
  $('#undo-sample').disabled = !state.samples.length || !!state.model;
  drawRhythm(enrollCanvas, state.samples.map((s) => s.keys));
}

function finishEnrollment() {
  state.model = train(state.samples.map((s) => s.vector));
  save();
  unlockSteps();
  toast('🧠 Modelo treinado! Agora teste se ele te reconhece.');
  setTimeout(() => goto(2), 700);
}

$('#undo-sample').addEventListener('click', () => { state.samples.pop(); updateEnroll(); });

$('#phrase').addEventListener('change', (e) => {
  const p = e.target.value.trim();
  if ([...p].length < 8) { toast('Use pelo menos 8 caracteres'); e.target.value = state.phrase; return; }
  if (p === state.phrase) return;
  if (state.samples.length && !confirm('Trocar a frase apaga o ritmo cadastrado. Continuar?')) { e.target.value = state.phrase; return; }
  resetAll(p);
});

function resetAll(phrase = state.phrase) {
  Object.assign(state, { phrase, samples: [], model: null, lastAttempt: null, score: { meOk: 0, meNo: 0, otherOk: 0, otherNo: 0 } });
  $('#phrase').value = phrase;
  enrollField.setPhrase(phrase);
  verifyField.setPhrase(phrase);
  $('#result').hidden = true;
  updateEnroll();
  updateScoreboard();
  unlockSteps();
  save();
  goto(1);
}

// ---------- Etapa 2: verificação ----------
const verifyField = new TypingField($('#verify-typing'), {
  canvas: null,
  onComplete: (keys) => {
    const f = extractFeatures(keys);
    if (!f || !state.model) return;
    const strict = Number($('#strictness').value);
    const r = verify(state.model, f.vector, strict);
    state.lastAttempt = { keys, vector: f.vector };
    showResult(r, f.vector);
    const k = `${state.who === 'me' ? 'me' : 'other'}${r.accepted ? 'Ok' : 'No'}`;
    state.score[k]++;
    updateScoreboard();
    if (r.accepted && state.who === 'me' && $('#learn').checked) {
      state.model = { ...adapt(state.model, f.vector), threshold: state.model.threshold };
      save();
    }
  },
});

document.querySelectorAll('[data-who]').forEach((b) => b.addEventListener('click', () => {
  state.who = b.dataset.who;
  document.querySelectorAll('[data-who]').forEach((x) => x.classList.toggle('active', x === b));
  verifyField.hint.textContent = state.who === 'me'
    ? 'Digite a frase para o Ritmo dizer se é você.'
    : 'Vez do impostor: digite a frase tentando imitar o dono. 🕵️';
  verifyField.defaultHint = verifyField.hint.textContent;
  verifyField.input.focus();
}));

function describe(model, vector, phrase) {
  const chars = [...phrase].map((c) => (c === ' ' ? 'espaço' : `"${c}"`));
  const n = chars.length;
  // Explica só pressões (H) e pausas (DD): as medidas UD repetem as mesmas pausas.
  const devs = featureDeviations(model, vector)
    .map((d, j) => ({ d, j }))
    .filter(({ j }) => j < 2 * n - 1 && model.mu[j] > 15)
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    .slice(0, 2)
    .filter((x) => Math.abs(x.d) > 1.5);
  if (!devs.length) return 'Todas as pressões e pausas ficaram dentro do seu padrão.';
  const fmt = (x) => x.toFixed(1).replace('.', ',');
  return 'O que mais chamou atenção: ' + devs.map(({ j }) => {
    const ratio = vector[j] / model.mu[j];
    const longer = ratio >= 1;
    const how = longer ? `${fmt(ratio)}× mais longa` : `${fmt(1 / Math.max(ratio, 0.05))}× mais curta`;
    if (j < n) return `a pressão em <b>${chars[j]}</b> foi ${how} que o seu normal`;
    const i = j - n;
    return `a pausa entre <b>${chars[i]}</b> e <b>${chars[i + 1]}</b> foi ${how}`;
  }).join('; ') + '.';
}

function showResult(r, vector) {
  $('#result').hidden = false;
  const v = $('#verdict');
  v.className = `verdict ${r.accepted ? 'yes' : 'no'}`;
  const pct = Math.round(r.confidence * 100);
  v.innerHTML = r.accepted
    ? `✅ É você! <small>distância ${r.score.toFixed(2)} · limite ${r.threshold.toFixed(2)} · semelhança ${pct}%</small>`
    : `🚫 Não parece você <small>distância ${r.score.toFixed(2)} · limite ${r.threshold.toFixed(2)} · semelhança ${pct}%</small>`;
  const scaleMax = Math.max(r.threshold * 2, r.score * 1.05);
  $('.gauge-ok').style.width = `${(r.threshold / scaleMax) * 100}%`;
  $('#gauge-marker').style.left = '0%';
  requestAnimationFrame(() => { $('#gauge-marker').style.left = `${Math.min(100, (r.score / scaleMax) * 100)}%`; });
  $('#explain').innerHTML = describe(state.model, vector, state.phrase);
  drawComparison($('#compare-canvas'), state.model, vector, state.phrase);
}

function updateScoreboard() {
  $('#s-me-ok').textContent = state.score.meOk;
  $('#s-me-no').textContent = state.score.meNo;
  $('#s-other-no').textContent = state.score.otherNo;
  $('#s-other-ok').textContent = state.score.otherOk;
}

$('#strictness').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  $('#strictness-out').textContent = v === 1 ? 'padrão' : v < 1 ? 'mais rígido' : 'mais tolerante';
});

$('#play-attempt').addEventListener('click', () => state.lastAttempt && playRhythm(state.lastAttempt.keys));
$('#play-mine').addEventListener('click', () => state.model && playRhythm(keysFromModel(state.model, state.phrase)));

// ---------- Etapa 3: arte ----------
function renderArt() {
  if (!state.model) return;
  const canvas = $('#art');
  drawFingerprint(canvas.getContext('2d'), state.model, state.phrase, { size: canvas.width });
  const s = rhythmStats(state.model);
  const items = [
    [`${Math.round(s.cpm)}`, 'toques por minuto'],
    [`${Math.round(s.meanHold)} ms`, 'segurando cada tecla'],
    [`${Math.round(s.meanFlight)} ms`, 'entre uma tecla e outra'],
    [`${Math.round(s.consistency * 100)}%`, 'consistência'],
    [`${s.overlaps}`, 'sobreposições (aperta antes de soltar)'],
    [`${(s.totalMs / 1000).toFixed(2).replace('.', ',')} s`, 'para digitar a frase'],
  ];
  $('#stats').innerHTML = items.map(([v, l]) => `<div><strong>${v}</strong><span>${l}</span></div>`).join('');
}

$('#download-art').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = $('#art').toDataURL('image/png');
  a.download = 'meu-ritmo.png';
  a.click();
});
$('#play-art').addEventListener('click', () => state.model && playRhythm(keysFromModel(state.model, state.phrase)));
$('#forget').addEventListener('click', () => {
  if (confirm('Apagar seu ritmo e começar de novo?')) { resetAll(state.phrase); toast('Ritmo apagado 🗑️'); }
});

// ---------- Navegação ----------
function goto(step) {
  document.querySelectorAll('.step').forEach((b) => b.classList.toggle('active', Number(b.dataset.step) === step));
  document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = Number(p.dataset.panel) !== step; });
  if (step === 1) { updateEnroll(); enrollField.input.focus(); }
  if (step === 2) verifyField.input.focus();
  if (step === 3) renderArt();
}

function unlockSteps() {
  const ready = !!state.model;
  document.querySelectorAll('.step').forEach((b) => {
    const n = Number(b.dataset.step);
    if (n > 1) b.disabled = !ready;
    if (n === 1) b.classList.toggle('done', ready);
  });
}

document.querySelectorAll('.step').forEach((b) => b.addEventListener('click', () => goto(Number(b.dataset.step))));
window.addEventListener('resize', () => updateEnroll());

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- Início ----------
load();
$('#phrase').value = state.phrase;
enrollField.setPhrase(state.phrase);
verifyField.setPhrase(state.phrase);
updateEnroll();
unlockSteps();
goto(state.model ? 2 : 1);

window.ritmo = { state, goto };
