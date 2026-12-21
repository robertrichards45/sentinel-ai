class AliceInputProcessor extends AudioWorkletProcessor {
  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (!input) return true;
    if (output) output.set(input);
    const frame = input.slice();
    this.port.postMessage(frame.buffer, [frame.buffer]);
    return true;
  }
}
registerProcessor('alice-input', AliceInputProcessor);
