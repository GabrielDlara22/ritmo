// Grava os tempos exatos de cada tecla enquanto a pessoa digita a frase.
// Lida com casos reais: apertar a próxima tecla antes de soltar a anterior (rollover),
// tecla segurada (auto-repetição), Shift para maiúsculas e correções com Backspace.

const IGNORED = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'Dead', 'AltGraph']);

export class KeystrokeRecorder {
  constructor(phrase, { onKey, onComplete, onInvalid, autoFinish = true } = {}) {
    this.phrase = [...phrase];
    this.autoFinish = autoFinish;
    this.cb = { onKey, onComplete, onInvalid };
    this.reset();
  }

  reset() {
    this.keys = [];
    this.pending = new Map(); // code -> índice em keys aguardando keyup
    this.invalid = null;
  }

  get typed() { return this.keys.map((k) => k.key).join(''); }

  keydown({ key, code, timeStamp, repeat }) {
    if (repeat || IGNORED.has(key)) return;
    if (key === 'Enter') { if (this.keys.length) this.finish(); return; }
    if (key === 'Backspace' || key === 'Delete' || key.startsWith('Arrow')) {
      this.markInvalid('Correções mudam o ritmo: digite a frase inteira de novo, sem apagar');
      return;
    }
    if (key === 'Unidentified' || key === 'Process') {
      this.markInvalid('Seu teclado não informa as teclas (comum em teclados virtuais de celular). Use um teclado físico.');
      return;
    }
    if (key.length !== 1 && [...key].length !== 1) return; // outras teclas especiais
    const idx = this.keys.length;
    const expected = this.phrase[idx];
    this.keys.push({ key, code, down: timeStamp, up: null });
    this.pending.set(code || key, idx);
    if (expected === undefined || key !== expected) {
      this.markInvalid(expected === undefined ? 'Você digitou além da frase' : `Esperava "${expected}" mas veio "${key}"`);
    }
    this.cb.onKey?.({ index: idx, key, down: timeStamp, valid: !this.invalid });
  }

  keyup({ key, code, timeStamp }) {
    const id = code || key;
    const idx = this.pending.get(id);
    if (idx === undefined) return;
    this.pending.delete(id);
    this.keys[idx].up = timeStamp;
    this.cb.onKey?.({ index: idx, key: this.keys[idx].key, up: timeStamp, valid: !this.invalid });
    if (this.keys.length === this.phrase.length && this.pending.size === 0 && !this.invalid && this.autoFinish) this.finish();
  }

  markInvalid(reason) {
    if (this.invalid) return;
    this.invalid = reason;
    this.cb.onInvalid?.(reason);
  }

  finish() {
    if (this.invalid) return;
    if (this.keys.length !== this.phrase.length) {
      this.markInvalid(this.keys.length < this.phrase.length ? 'A frase ficou incompleta' : 'Você digitou além da frase');
      return;
    }
    // Se alguma tecla ainda não foi solta (Enter muito rápido), usa o tempo médio de pressão
    const holds = this.keys.filter((k) => k.up !== null).map((k) => k.up - k.down);
    const avgHold = holds.length ? holds.reduce((a, b) => a + b, 0) / holds.length : 100;
    const keys = this.keys.map((k) => ({ ...k, up: k.up ?? k.down + avgHold }));
    this.cb.onComplete?.(keys);
  }
}
