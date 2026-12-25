// Convertit le micro en PCM 16 bits mono à 16 kHz, envoyé par paquets de 100 ms.
class PcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.ratio = sampleRate / this.targetRate;
    this.step = 0;
    this.acc = 0;
    this.count = 0;
    this.chunk = new Int16Array(this.targetRate / 10);
    this.len = 0;
    this.peak = 0;
    this.muted = false;
    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'mute') this.muted = e.data.value;
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const ch = input[0];
    for (let i = 0; i < ch.length; i++) {
      this.acc += ch[i];
      this.count++;
      this.step += 1;
      if (this.step >= this.ratio) {
        this.step -= this.ratio;
        let s = this.muted ? 0 : this.acc / this.count;
        this.acc = 0;
        this.count = 0;
        s = Math.max(-1, Math.min(1, s));
        const abs = s < 0 ? -s : s;
        if (abs > this.peak) this.peak = abs;
        this.chunk[this.len++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        if (this.len === this.chunk.length) {
          const out = this.chunk;
          this.port.postMessage({ pcm: out.buffer, peak: this.peak }, [out.buffer]);
          this.chunk = new Int16Array(this.targetRate / 10);
          this.len = 0;
          this.peak = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('pcm-processor', PcmProcessor);
