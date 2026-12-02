// Biometria por dinâmica de digitação (keystroke dynamics).
//
// Para uma frase de n caracteres, extraímos 3n − 2 medidas de tempo (em ms):
//   H   (hold)     quanto tempo cada tecla fica pressionada           → n medidas
//   DD  (down-down) intervalo entre apertar uma tecla e apertar a próxima → n − 1
//   UD  (up-down)   intervalo entre soltar uma tecla e apertar a próxima  → n − 1 (pode ser negativo!)
//
// O detector é o "Manhattan escalonado", um dos melhores do benchmark clássico de
// Killourhy & Maxion (CMU, 2009): distância média, feature a feature, dividida pelo desvio absoluto médio.
// Melhoria: cada feature contribui no máximo CLIP desvios, então uma hesitação isolada
// não derruba o dono. Nos testes com digitadores simulados isso reduziu o EER de ~10% para ~5,5%.

export const CLIP = 3;

/**
 * Converte uma lista de teclas { key, down, up } em vetor de features.
 * Retorna null se a sequência for inválida.
 */
export function extractFeatures(keys) {
  if (!keys || keys.length < 2) return null;
  if (keys.some((k) => !(k.up >= k.down))) return null;
  const H = keys.map((k) => k.up - k.down);
  const DD = [], UD = [];
  for (let i = 0; i < keys.length - 1; i++) {
    DD.push(keys[i + 1].down - keys[i].down);
    UD.push(keys[i + 1].down - keys[i].up);
  }
  return { H, DD, UD, vector: [...H, ...DD, ...UD] };
}

export function featureLabels(phrase) {
  const chars = [...phrase].map((c) => (c === ' ' ? '␣' : c));
  return [
    ...chars.map((c) => `H ${c}`),
    ...chars.slice(0, -1).map((c, i) => `DD ${c}→${chars[i + 1]}`),
    ...chars.slice(0, -1).map((c, i) => `UD ${c}→${chars[i + 1]}`),
  ];
}

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

/** Cria o modelo (template) a partir das amostras de cadastro. */
export function train(samples, { minSpread = 8 } = {}) {
  if (samples.length < 3) throw new Error('São necessárias pelo menos 3 amostras');
  const d = samples[0].length;
  if (samples.some((s) => s.length !== d)) throw new Error('Amostras com tamanhos diferentes');
  const mu = [], mad = [];
  for (let j = 0; j < d; j++) {
    const col = samples.map((s) => s[j]);
    const m = mean(col);
    mu.push(m);
    // desvio absoluto médio, com piso para não dividir por ~0 quando a pessoa é muito consistente
    mad.push(Math.max(minSpread, mean(col.map((x) => Math.abs(x - m)))));
  }
  const model = { mu, mad, n: samples.length, dims: d };
  model.threshold = calibrate(samples, { minSpread });
  return model;
}

/** Distância Manhattan escalonada: ~1 é típico do próprio usuário, valores altos indicam outra pessoa. */
export function score(model, vector) {
  if (vector.length !== model.dims) throw new Error('Vetor incompatível com o modelo');
  let s = 0;
  for (let j = 0; j < vector.length; j++) s += Math.min(CLIP, Math.abs(vector[j] - model.mu[j]) / model.mad[j]);
  return s / vector.length;
}

/** Contribuição de cada feature para a distância (para explicar a decisão). */
export function featureDeviations(model, vector) {
  return vector.map((v, j) => (v - model.mu[j]) / model.mad[j]);
}

/**
 * Limiar calibrado por validação cruzada "deixe um de fora": treina com n−1 amostras
 * e mede a distância da que ficou de fora. O limiar é um múltiplo da distância média.
 * k = 1,15 equilibra os erros (ver scripts/benchmark.js).
 */
export function calibrate(samples, { minSpread = 8, k = 1.15, floor = 0.35 } = {}) {
  const scores = samples.map((s, i) => {
    const rest = samples.filter((_, idx) => idx !== i);
    const d = s.length;
    let sc = 0;
    for (let j = 0; j < d; j++) {
      const col = rest.map((r) => r[j]);
      const m = mean(col);
      const mad = Math.max(minSpread, mean(col.map((x) => Math.abs(x - m))));
      sc += Math.min(CLIP, Math.abs(s[j] - m) / mad);
    }
    return sc / d;
  });
  return Math.max(floor, k * mean(scores));
}

/** Decisão final, com o nível de rigor ajustável (1 = padrão; < 1 mais rígido; > 1 mais tolerante). */
export function verify(model, vector, strictness = 1) {
  const s = score(model, vector);
  const threshold = model.threshold * strictness;
  return { score: s, threshold, accepted: s <= threshold, confidence: Math.max(0, Math.min(1, 1 - s / (2 * threshold))) };
}

/** Atualiza o modelo com uma nova tentativa aceita (o modelo "aprende" com o tempo). */
export function adapt(model, vector, rate = 0.15) {
  const mu = model.mu.map((m, j) => m + rate * (vector[j] - m));
  const mad = model.mad.map((d, j) => Math.max(8, d + rate * (Math.abs(vector[j] - model.mu[j]) - d)));
  return { ...model, mu, mad, n: model.n + 1 };
}

/**
 * Taxa de erro igual (EER): o ponto em que aceitar impostores (FAR)
 * e rejeitar o dono (FRR) acontecem na mesma proporção. Quanto menor, melhor.
 */
export function equalErrorRate(genuine, impostor) {
  const all = [...new Set([...genuine, ...impostor])].sort((a, b) => a - b);
  let best = { eer: 1, threshold: 0, gap: Infinity };
  for (const t of all) {
    const frr = genuine.filter((s) => s > t).length / genuine.length;
    const far = impostor.filter((s) => s <= t).length / impostor.length;
    const gap = Math.abs(far - frr);
    if (gap < best.gap) best = { eer: (far + frr) / 2, threshold: t, gap, far, frr };
  }
  return best;
}

/** Estatísticas de ritmo, para mostrar e para gerar a arte. */
export function rhythmStats(model) {
  const n = (model.dims + 2) / 3;
  const H = model.mu.slice(0, n);
  const DD = model.mu.slice(n, 2 * n - 1);
  const UD = model.mu.slice(2 * n - 1);
  const total = DD.reduce((a, b) => a + b, 0) + H[H.length - 1];
  const cpm = (n / total) * 60000;
  const overlaps = UD.filter((x) => x < 0).length; // teclas que você aperta antes de soltar a anterior
  const consistency = 1 / (1 + mean(model.mad) / 40);
  return { n, H, DD, UD, totalMs: total, cpm, wpm: cpm / 5, overlaps, meanHold: mean(H), meanFlight: mean(DD), consistency };
}

/** Hash determinístico (para a arte ser sempre a mesma para o mesmo modelo). */
export function modelHash(model) {
  let h = 2166136261;
  for (const v of model.mu) {
    h ^= Math.round(v);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
