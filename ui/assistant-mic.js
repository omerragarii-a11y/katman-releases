class AssistantMicrophone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = Math.round(sampleRate * 0.032);
    this.samples = new Float32Array(this.size);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    let cursor = 0;
    while (cursor < input.length) {
      const count = Math.min(input.length - cursor, this.size - this.offset);
      this.samples.set(input.subarray(cursor, cursor + count), this.offset);
      cursor += count;
      this.offset += count;
      if (this.offset === this.size) {
        this.port.postMessage(this.samples, [this.samples.buffer]);
        this.samples = new Float32Array(this.size);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('assistant-microphone', AssistantMicrophone);
