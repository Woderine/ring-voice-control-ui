// RingVoiceControlUI (fixed buttons + voice + robust BLE)
import React from "react";
import { motion } from "framer-motion";
import {
  ChevronUp, ChevronDown, ChevronLeft, ChevronRight,
  Mic, MicOff, RotateCw, RotateCcw, Music4, Pause, Square
} from "lucide-react";
import { Bluetooth, BluetoothConnected, Loader2, Settings, Wifi, WifiOff, Upload } from "lucide-react";

// ============ UI 尺寸与样式 ============
const ringSize = 320;
const centerSize = 120;
const dirBtn = 74;
const rotateBtn = 60;
const glass = "backdrop-blur-xl bg-white/10 border border-white/20 shadow-[0_10px_30px_rgba(0,0,0,0.25)]";
const press = { whileTap: { scale: 0.94 }, whileHover: { y: -1 } } as const;
const IconWrap: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex items-center justify-center text-white drop-shadow-sm">{children}</div>
);

// ---- 数值输入：可临时为空字符串，blur/Enter 时再提交 ----
const NumericField: React.FC<{
  value: number; onCommit: (v: number) => void;
  min?: number; max?: number; placeholder?: string;
}> = ({ value, onCommit, min = 0, max = 9999, placeholder }) => {
  const [text, setText] = React.useState<string>(String(value));
  const [dirty, setDirty] = React.useState(false);
  React.useEffect(() => { if (!dirty) setText(String(value)); }, [value, dirty]);
  const commit = () => {
    const n = Number(text);
    if (Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, Math.round(n))));
    else onCommit(value);
    setDirty(false);
  };
  return (
    <input
      type="text" inputMode="numeric" placeholder={placeholder}
      value={text}
      onChange={(e) => { setText(e.target.value); setDirty(true); }}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setText(String(value)); setDirty(false); } }}
      className="w-full max-w-36 rounded-md bg-white/10 px-2 py-1 text-sm outline-none ring-1 ring-white/20"
    />
  );
};

// ============ 小工具 ============
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const pad3 = (n: number) => clamp(Math.trunc(Math.abs(n)), 0, 999).toString().padStart(3, "0");

// 更稳的 BLE 写：优先使用 writeValueWithoutResponse，失败回退到 writeValue。
async function writeBLE(char: BluetoothRemoteGATTCharacteristic | null, text: string) {
  if (!char) return false;
  try {
    const data = encoder.encode(text);
    const anyChar: any = char as any;
    if (anyChar.writeValueWithoutResponse) {
      await anyChar.writeValueWithoutResponse(data);
    } else {
      await char.writeValue(data);
    }
    return true;
  } catch (e) {
    console.error("BLE write error:", e);
    return false;
  }
}

// 频率映射：freq 越高 → yyy 越小
function mapFreqToYYY(f: number, fmin: number, fmax: number, yyy_min: number, yyy_max: number, useLog = true) {
  const ff = clamp(f, Math.max(1e-3, fmin), Math.max(fmin + 1e-3, fmax));
  let t: number;
  if (useLog) {
    const lo = Math.log(fmin), hi = Math.log(fmax);
    t = (Math.log(ff) - lo) / (hi - lo);
  } else {
    t = (ff - fmin) / (fmax - fmin);
  }
  const yyy = yyy_max - t * (yyy_max - yyy_min);
  return clamp(Math.round(yyy), yyy_min, yyy_max);
}

// 简易幅度平滑
const smooth = (value: number, prev: number, k = 0.6) => prev * k + value * (1 - k);

// ============ 主组件 ============
export default function RingVoiceControlUI() {
  const env = import.meta.env as Record<string, string | undefined>;

  // ===== Layout positions =====
  const aLeft = (132 * Math.PI) / 180;
  const aRight = (48 * Math.PI) / 180;
  const rSide = ringSize / 2 + 40;

  // ===== BLE state =====
  const [bleStatus, setBleStatus] = React.useState<"disconnected" | "connecting" | "connected">("disconnected");
  const [bleTxChar, setBleTxChar] = React.useState<BluetoothRemoteGATTCharacteristic | null>(null);
  const [bleRxLog, setBleRxLog] = React.useState<string>("");

  // ===== Voice/ASR/TTS state =====
  type Conn = "disconnected" | "connecting" | "connected" | "error";
  const [asrConn, setAsrConn] = React.useState<Conn>("disconnected");
  const [, setTtsConn] = React.useState<Conn>("disconnected");
  const [micOn, setMicOn] = React.useState(false);
  const [level, setLevel] = React.useState(0);
  const [lastSTT, setLastSTT] = React.useState("");
  const [lastReply, setLastReply] = React.useState("");
  const [apiKey, setApiKey] = React.useState<string>(() => localStorage.getItem("RING_UI_LLM_API_KEY") || env.VITE_LLM_API_KEY || "");
  const [showSettings, setShowSettings] = React.useState(false);

  // ===== Config (ASR/TTS/LLM) =====
  const HOST = env.VITE_DEVICE_HOST || window.location.hostname || "localhost";
  const WS_PROTO = location.protocol === "https:" ? "wss" : "ws";
  const ASR_WS = env.VITE_ASR_WS || `${WS_PROTO}://${HOST}:27001/ws/transcribe`;
  const TTS_WS = env.VITE_TTS_WS || `${WS_PROTO}://${HOST}:28001/ws/tts`;
  const LLM_URL = env.VITE_LLM_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
  const LLM_MODEL = env.VITE_LLM_MODEL || "qwen-plus";
  const BLE_DEVICE_NAME = env.VITE_BLE_DEVICE_NAME || "Mag_Lev";
  const STEP = 100;

  // ====== Dance 模式配置 ======
  const [axis, setAxis] = React.useState<'x'|'y'>("y");
  const [interval, setIntervalS] = React.useState(0.5); // 秒
  const [minStep, setMinStep] = React.useState(0);
  const [maxStep, setMaxStep] = React.useState(400);
  const [yyyMin, setYyyMin] = React.useState(20);
  const [yyyMax, setYyyMax] = React.useState(200);
  const [fmin, setFmin] = React.useState(60);
  const [fmax, setFmax] = React.useState(700);
  const [freqMode, setFreqMode] = React.useState<'peak'|'centroid'|'pitch'>("peak");
  const [useLogFreq, setUseLogFreq] = React.useState(true);

  const [audioFile, setAudioFile] = React.useState<File | null>(null);
  const [danceState, setDanceState] = React.useState<'idle'|'preparing'|'playing'|'paused'>("idle");
  const [nowTime, setNowTime] = React.useState(0); // 秒（仅显示）

  // 音频/分析节点 refs
  const musicCtxRef = React.useRef<AudioContext | null>(null);
  const musicSrcRef = React.useRef<AudioBufferSourceNode | MediaElementAudioSourceNode | null>(null);
  const analyserRef = React.useRef<AnalyserNode | null>(null);
  const dataTimeRef = React.useRef<Float32Array | null>(null);
  const dataFreqRef = React.useRef<Uint8Array | null>(null);
  const startedAtRef = React.useRef<number>(0);
  const rafRef = React.useRef<number | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const lastAmpRef = React.useRef(0);
  const lastFreqRef = React.useRef(220);

  // ===== BLE UART =====
  type UartPair = { svc: BluetoothServiceUUID; write: BluetoothCharacteristicUUID; notify?: BluetoothCharacteristicUUID };
  const UART_PAIRS: UartPair[] = [
    { svc: 0xfff0, write: 0xfff2, notify: 0xfff1 }, // Mag_Lev
    { svc: 0xffe0, write: 0xffe1, notify: 0xffe1 }, // HM-10
    { svc: "6e400001-b5a3-f393-e0a9-e50e24dcca9e", write: "6e400002-b5a3-f393-e0a9-e50e24dcca9e", notify: "6e400003-b5a3-f393-e0a9-e50e24dcca9e" }, // NUS
  ];

  async function resolveUART(server: BluetoothRemoteGATTServer) {
    for (const p of UART_PAIRS) {
      try {
        const svc = await server.getPrimaryService(p.svc);
        const write = await svc.getCharacteristic(p.write);
        if (p.notify) {
          try {
            const notifyChar = await svc.getCharacteristic(p.notify);
            await notifyChar.startNotifications();
            notifyChar.addEventListener("characteristicvaluechanged", (e: Event) => {
              const dv = (e.target as BluetoothRemoteGATTCharacteristic).value!;
              const text = decoder.decode(dv);
              setBleRxLog((s) => (s + (s ? "\n" : "") + text).slice(-2000));
            });
          } catch {}
        }
        return write;
      } catch {}
    }
    throw new Error("未找到可用的串口服务/特征，请检查 UUID。");
  }

  async function connectBLE() {
    try {
      setBleStatus("connecting");
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ name: BLE_DEVICE_NAME }],
        optionalServices: UART_PAIRS.map((x) => x.svc),
      });
      device.addEventListener("gattserverdisconnected", () => {
        setBleStatus("disconnected"); setBleTxChar(null);
      });
      const server = await device.gatt!.connect();
      const tx = await resolveUART(server);
      setBleTxChar(tx);
      setBleStatus("connected");
    } catch (e) {
      console.error(e);
      setBleStatus("disconnected");
      setBleTxChar(null);
    }
  }

  async function sendCommands(cmds: string[]) {
    if (!bleTxChar) {
      setBleRxLog((s) => (s + (s ? "\n" : "") + "[未连接] 已丢弃命令：" + cmds.join(", ")).slice(-2000));
      return;
    }
    for (const c of cmds) {
      await writeBLE(bleTxChar, c + "\n");
      await delay(12);
    }
  }
  const sendCommand = (cmd: string) => sendCommands([cmd]);
  const biasCmd = (prefix: "01" | "02" | "03" | "04", amount = STEP) => `${prefix}${pad3(amount)}`;

  // —— 更稳的“长按旋转” —— 全局监听 pointerup/pointercancel/blur 收尾
  function onHoldRotate(type: "cw" | "ccw") {
    let down = false;
    const stop = () => sendCommand("00");
    return {
      onPointerDown: (e: any) => {
        if (down) return;
        down = true;
        try { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); } catch {}
        sendCommand(type === "cw" ? "11" : "12");
        const onceUp = () => { if (down) { down = false; stop(); } cleanup(); };
        const cleanup = () => {
          window.removeEventListener('pointerup', onceUp);
          window.removeEventListener('pointercancel', onceUp);
          window.removeEventListener('blur', onceUp);
        };
        window.addEventListener('pointerup', onceUp);
        window.addEventListener('pointercancel', onceUp);
        window.addEventListener('blur', onceUp);
      },
      onPointerUp: () => { if (down) { down = false; stop(); } },
      onPointerCancel: () => { if (down) { down = false; stop(); } },
      onPointerLeave: () => { /* 交由全局 pointerup 处理 */ },
    } as const;
  }

  // ===== 语音：ASR(WS 16k PCM) → LLM(JSON指令) → TTS(WS PCM16) =====
  const asrWSRef = React.useRef<WebSocket | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const micSourceRef = React.useRef<MediaStreamAudioSourceNode | null>(null);
  const procRef = React.useRef<ScriptProcessorNode | null>(null);
  const micStreamRef = React.useRef<MediaStream | null>(null);

  const ttsCtxRef = React.useRef<AudioContext | null>(null);
  const ttsNodeRef = React.useRef<AudioWorkletNode | null>(null);
  const ttsPlayingRef = React.useRef(false);

  // 48k → 16k 下采样（简洁抽取）
  function downsampleTo16kInt16(input: Float32Array, inRate: number): Int16Array {
    const outRate = 16000;
    const ratio = inRate / outRate;
    const outLen = Math.floor(input.length / ratio);
    const out = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const idx = Math.floor(i * ratio);
      let sample = input[idx];
      if (sample > 1) sample = 1; if (sample < -1) sample = -1;
      out[i] = (sample * 0x7fff) | 0;
    }
    return out;
  }

  // —— TTS 播放 ——
  const PREBUFFER_MS = 180;
  const MUTE_COOLDOWN_MS = 120;

  async function ensureTTSWorklet() {
    if (!ttsCtxRef.current) {
      ttsCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ latencyHint: 'interactive' });
    }
    const ctx = ttsCtxRef.current!;
    if (!ttsNodeRef.current) {
      await ctx.audioWorklet.addModule('/tts-worklet-processor.js');
      ttsNodeRef.current = new AudioWorkletNode(ctx, 'tts-player-worklet', {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1]
      });
      ttsNodeRef.current.connect(ctx.destination);
    }
    return { ctx, node: ttsNodeRef.current! };
  }

  async function hqResampleViaOfflineCtx(input: Float32Array, inRate: number, outRate: number): Promise<Float32Array> {
    if (inRate === outRate) return input;
    const duration = input.length / inRate;
    const outLen = Math.ceil(duration * outRate);
    const off = new OfflineAudioContext(1, outLen, outRate);
    const bufIn = off.createBuffer(1, input.length, inRate);
    bufIn.copyToChannel(input as Float32Array<ArrayBuffer>, 0);
    const src = off.createBufferSource();
    src.buffer = bufIn; src.connect(off.destination); src.start();
    const rendered = await off.startRendering();
    const out = new Float32Array(rendered.length);
    rendered.copyFromChannel(out, 0);
    return out;
  }

  async function playTTS(text: string) {
    if (!text) return;
    setTtsConn('connecting');
    const { ctx, node } = await ensureTTSWorklet();
    const outRate = ctx.sampleRate;

    const ws = new WebSocket(TTS_WS);
    ws.binaryType = 'arraybuffer';

    let inRate = 16000;
    const targetPre = Math.floor((PREBUFFER_MS / 1000) * outRate);
    let pre = 0, started = false;
    const ACCUM_MS = 50;
    let acc: Float32Array[] = [], accN = 0;

    const push = (f32: Float32Array) => {
      if (!f32.length) return;
      node.port.postMessage({ type: 'push', payload: f32.buffer }, [f32.buffer]);
    };
    const teardown = () => {
      try { ws.close(); } catch {}
      setTtsConn('disconnected');
      setTimeout(()=>{ ttsPlayingRef.current = false; }, MUTE_COOLDOWN_MS);
    };

    ws.onopen = () => { setTtsConn('connected'); ttsPlayingRef.current = true; ws.send(JSON.stringify({ text, spk_id: 'boy_1', text_frontend: false })); };
    ws.onerror = () => setTtsConn('error');
    ws.onclose = () => teardown();
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        try {
          const meta = JSON.parse(ev.data);
          if (meta?.event === 'start') inRate = Number(meta.sample_rate || meta.sampleRate || 16000) || 16000;
          if (meta?.event === 'end') setTimeout(()=>{ ttsPlayingRef.current = false; }, MUTE_COOLDOWN_MS);
        } catch {}
        return;
      }
      const i16 = new Int16Array(ev.data as ArrayBuffer);
      if (!i16.length) return;
      const src = new Float32Array(i16.length);
      for (let i = 0; i < i16.length; i++) {
        let v = i16[i] / 32768; if (v > 1) v = 1; if (v < -1) v = -1; src[i] = v;
      }
      acc.push(src); accN += src.length;
      const need = Math.floor((ACCUM_MS / 1000) * inRate);
      if (accN < need) return;
      const merged = new Float32Array(accN); let off = 0; for (const a of acc) { merged.set(a, off); off += a.length; }
      acc = []; accN = 0;
      (async () => {
        const out = await hqResampleViaOfflineCtx(merged, inRate, outRate);
        if (!started) { pre += out.length; if (pre < targetPre) return; started = true; }
        push(out);
      })();
    };
  }

  // —— LLM 指令翻译 ——
  async function llmTranslate(stt: string): Promise<{ commands: string[]; reply: string }> {
    const systemPrompt = `你是一个“磁悬浮控制”的指令翻译器。输入是一段识别后的用户语音文本 {stt}。输出为 JSON，包含两部分：1) commands: 串口要发送给设备的命令序列（字符串数组）；2) reply: 给用户（TTS）朗读的简短回复（字符串）。设备指令协议（必须遵守）• 行为类：o "00000"：基准还原，并停止旋转；o "00"：停止旋转并基准还原；o "11"：顺时针旋转；o "12"：逆时针旋转。• 偏置类（相对改变目标偏置；xxx 三位十进制零填充）：o "01xxx"：X 增；o "02xxx"：X 减；o "03xxx"：Y 增；o "04xxx"：Y 减。• 仅输出纯命令字符串（不含空格/换行）。方向→轴：X 右=增、左=减；Y 前/上=增，后/下=减。数量解析：显式数字→用该值（<=999）；未给数量但要调整→默认100；“一点/稍微/a bit”→100；“恢复/清零/复位”→"00"。旋转语义：顺时针→"11"；逆时针→"12"；停→"00"。组合多步意图按用户叙述顺序。输出格式：{"commands":["..."],"reply":"..."}；reply 数字需用汉字。`;

    if (!apiKey) return { commands: [], reply: stt ? `收到：${stt}` : '' };

    const resp = await fetch(LLM_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: LLM_MODEL, stream: false, temperature: 0.2, max_tokens: 512,
        messages: [ { role: 'system', content: systemPrompt }, { role: 'user', content: stt } ]
      })
    });
    const data = await resp.json();
    const txt: string = data?.choices?.[0]?.message?.content || '{}';
    const jsonText = txt.includes('{') ? txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1) : '{}';
    try {
      const obj = JSON.parse(jsonText);
      return { commands: Array.isArray(obj.commands) ? obj.commands : [], reply: String(obj.reply || '') };
    } catch {
      return { commands: [], reply: '抱歉，我未能理解，请再说一遍。' };
    }
  }

  // —— 麦克风采集 → ASR ——
  async function startMic() {
    if (micOn) return;
    setMicOn(true); setAsrConn('connecting');

    // 1) 连接 ASR WS
    const ws = new WebSocket(ASR_WS);
    asrWSRef.current = ws; ws.binaryType = 'arraybuffer';
    ws.onopen = () => setAsrConn('connected');
    ws.onerror = () => setAsrConn('error');
    ws.onclose = () => setAsrConn('disconnected');
    ws.onmessage = (ev) => {
      try {
        const obj = JSON.parse(typeof ev.data === 'string' ? ev.data : decoder.decode(ev.data as ArrayBuffer));
        if (obj && obj.code === 0 && obj.data) {
          const text = String(obj.data).trim();
          if (text) { setLastSTT(text); handleSTT(text); }
        }
      } catch {}
    };

    // 2) 采集麦克风并推流（同时估计音量 level）
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    micStreamRef.current = stream;

    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    audioCtxRef.current = ctx;
    const src = ctx.createMediaStreamSource(stream);
    micSourceRef.current = src;
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    procRef.current = proc;

    proc.onaudioprocess = (e) => {
      const ch0 = e.inputBuffer.getChannelData(0);
      // 音量估计（RMS）
      let sum = 0; for (let i = 0; i < ch0.length; i++) sum += ch0[i] * ch0[i];
      const rms = Math.sqrt(sum / ch0.length);
      setLevel((prev) => 0.8 * prev + 0.2 * Math.min(1, rms * 4));

      // 播放 TTS 时静音：避免自激回路
      if (ttsPlayingRef.current) return;
      if (asrWSRef.current && asrWSRef.current.readyState === WebSocket.OPEN) {
        const pcm16 = downsampleTo16kInt16(ch0, ctx.sampleRate);
        asrWSRef.current.send(pcm16.buffer);
      }
    };

    // 不把麦克风送到扬声器（静音直通）
    const zeroGain = ctx.createGain(); zeroGain.gain.value = 0.0;
    src.connect(proc); proc.connect(zeroGain); zeroGain.connect(ctx.destination);
  }

  function stopMic() {
    setMicOn(false);
    try { asrWSRef.current?.close(); } catch {}
    asrWSRef.current = null;
    try { procRef.current?.disconnect(); } catch {}
    try { micSourceRef.current?.disconnect(); } catch {}
    try { audioCtxRef.current?.close(); } catch {}
    try { micStreamRef.current?.getTracks().forEach(t => t.stop()); } catch {}
    micStreamRef.current = null;
    procRef.current = null; micSourceRef.current = null; audioCtxRef.current = null;
  }

  // —— 收到一句 STT → LLM → 发命令（若已连 BLE）→ TTS 回复 ——
  async function handleSTT(text: string) {
    const { commands, reply } = await llmTranslate(text);
    setLastReply(reply || '');
    if (commands && commands.length && bleTxChar) await sendCommands(commands);
    await playTTS(reply || '');
  }

  // ======== 音乐分析、跳舞部分（与原来一致，略作整理） ========
  function estimateRMS(timeData: Float32Array) {
    let s = 0; for (let i = 0; i < timeData.length; i++) s += timeData[i] * timeData[i];
    return Math.sqrt(s / timeData.length);
  }
  function estimateFreqPeak(freqData: Uint8Array, sampleRate: number, fftSize: number) {
    let maxV = -1, idx = 0;
    for (let i = 1; i < freqData.length; i++) { if (freqData[i] > maxV) { maxV = freqData[i]; idx = i; } }
    const binHz = sampleRate / fftSize; return idx * binHz;
  }
  function estimateFreqCentroid(freqData: Uint8Array, sampleRate: number, fftSize: number) {
    let num = 0, den = 0;
    for (let i = 1; i < freqData.length; i++) { const w = freqData[i]; if (w <= 0) continue; num += i * w; den += w; }
    if (!den) return 0; const bin = num / den; return (bin * sampleRate) / fftSize;
  }
  function estimateFreqYIN(timeData: Float32Array, sampleRate: number) {
    const N = timeData.length; let bestLag = 0; let bestScore = Number.POSITIVE_INFINITY;
    const maxLag = Math.min(N - 1, Math.round(sampleRate / 50));
    const minLag = Math.max(2, Math.round(sampleRate / 900));
    for (let lag = minLag; lag <= maxLag; lag++) {
      let diff = 0; for (let i = 0; i < N - lag; i++) { const d = timeData[i] - timeData[i + lag]; diff += d * d; }
      if (diff < bestScore) { bestScore = diff; bestLag = lag; }
    }
    return bestLag ? sampleRate / bestLag : 0;
  }

  async function prepareAudioGraph(buffer: AudioBuffer) {
    if (!musicCtxRef.current) musicCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ latencyHint: 'interactive' });
    const ctx = musicCtxRef.current!;
    try { (musicSrcRef.current as any)?.stop?.(); } catch {}
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const analyser = ctx.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.7;
    src.connect(analyser); analyser.connect(ctx.destination);
    musicSrcRef.current = src; analyserRef.current = analyser;
    dataTimeRef.current = new Float32Array(analyser.fftSize);
    dataFreqRef.current = new Uint8Array(analyser.frequencyBinCount);
  }

  function scheduleBeatLoop() {
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; }
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }

    const ctx = musicCtxRef.current!; const analyser = analyserRef.current!;
    const timeData = dataTimeRef.current!; const freqData = dataFreqRef.current!;

    const tickRaf = () => { const t = ctx.currentTime - startedAtRef.current; setNowTime(Math.max(0, t)); rafRef.current = requestAnimationFrame(tickRaf); };
    rafRef.current = requestAnimationFrame(tickRaf);

    const ms = Math.max(0.05, interval) * 1000;
    timerRef.current = window.setInterval(() => {
      analyser.getFloatTimeDomainData(timeData as Float32Array<ArrayBuffer>);
      analyser.getByteFrequencyData(freqData as Uint8Array<ArrayBuffer>);

      const rms = estimateRMS(timeData);
      const rmsNorm = clamp((rms - 0) / (0.35 - 0), 0, 1);
      const smoothed = smooth(rmsNorm, lastAmpRef.current, 0.65);
      lastAmpRef.current = smoothed;
      const xxx = Math.round(minStep + (maxStep - minStep) * smoothed);

      let fEst = 0;
      if (freqMode === 'peak') fEst = estimateFreqPeak(freqData, ctx.sampleRate, analyser.fftSize);
      else if (freqMode === 'centroid') fEst = estimateFreqCentroid(freqData, ctx.sampleRate, analyser.fftSize);
      else fEst = estimateFreqYIN(timeData, ctx.sampleRate);
      if (!isFinite(fEst) || fEst <= 0) fEst = lastFreqRef.current || 220;
      const fClamped = clamp(fEst, fmin, fmax);
      const yyy = mapFreqToYYY(fClamped, fmin, fmax, yyyMin, yyyMax, useLogFreq);
      lastFreqRef.current = fClamped;

      const code = axis === 'x' ? '21' : '22';
      const cmd = `${code}${pad3(xxx)}${pad3(yyy)}`;
      sendCommands([cmd]);
    }, ms) as unknown as number;
  }

  async function startDance() {
    if (danceState === 'playing') return;
    if (!audioFile) { alert('请选择音乐文件'); return; }
    setDanceState('preparing');
    try {
      const arrBuf = await audioFile.arrayBuffer();
      const ctxTmp = new (window.AudioContext || (window as any).webkitAudioContext)({ latencyHint: 'interactive' });
      const audioBuf = await ctxTmp.decodeAudioData(arrBuf.slice(0));
      await prepareAudioGraph(audioBuf);
      const ctx2 = musicCtxRef.current!;
      const src = ctx2.createBufferSource(); src.buffer = audioBuf;
      src.connect(analyserRef.current!); analyserRef.current!.connect(ctx2.destination);
      musicSrcRef.current = src;

      const startAt = ctx2.currentTime + 0.08;
      startedAtRef.current = startAt;
      src.start(startAt);

      sendCommands(["00"]);
      scheduleBeatLoop();
      setDanceState('playing');
    } catch (e: any) {
      console.error(e);
      setDanceState('idle');
      alert('解码或播放失败：' + (e?.message || e));
    }
  }
  function pauseDance() {
    if (danceState !== 'playing') return;
    try { (musicSrcRef.current as any)?.stop?.(); } catch {}
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; }
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    setDanceState('paused');
  }
  function stopDance() {
    try { (musicSrcRef.current as any)?.stop?.(); } catch {}
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; }
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    setDanceState('idle'); setNowTime(0);
    sendCommands(["00"]);
  }

  // ============ 渲染 ============
  return (
    <div className="relative min-h-[100dvh] w-full overflow-hidden bg-gradient-to-b from-slate-900 via-slate-900 to-zinc-900 text-white">
      {/* Ambient gradient orbs */}
      <div className="pointer-events-none absolute -left-32 -top-32 h-72 w-72 rounded-full bg-fuchsia-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 top-36 h-80 w-80 rounded-full bg-cyan-400/20 blur-3xl" />

      <div className="mx-auto grid max-w-[780px] place-items-center gap-6 px-6 py-8 sm:py-12">
        <header className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">磁悬浮 · 环形控制面板</h1>
          <p className="mt-2 text-sm text-white/70">方向 · 语音 · 旋转 · 跳舞 —— 语音支持 ASR→LLM→TTS，全链路本地/内网；跳舞支持本地文件实时分析与播放。</p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
            {/* BLE 状态 */}
            <span className="inline-flex items-center gap-1 text-xs text-white/70">
              {bleStatus === "connected" ? (
                <span className="inline-flex items-center gap-1"><BluetoothConnected size={16} /><span className="text-emerald-400">蓝牙已连接</span></span>
              ) : bleStatus === "connecting" ? (
                <span className="inline-flex items-center gap-1"><Loader2 size={16} className="animate-spin" /><span className="text-amber-300">蓝牙连接中…</span></span>
              ) : (
                <span className="inline-flex items-center gap-1"><Bluetooth size={16} /><span className="text-white/70">蓝牙未连接</span></span>
              )}
            </span>
            {/* ASR 状态 */}
            <span className="inline-flex items-center gap-1 text-xs text-white/70">
              {asrConn === "connected" ? (
                <span className="inline-flex items-center gap-1"><Wifi size={16} /><span className="text-emerald-400">ASR 正常</span></span>
              ) : asrConn === "connecting" ? (
                <span className="inline-flex items-center gap-1"><Loader2 size={16} className="animate-spin" /><span className="text-amber-300">ASR 连接中…</span></span>
              ) : asrConn === "error" ? (
                <span className="inline-flex items-center gap-1"><WifiOff size={16} /><span className="text-rose-300">ASR 异常</span></span>
              ) : (
                <span className="inline-flex items-center gap-1"><WifiOff size={16} /><span className="text-white/70">ASR 未连接</span></span>
              )}
            </span>

            <motion.button {...press} onClick={connectBLE} disabled={bleStatus === "connecting"} aria-label="连接 Mag_Lev" className={`${glass} inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-cyan-400/70 disabled:opacity-60`}>
              {bleStatus === "connected" ? <BluetoothConnected size={16} /> : <Bluetooth size={16} />}
              <span>{bleStatus === "connected" ? "已连接 Mag_Lev" : "连接 Mag_Lev"}</span>
            </motion.button>

            <motion.button {...press} onClick={() => setShowSettings((s) => !s)} className={`${glass} inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-fuchsia-400/70`}>
              <Settings size={16} /><span>设置</span>
            </motion.button>
          </div>

          {showSettings && (
            <div className="mt-3 grid gap-3 text-xs text-left">
              <div className="flex flex-wrap items-center gap-2">
                <label className="opacity-80">LLM API Key：</label>
                <input value={apiKey} onChange={(e) => { setApiKey(e.target.value); localStorage.setItem("RING_UI_LLM_API_KEY", e.target.value); }} placeholder="sk-..." className="w-[min(520px,90vw)] rounded-lg bg-white/10 px-3 py-2 outline-none ring-1 ring-white/20" />
              </div>

              <div className="grid gap-2 rounded-xl border border-white/15 p-3">
                <div className="text-white/80">🎵 跳舞参数（浏览器端）</div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  <label className="grid gap-1 w-full">轴
                    <select value={axis} onChange={e=>setAxis(e.target.value as any)} className="w-full max-w-36 rounded-md bg-white/10 px-2 py-1 text-sm outline-none ring-1 ring-white/20">
                      <option value="x">X</option><option value="y">Y</option>
                    </select>
                  </label>
                  <label className="grid gap-1 w-full">interval(s)
                    <NumericField value={interval} onCommit={(v)=>setIntervalS(Math.max(0.05, Number(v)))} min={0.05} max={10} placeholder="0.50" />
                  </label>
                  <label className="grid gap-1 w-full">min_step
                    <NumericField value={minStep} onCommit={(v)=>setMinStep(clamp(v,0,999))} min={0} max={999} placeholder="0" />
                  </label>
                  <label className="grid gap-1 w-full">max_step
                    <NumericField value={maxStep} onCommit={(v)=>setMaxStep(clamp(v,0,999))} min={0} max={999} placeholder="150" />
                  </label>
                  <label className="grid gap-1 w-full">yyy_min
                    <NumericField value={yyyMin} onCommit={(v)=>setYyyMin(clamp(v,1,999))} min={1} max={999} placeholder="20" />
                  </label>
                  <label className="grid gap-1 w-full">yyy_max
                    <NumericField value={yyyMax} onCommit={(v)=>setYyyMax(clamp(v,1,999))} min={1} max={999} placeholder="200" />
                  </label>
                  <label className="grid gap-1 w-full">fmin(Hz)
                    <NumericField value={fmin} onCommit={(v)=>setFmin(clamp(v,1,4000))} min={1} max={4000} placeholder="60" />
                  </label>
                  <label className="grid gap-1 w-full">fmax(Hz)
                    <NumericField value={fmax} onCommit={(v)=>setFmax(clamp(v,10,8000))} min={10} max={8000} placeholder="700" />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={useLogFreq} onChange={e=>setUseLogFreq(e.target.checked)} />
                    <span>频率对数映射</span>
                  </label>
                  <div className="inline-flex items-center gap-2">
                    <span className="opacity-80">freq mode:</span>
                    <select value={freqMode} onChange={e=>setFreqMode(e.target.value as any)} className="w-full max-w-36 rounded-md bg-white/10 px-2 py-1 text-sm outline-none ring-1 ring-white/20">
                      <option value="pitch">pitch(简YIN)</option>
                      <option value="peak">peak</option>
                      <option value="centroid">centroid</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1"><Upload size={14}/> 选择音乐文件</span>
                    <input type="file" accept="audio/*" onChange={(e)=> setAudioFile(e.target.files?.[0]||null)} className="hidden" />
                  </label>
                  <span className="text-white/60 text-xs">{audioFile ? audioFile.name : '未选择文件'}</span>
                </div>
              </div>
            </div>
          )}
        </header>

        {/* Ring stage */}
        <div className="relative" style={{ width: ringSize, height: ringSize }} aria-label="方向与语音控制环">
          <div className={`${glass} absolute inset-0 rounded-full`} style={{ boxShadow: "inset 0 0 0 10px rgba(255,255,255,0.05), 0 20px 40px rgba(0,0,0,0.35)", background: "radial-gradient(120% 120% at 50% 50%, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.02) 55%, rgba(255,255,255,0.0) 70%)" }} />

          {/* Directional buttons */}
          <motion.button {...press} onClick={() => sendCommand(biasCmd("04"))} aria-label="上" className={`${glass} absolute left-1/2 -translate-x-1/2 rounded-full focus:outline-none focus:ring-2 focus:ring-fuchsia-400/70`} style={{ top: 6, width: dirBtn, height: dirBtn }}>
            <IconWrap><ChevronUp size={28} /></IconWrap>
          </motion.button>
          <motion.button {...press} onClick={() => sendCommand(biasCmd("03"))} aria-label="下" className={`${glass} absolute left-1/2 -translate-x-1/2 rounded-full focus:outline-none focus:ring-2 focus:ring-fuchsia-400/70`} style={{ bottom: 6, width: dirBtn, height: dirBtn }}>
            <IconWrap><ChevronDown size={28} /></IconWrap>
          </motion.button>
          <motion.button {...press} onClick={() => sendCommand(biasCmd("02"))} aria-label="左" className={`${glass} absolute top-1/2 -translate-y-1/2 rounded-full focus:outline-none focus:ring-2 focus:ring-fuchsia-400/70`} style={{ left: 6, width: dirBtn, height: dirBtn }}>
            <IconWrap><ChevronLeft size={28} /></IconWrap>
          </motion.button>
          <motion.button {...press} onClick={() => sendCommand(biasCmd("01"))} aria-label="右" className={`${glass} absolute top-1/2 -translate-y-1/2 rounded-full focus:outline-none focus:ring-2 focus:ring-fuchsia-400/70`} style={{ right: 6, width: dirBtn, height: dirBtn }}>
            <IconWrap><ChevronRight size={28} /></IconWrap>
          </motion.button>

          {/* Center voice button */}
          <motion.button
            {...press}
            onClick={micOn ? stopMic : startMic}
            aria-label="语音控制"
            className={`${glass} absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full focus:outline-none focus:ring-2 focus:ring-cyan-400/70`}
            style={{ width: centerSize, height: centerSize }}
          >
            <motion.div
              className="relative flex h-full w-full items-center justify-center"
              animate={{ boxShadow: [
                `0 0 0 ${Math.round(8 + level * 18)}px rgba(56,189,248,${0.25 + level * 0.35})`,
                `0 0 0 ${Math.round(10 + level * 20)}px rgba(56,189,248,0)`
              ] }}
              transition={{ duration: 0.6, repeat: Infinity }}
              style={{ borderRadius: "9999px" }}
            >
              <IconWrap>{micOn ? <Mic size={36} /> : <MicOff size={36} />}</IconWrap>
            </motion.div>
          </motion.button>

          {/* Side rotate (长按开始，松手/离焦停止) */}
          <motion.button {...press} aria-label="逆时针旋转" className={`${glass} absolute rounded-full focus:outline-none focus:ring-2 focus:ring-cyan-400/70`} style={{ width: rotateBtn, height: rotateBtn, left: ringSize / 2 + rSide * Math.cos(aLeft) - rotateBtn / 2, top: ringSize / 2 + rSide * Math.sin(aLeft) - rotateBtn / 2 }} {...onHoldRotate("ccw")}>
            <IconWrap><RotateCcw size={26} /></IconWrap>
          </motion.button>
          <motion.button {...press} aria-label="顺时针旋转" className={`${glass} absolute rounded-full focus:outline-none focus:ring-2 focus:ring-cyan-400/70`} style={{ width: rotateBtn, height: rotateBtn, left: ringSize / 2 + rSide * Math.cos(aRight) - rotateBtn / 2, top: ringSize / 2 + rSide * Math.sin(aRight) - rotateBtn / 2 }} {...onHoldRotate("cw")}>
            <IconWrap><RotateCw size={26} /></IconWrap>
          </motion.button>
        </div>

        {/* Dance button + transport */}
        <div className="flex w-[min(420px,90vw)] items-center justify-center gap-2">
          {danceState !== 'playing' ? (
            <motion.button {...press} onClick={startDance} aria-label="随着音乐跳舞" className={`${glass} relative flex flex-1 items-center justify-center gap-2 rounded-2xl px-6 py-4 focus:outline-none focus:ring-2 focus:ring-emerald-400/70`}>
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/15"><Music4 size={16} /></span>
              <span className="text-[15px] font-medium tracking-wide">随着音乐跳舞</span>
              <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"><span className="absolute left-[-20%] top-0 h-full w-[40%] -skew-x-12 bg-gradient-to-r from-transparent via-white/10 to-transparent" /></span>
            </motion.button>
          ) : (
            <motion.button {...press} onClick={pauseDance} aria-label="暂停" className={`${glass} flex-1 rounded-2xl px-6 py-4 focus:outline-none focus:ring-2 focus:ring-amber-400/70`}>
              <span className="inline-flex items-center gap-2"><Pause size={18}/> 暂停</span>
            </motion.button>
          )}
          <motion.button {...press} onClick={stopDance} aria-label="停止" className={`${glass} rounded-2xl px-4 py-4 focus:outline-none focus:ring-2 focus:ring-rose-400/70`}>
            <Square size={16}/>
          </motion.button>
        </div>

        {/* Logs & status */}
        <div className="grid w-full max-w-[780px] gap-2 text-xs">
          <div className="text-center text-white/60">跳舞进度：{nowTime.toFixed(1)}s ｜ STT：{lastSTT || "(等待语音…)"} ｜ 回复：{lastReply || "(TTS 待播)"}</div>
          {bleRxLog && <pre className="max-h-32 w-full overflow-auto rounded-lg bg-black/30 p-2 text-left text-[11px] leading-tight">{bleRxLog}</pre>}
        </div>
      </div>
    </div>
  );
}
