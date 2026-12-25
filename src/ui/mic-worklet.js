// Hands the microphone to the page in blocks of 512 samples (32 ms at 16 kHz).
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.block = new Float32Array(512); this.at = 0; }
  process(inputs) {
    const x = inputs[0][0];
    if (x) for (let i = 0; i < x.length; i++) { this.block[this.at++] = x[i]; if (this.at === 512) { this.port.postMessage(this.block); this.block = new Float32Array(512); this.at = 0; } }
    return true;
  }
}
registerProcessor('mic', Mic);
