// The sound: the synthesised engine and ambience (lib/v8.js) and, when one is given, the song. The same graph runs
// live in an AudioContext and offline in an OfflineAudioContext for the render.
//
// The song starts as he taps play. While we are in the car it plays through the car (band-limited, a little boxy);
// when the camera steps outside it opens up into the full soundtrack.
import { T, FADE_OUT } from './lib/timeline.js'
import { renderSound } from './lib/soundscape.js'

export const SONG_GAIN = .62

export function buildGraph(ctx, engineBuf, songBuf, startAt = 0, offset = 0) {
  const master = ctx.createGain(); master.gain.value = .95
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -9; comp.knee.value = 6; comp.ratio.value = 3.5; comp.attack.value = .004; comp.release.value = .18
  master.connect(comp).connect(ctx.destination)
  // everything fades out with the picture
  if (T.end - FADE_OUT >= offset) {
    master.gain.setValueAtTime(.95, startAt + T.end - FADE_OUT - offset)
    master.gain.linearRampToValueAtTime(0, startAt + T.end - .1 - offset)
  }
  const nodes = []
  const eng = ctx.createBufferSource(); eng.buffer = engineBuf
  const eg = ctx.createGain(); eg.gain.value = 1
  eng.connect(eg).connect(master)
  eng.start(startAt, offset); nodes.push(eng)
  if (songBuf) {
    const at = (tt) => startAt + Math.max(0, tt - offset)
    const src = ctx.createBufferSource(); src.buffer = songBuf
    // the car stereo: high-passed, low-passed, a bump in the mids
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 130
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1100; pk.gain.value = 3; pk.Q.value = .9
    const inCar = ctx.createGain(), open = ctx.createGain(), out = ctx.createGain()
    src.connect(hp).connect(lp).connect(pk).connect(inCar).connect(out)
    src.connect(open).connect(out)
    out.connect(master)
    // automation over the film's own time
    const set = (p, v, tt) => { if (tt >= offset) p.setValueAtTime(v, at(tt)); else p.value = v }
    const ramp = (p, v, tt) => { if (tt >= offset) p.linearRampToValueAtTime(v, at(tt)) }
    set(inCar.gain, 1, T.tap); set(open.gain, 0, T.tap)
    set(inCar.gain, 1, T.shotC - .05); set(open.gain, 0, T.shotC - .05)
    ramp(inCar.gain, 0, T.shotC + .7); ramp(open.gain, 1, T.shotC + .7)
    set(out.gain, SONG_GAIN, T.tap)
    // the engine settles under the song once we are outside
    set(eg.gain, 1, T.shotC); ramp(eg.gain, .8, T.shotC + 2)
    const songOff = Math.max(0, offset - T.tap)
    src.start(at(T.tap), songOff)
    nodes.push(src)
  }
  return { stop() { for (const n of nodes) try { n.stop() } catch { } }, master }
}

export function engineBuffer(ctx, road) {
  const sr = ctx.sampleRate, [L, R] = renderSound(road, sr, T.end + .5)
  const buf = ctx.createBuffer(2, L.length, sr)
  buf.copyToChannel(L, 0); buf.copyToChannel(R, 1)
  return buf
}

// render the whole soundtrack offline; returns a WAV file's bytes
export async function renderOffline(road, songBytes, sr = 48000) {
  const ctx = new OfflineAudioContext(2, Math.ceil(sr * T.end), sr)
  const eng = engineBuffer(ctx, road)
  const song = songBytes ? await ctx.decodeAudioData(songBytes) : null
  buildGraph(ctx, eng, song, 0, 0)
  const out = await ctx.startRendering()
  return wav(out)
}

function wav(buf) {
  const n = buf.length, ch = 2, data = new DataView(new ArrayBuffer(44 + n * ch * 2))
  const str = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); data.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVEfmt '); data.setUint32(16, 16, true)
  data.setUint16(20, 1, true); data.setUint16(22, ch, true); data.setUint32(24, buf.sampleRate, true); data.setUint32(28, buf.sampleRate * ch * 2, true)
  data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true); str(36, 'data'); data.setUint32(40, n * ch * 2, true)
  const L = buf.getChannelData(0), R = buf.getChannelData(1)
  for (let i = 0, o = 44; i < n; i++, o += 4) {
    data.setInt16(o, Math.max(-1, Math.min(1, L[i])) * 32767, true)
    data.setInt16(o + 2, Math.max(-1, Math.min(1, R[i])) * 32767, true)
  }
  return data.buffer
}
