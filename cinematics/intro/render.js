// Renders the intro to a video: serves the cinematic with Vite, opens it in headless Chromium with ?render, takes
// every frame it posts (raw RGBA) into ffmpeg, and the soundtrack it renders offline, then muxes the two.
//
//   bun cinematics/intro/render.js [--song path/to/song] [--out file.mp4] [--w 1920 --h 1080 --fps 30]
//                                  [--from frame --to frame] [--still t1,t2,...] [--chrome path] [--gl vulkan|swiftshader]
//
// The song is read from where it lies and served to the page only: it is never copied into the repository.
// --still t1,t2,... writes a PNG of each moment (seconds) into out/ instead of a video, for checking shots.
import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { homedir, tmpdir } from 'node:os'

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d }
const ROOT = resolve(import.meta.dir, '../..')
const W = +opt('w', 1920), H = +opt('h', 1080), FPS = +opt('fps', 30)
const still = opt('still', null)
const OUT = resolve(opt('out', still ? join(import.meta.dir, 'out') : join(import.meta.dir, 'out', 'intro.mp4')))
const SONG = opt('song', null)
mkdirSync(still ? OUT : dirname(OUT), { recursive: true })
const work = join(tmpdir(), 'tjusterby-render-' + process.pid)
mkdirSync(work, { recursive: true })

function findChrome() {
  const c = opt('chrome', process.env.CHROME)
  if (c) return c
  const base = join(homedir(), '.cache/ms-playwright')
  if (existsSync(base)) for (const d of readdirSync(base).filter(d => d.startsWith('chromium-')).sort().reverse()) {
    const p = join(base, d, 'chrome-linux64/chrome')
    if (existsSync(p)) return p
  }
  for (const p of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) if (existsSync(p)) return p
  throw new Error('no Chromium found: pass --chrome')
}

const body = req => new Promise((ok, no) => { const b = []; req.on('data', c => b.push(c)); req.on('end', () => ok(Buffer.concat(b))); req.on('error', no) })
let ffmpeg = null, frames = 0, finish
const done = new Promise(r => { finish = r })
const t0 = Date.now()

function startVideo() {
  if (still) return
  ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-vf', 'vflip', '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-tune', 'film', '-pix_fmt', 'yuv420p', join(work, 'video.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] })
}

const bridge = {
  name: 'render-bridge',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const url = req.url ?? ''
      if (url.startsWith('/__song')) {
        if (!SONG) { res.statusCode = 404; return res.end() }
        res.setHeader('content-type', 'application/octet-stream'); return res.end(readFileSync(SONG))
      }
      if (url.startsWith('/__fail')) { console.error('[page error]', (await body(req)).toString()); res.end('ok'); process.exitCode = 1; finish(); return }
      if (url.startsWith('/__log')) { console.log('[page]', (await body(req)).toString()); return res.end('ok') }
      if (url.startsWith('/__audio')) { writeFileSync(join(work, 'audio.wav'), await body(req)); console.log('soundtrack rendered'); return res.end('ok') }
      if (url.startsWith('/__frame')) {
        const px = await body(req)
        if (still) {
          const t = new URL(url, 'http://x').searchParams.get('t'), raw = join(work, 'still.rgba'); writeFileSync(raw, px)
          await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-i', raw, '-vf', 'vflip', '-frames:v', '1', join(OUT, `still-${t}.png`)])
          return res.end('ok')
        }
        if (!ffmpeg.stdin.write(px)) await new Promise(r => ffmpeg.stdin.once('drain', r))
        frames++
        if (frames % 30 === 0) process.stdout.write(`\rframe ${frames}  ${((Date.now() - t0) / 1000).toFixed(0)} s`)
        return res.end('ok')
      }
      if (url.startsWith('/__done')) { res.end('ok'); finish(); return }
      next()
    })
  },
}
const run = (cmd, a) => new Promise((ok, no) => spawn(cmd, a, { stdio: 'inherit' }).on('exit', c => c ? no(new Error(cmd + ' failed')) : ok()))

const server = await createServer({ configFile: false, root: ROOT, logLevel: 'warn', server: { port: 0, host: '127.0.0.1' }, plugins: [bridge] })
await server.listen()
const port = server.httpServer.address().port
startVideo()
const q = new URLSearchParams({ render: '', w: W, h: H, fps: FPS })
if (opt('from')) q.set('from', opt('from'))
if (opt('to')) q.set('to', opt('to'))
if (still) { q.set('stills', still); q.set('noaudio', '') }
for (const kv of (opt('q', '') || '').split('&').filter(Boolean)) { const [k, v = ''] = kv.split('='); q.set(k, v) }
const url = `http://127.0.0.1:${port}/cinematics/intro/index.html?${q}`
const chrome = spawn(findChrome(), [
  '--headless=new', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${join(work, 'profile')}`,
  `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist', '--enable-gpu',
  ...(opt('gl', 'vulkan') === 'swiftshader' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=' + opt('gl', 'vulkan'), '--enable-features=Vulkan']),
  url,
], { stdio: ['ignore', 'ignore', process.env.DEBUG ? 'inherit' : 'ignore'] })
chrome.on('exit', c => { if (c) { console.error('Chromium quit', c); finish() } })

await done
chrome.kill()
await server.close()
if (!still) {
  ffmpeg.stdin.end()
  await new Promise(r => ffmpeg.on('exit', r))
  const audio = join(work, 'audio.wav')
  if (existsSync(audio)) await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(work, 'video.mp4'), '-i', audio, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-shortest', '-movflags', '+faststart', OUT])
  else await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(work, 'video.mp4'), '-c', 'copy', OUT])
  console.log(`\n${frames} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${OUT}`)
} else console.log('stills ->', OUT)
rmSync(work, { recursive: true, force: true })
process.exit(0)
