import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFeatures, featureLabels, train, score, verify, calibrate, adapt,
  equalErrorRate, rhythmStats, modelHash, featureDeviations, CLIP,
} from '../src/biometrics.js';
import { makeTypist, typeOnce, rng } from '../scripts/typists.js';
import { benchmark } from '../scripts/benchmark.js';

const keys = (spec) => spec.map(([key, down, up]) => ({ key, down, up }));

describe('extração de features', () => {
  test('hold, down-down e up-down (inclusive negativo no rollover)', () => {
    const f = extractFeatures(keys([['a', 0, 100], ['b', 150, 230], ['c', 210, 300]]));
    assert.deepEqual(f.H, [100, 80, 90]);
    assert.deepEqual(f.DD, [150, 60]);
    assert.deepEqual(f.UD, [50, -20]); // "c" apertado antes de soltar "b"
    assert.equal(f.vector.length, 3 * 3 - 2);
  });

  test('rejeita sequências inválidas', () => {
    assert.equal(extractFeatures(keys([['a', 0, 100]])), null);
    assert.equal(extractFeatures(keys([['a', 0, 100], ['b', 200, 150]])), null);
  });

  test('rótulos legíveis para cada medida', () => {
    const l = featureLabels('ab c');
    assert.equal(l.length, 3 * 4 - 2);
    assert.equal(l[0], 'H a');
    assert.equal(l[4], 'DD a→b');
    assert.ok(l.includes('UD b→␣'));
  });
});

describe('modelo', () => {
  const samples = [[100, 200, 50], [110, 190, 60], [90, 210, 40], [105, 205, 55]];

  test('exige pelo menos 3 amostras do mesmo tamanho', () => {
    assert.throws(() => train(samples.slice(0, 2)), /3 amostras/);
    assert.throws(() => train([[1, 2], [1, 2], [1]]), /tamanhos diferentes/);
  });

  test('média e desvio absoluto médio, com piso', () => {
    const m = train(samples);
    assert.deepEqual(m.mu, [101.25, 201.25, 51.25]);
    assert.ok(m.mad.every((d) => d >= 8));
  });

  test('distância zero para a média e teto por feature', () => {
    const m = train(samples);
    assert.equal(score(m, m.mu), 0);
    const huge = score(m, [1e6, 1e6, 1e6]);
    assert.equal(huge, CLIP, 'cada feature contribui no máximo CLIP');
  });

  test('desvios assinalados indicam a direção', () => {
    const m = train(samples);
    const d = featureDeviations(m, [m.mu[0] + 2 * m.mad[0], m.mu[1], m.mu[2] - m.mad[2]]);
    assert.ok(Math.abs(d[0] - 2) < 1e-9);
    assert.equal(d[1], 0);
    assert.ok(Math.abs(d[2] + 1) < 1e-9);
  });

  test('limiar calibrado é positivo e o rigor o escala', () => {
    const m = train(samples);
    assert.ok(m.threshold > 0);
    assert.ok(Math.abs(verify(m, m.mu, 1.2).threshold - m.threshold * 1.2) < 1e-9);
    assert.ok(calibrate(samples, { k: 2 }) > calibrate(samples, { k: 1 }));
  });

  test('adapt move o modelo em direção à nova amostra', () => {
    const m = train(samples);
    const v = m.mu.map((x) => x + 40);
    const a = adapt(m, v, 0.5);
    assert.ok(a.mu.every((x, j) => x > m.mu[j] && x < v[j]));
    assert.equal(a.n, m.n + 1);
  });
});

describe('EER', () => {
  test('separação perfeita = 0%, distribuições iguais ≈ 50%', () => {
    assert.equal(equalErrorRate([0.1, 0.2, 0.3], [1, 2, 3]).eer, 0);
    const same = Array.from({ length: 100 }, (_, i) => i);
    assert.ok(Math.abs(equalErrorRate(same, same).eer - 0.5) < 0.05);
  });
});

describe('estatísticas e arte', () => {
  test('ritmo e hash determinístico', () => {
    const p = makeTypist('jabuti voa alto', 1);
    const r = rng(2);
    const m = train(Array.from({ length: 6 }, () => extractFeatures(typeOnce(p, r)).vector));
    const s = rhythmStats(m);
    assert.equal(s.n, 15);
    assert.ok(s.cpm > 50 && s.cpm < 2000);
    assert.ok(s.consistency > 0 && s.consistency < 1);
    assert.equal(modelHash(m), modelHash({ ...m }));
    const other = train(Array.from({ length: 6 }, () => extractFeatures(typeOnce(makeTypist('jabuti voa alto', 99), r)).vector));
    assert.notEqual(modelHash(m), modelHash(other), 'pessoas diferentes, impressões diferentes');
  });
});

describe('precisão com 40 digitadores simulados', () => {
  const r = benchmark({ enroll: 6 });

  test('taxa de erro igual (EER) abaixo de 8%', () => {
    assert.ok(r.eer < 0.08, `EER = ${(r.eer * 100).toFixed(1)}%`);
  });

  test('limiar automático: aceita menos de 10% dos impostores', () => {
    assert.ok(r.far < 0.1, `FAR = ${(r.far * 100).toFixed(1)}%`);
  });

  test('limiar automático: rejeita o dono menos de 12% das vezes', () => {
    assert.ok(r.frr < 0.12, `FRR = ${(r.frr * 100).toFixed(1)}%`);
  });

  test('impostores que imitam a velocidade são mais difíceis, mas a maioria é barrada', () => {
    assert.ok(r.farImitators < 0.3, `imitadores aceitos = ${(r.farImitators * 100).toFixed(1)}%`);
  });
});
