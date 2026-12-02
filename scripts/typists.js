// Simulador de pessoas digitando: cada "digitador" tem um ritmo próprio e variações naturais.
// Usado nos testes para medir a precisão do detector sem precisar de voluntários.

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909), (s >>>= 0) / 4294967296));
}

export function normal(rand) {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Cria um digitador com um ritmo característico para uma frase. */
export function makeTypist(phrase, seed) {
  const rand = rng(seed);
  const n = [...phrase].length;
  const speed = 0.65 + rand() * 0.9;               // pessoas rápidas e lentas
  const holdBase = 70 + rand() * 70;                // segura teclas por mais ou menos tempo
  const hold = Array.from({ length: n }, () => holdBase * (0.75 + rand() * 0.5));
  const flight = Array.from({ length: n - 1 }, () => (90 + rand() * 260) * speed); // dígrafos fáceis e difíceis
  const jitter = 0.12 + rand() * 0.16;              // consistência da pessoa (12% a 28% de variação)
  return { phrase, hold, flight, jitter, seed };
}

/** Uma tentativa de digitar a frase: retorna [{ key, down, up }]. */
export function typeOnce(typist, rand) {
  const chars = [...typist.phrase];
  const day = 1 + normal(rand) * 0.05; // dias mais lentos ou mais rápidos
  let t = 1000 + rand() * 500;
  return chars.map((key, i) => {
    const h = Math.max(25, typist.hold[i] * day * (1 + normal(rand) * typist.jitter) + normal(rand) * 6);
    const k = { key, down: t, up: t + h };
    if (i < chars.length - 1) {
      let f = typist.flight[i] * day * (1 + normal(rand) * typist.jitter) + normal(rand) * 10;
      if (rand() < 0.05) f += 150 + rand() * 350; // hesitação ocasional
      t += Math.max(20, f);
    }
    return k;
  });
}

/** Impostor que imita a velocidade geral da vítima (mas não o ritmo de cada par de teclas). */
export function makeImitator(target, seed) {
  const me = makeTypist(target.phrase, seed);
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const kf = avg(target.flight) / avg(me.flight);
  const kh = avg(target.hold) / avg(me.hold);
  return { ...me, flight: me.flight.map((f) => f * kf), hold: me.hold.map((h) => h * kh) };
}
