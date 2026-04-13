// public/tts-worklet-processor.js
class TTSPlayerWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    // 仅做顺序播放的块队列（Float32Array，单声道，已重采样到 ctx.sampleRate）
    this.queue = [];
    this.port.onmessage = (ev) => {
      const msg = ev.data || {};
      if (msg.type === 'push') {
        // 主线程发送的是 ArrayBuffer（Transferable），这里零拷贝包一层视图
        const f32 = new Float32Array(msg.payload);
        if (f32.length) this.queue.push(f32);
      } else if (msg.type === 'flush') {
        this.queue.length = 0;
      }
    };
  }

  process(inputs, outputs) {
    const out = outputs[0][0]; // mono
    const need = out.length;
    let pos = 0;

    while (pos < need && this.queue.length) {
      const head = this.queue[0];
      const take = Math.min(need - pos, head.length);
      out.set(head.subarray(0, take), pos);
      pos += take;

      if (take === head.length) {
        this.queue.shift();
      } else {
        this.queue[0] = head.subarray(take);
      }
    }

    // 不足的部分直接补零，不做淡入淡出（避免音色软化/高频被抹）
    if (pos < need) out.fill(0, pos);

    return true; // 继续拉取后续帧
  }
}

registerProcessor('tts-player-worklet', TTSPlayerWorklet);
