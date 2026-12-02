import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { KeystrokeRecorder } from '../src/capture.js';

function run(phrase, events, opts = {}) {
  const out = { complete: null, invalid: null, keys: 0 };
  const rec = new KeystrokeRecorder(phrase, {
    onComplete: (k) => { out.complete = k; },
    onInvalid: (r) => { out.invalid = r; },
    onKey: () => { out.keys++; },
    ...opts,
  });
  for (const [type, key, t, extra = {}] of events) {
    const e = { key, code: extra.code ?? `Key${key.toUpperCase()}`, timeStamp: t, repeat: !!extra.repeat };
    rec[type](e);
  }
  return { ...out, rec };
}

describe('gravação de teclas', () => {
  test('sequência simples termina sozinha ao soltar a última tecla', () => {
    const r = run('abc', [['keydown', 'a', 0], ['keyup', 'a', 90], ['keydown', 'b', 150], ['keyup', 'b', 230], ['keydown', 'c', 300], ['keyup', 'c', 380]]);
    assert.equal(r.invalid, null);
    assert.deepEqual(r.complete.map((k) => [k.key, k.down, k.up]), [['a', 0, 90], ['b', 150, 230], ['c', 300, 380]]);
  });

  test('rollover: aperta a próxima antes de soltar a anterior', () => {
    const r = run('ab', [['keydown', 'a', 0], ['keydown', 'b', 60], ['keyup', 'a', 100], ['keyup', 'b', 150]]);
    assert.deepEqual(r.complete.map((k) => [k.down, k.up]), [[0, 100], [60, 150]]);
  });

  test('Shift é ignorado e maiúsculas funcionam', () => {
    const r = run('Ab', [
      ['keydown', 'Shift', 0, { code: 'ShiftLeft' }], ['keydown', 'A', 20, { code: 'KeyA' }], ['keyup', 'A', 90, { code: 'KeyA' }],
      ['keyup', 'Shift', 100, { code: 'ShiftLeft' }], ['keydown', 'b', 200], ['keyup', 'b', 260],
    ]);
    assert.equal(r.invalid, null);
    assert.equal(r.complete.map((k) => k.key).join(''), 'Ab');
  });

  test('auto-repetição de tecla segurada é ignorada', () => {
    const r = run('ab', [['keydown', 'a', 0], ['keydown', 'a', 40, { repeat: true }], ['keyup', 'a', 300], ['keydown', 'b', 350], ['keyup', 'b', 400]]);
    assert.equal(r.complete.length, 2);
    assert.equal(r.complete[0].up, 300);
  });

  test('espaço funciona como tecla', () => {
    const r = run('a b', [['keydown', 'a', 0], ['keyup', 'a', 50], ['keydown', ' ', 100, { code: 'Space' }], ['keyup', ' ', 150, { code: 'Space' }], ['keydown', 'b', 200], ['keyup', 'b', 250]]);
    assert.equal(r.complete.length, 3);
  });

  test('tecla errada invalida a tentativa com mensagem clara', () => {
    const r = run('abc', [['keydown', 'a', 0], ['keyup', 'a', 50], ['keydown', 'x', 100]]);
    assert.match(r.invalid, /Esperava "b" mas veio "x"/);
    assert.equal(r.complete, null);
  });

  test('Backspace invalida (corrigir muda o ritmo)', () => {
    const r = run('abc', [['keydown', 'a', 0], ['keyup', 'a', 50], ['keydown', 'Backspace', 100, { code: 'Backspace' }]]);
    assert.match(r.invalid, /sem apagar/);
  });

  test('teclado virtual sem identificação de tecla é avisado', () => {
    const r = run('abc', [['keydown', 'Unidentified', 0, { code: '' }]]);
    assert.match(r.invalid, /teclado físico/);
  });

  test('Enter com a frase incompleta invalida; Enter sem nada é ignorado', () => {
    assert.equal(run('abc', [['keydown', 'Enter', 0, { code: 'Enter' }]]).invalid, null);
    const r = run('abc', [['keydown', 'a', 0], ['keyup', 'a', 50], ['keydown', 'Enter', 100, { code: 'Enter' }]]);
    assert.match(r.invalid, /incompleta/);
  });

  test('Enter antes de soltar a última tecla usa o tempo médio de pressão', () => {
    const r = run('ab', [['keydown', 'a', 0], ['keyup', 'a', 80], ['keydown', 'b', 150], ['keydown', 'Enter', 170, { code: 'Enter' }]], { autoFinish: false });
    assert.equal(r.complete[1].up, 150 + 80);
  });
});
