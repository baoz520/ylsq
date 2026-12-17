// 用与 App.vue playAlarm 完全相同的参数合成救护车式来回滑音，导出 WAV 供试听
const fs = require('fs')
const path = require('path')

const SR = 44100
const DUR = 1.65            // 3 轮 × 0.55s
const N = SR * DUR
const buf = new Float32Array(N)
const LOW = 650, HIGH = 1400, ROUND = 0.55
const VOL = 0.32, SAW = 0.35

// 频率包络：快速上扬(35%) + 快速回落(65%)，指数扫频
function freqAt(tLocal) {
  const phase = tLocal % ROUND
  const up = ROUND * 0.35
  if (phase < up) return LOW * Math.pow(HIGH / LOW, phase / up)
  return HIGH * Math.pow(LOW / HIGH, (phase - up) / (ROUND - up))
}

// 音量包络：每轮 attack 20ms / release 40ms，避免爆音
function ampAt(t, dur) {
  const p = t % ROUND
  if (p < 0.02) return p / 0.02
  if (p > dur - 0.04) return Math.max(0, (dur - p) / 0.04)
  return 1
}

let phaseS = 0
for (let i = 0; i < N; i++) {
  const t = i / SR
  const f = freqAt(t)
  phaseS += 2 * Math.PI * f / SR
  const sine = Math.sin(phaseS)
  const saw = 2 * ((phaseS / (2 * Math.PI)) % 1) - 1
  buf[i] = (sine + saw * SAW) * VOL * ampAt(t, ROUND)
}

// 限幅 + 写 16-bit PCM WAV
let peak = 0
for (const v of buf) peak = Math.max(peak, Math.abs(v))
const gain = 0.8 / peak   // 归一化到 0.8，便于试听（浏览器里实际峰值约 0.43）
const data = Buffer.alloc(N * 2)
for (let i = 0; i < N; i++) {
  const s = Math.max(-1, Math.min(1, buf[i] * gain))
  data.writeInt16LE(Math.round(s * 32767), i * 2)
}
const hdr = Buffer.alloc(44)
hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + data.length, 4); hdr.write('WAVE', 8)
hdr.write('fmt ', 12); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20)
hdr.writeUInt16LE(1, 22); hdr.writeUInt32LE(SR, 24); hdr.writeUInt32LE(SR * 2, 28)
hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34)
hdr.write('data', 36); hdr.writeUInt32LE(data.length, 40)
const out = path.join(__dirname, 'alarm-sound-preview.wav')
fs.writeFileSync(out, Buffer.concat([hdr, data]))
console.log('WAV', out, 'duration', DUR + 's', 'peak-before-normalize', peak.toFixed(3))
