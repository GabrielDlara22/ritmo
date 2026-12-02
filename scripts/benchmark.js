#!/usr/bin/env node
// Mede a precisão do Ritmo com 40 digitadores simulados.  Uso: node scripts/benchmark.js
import { extractFeatures, train, score, verify, equalErrorRate, adapt } from '../src/biometrics.js';
import { makeTypist, makeImitator, typeOnce, rng } from './typists.js';

export function benchmark({ phrase = 'jabuti voa alto', people = 40, enroll = 6, strictness = 1 } = {}) {
  const typists = Array.from({ length: people }, (_, i) => makeTypist(phrase, 1000 + i * 7919));
  const gen = [], imp = [], mim = [];
  let rej = 0, tot = 0, accI = 0, totI = 0, accM = 0, totM = 0;
  typists.forEach((p, i) => {
    const r = rng(i + 77);
    const model = train(Array.from({ length: enroll }, () => extractFeatures(typeOnce(p, r)).vector));
    for (let k = 0; k < 20; k++) {
      const v = extractFeatures(typeOnce(p, r)).vector;
      gen.push(score(model, v)); tot++;
      if (!verify(model, v, strictness).accepted) rej++;
    }
    typists.forEach((q, j) => {
      if (j === i) return;
      const v = extractFeatures(typeOnce(q, rng(j * 31 + i))).vector;
      imp.push(score(model, v)); totI++;
      if (verify(model, v, strictness).accepted) accI++;
    });
    for (let k = 0; k < 10; k++) {
      const v = extractFeatures(typeOnce(makeImitator(p, 5000 + i * 13 + k), rng(k + i * 100))).vector;
      mim.push(score(model, v)); totM++;
      if (verify(model, v, strictness).accepted) accM++;
    }
  });
  return {
    eer: equalErrorRate(gen, imp).eer,
    eerImitators: equalErrorRate(gen, mim).eer,
    frr: rej / tot, far: accI / totI, farImitators: accM / totM,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  for (const enroll of [5, 8, 12]) {
    const r = benchmark({ enroll });
    console.log(`cadastro com ${String(enroll).padStart(2)} amostras → EER ${pct(r.eer)} (imitadores ${pct(r.eerImitators)}) | limiar automático: dono rejeitado ${pct(r.frr)}, impostor aceito ${pct(r.far)}, imitador aceito ${pct(r.farImitators)}`);
  }
}
