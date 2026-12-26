// Rebuilds the homepage shoreline video from scene.js. Needs Chrome and ffmpeg.
// Run: node design/hero-shoreline/render.mjs <output folder>
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { execFileSync } from 'node:child_process'
import { chromium, open, shot } from './page.mjs'

const out = process.argv[2]
if (!out) throw new Error('Give an output folder.')
const frames = path.join(out, 'frames'), COUNT = 360
fs.mkdirSync(frames, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
let next = 0
await Promise.all([0, 1, 2].map(async () => {
  const page = await open(browser)
  while (next < COUNT) {
    const index = next++
    // Starting at .36 means the still picture already has icons in flight.
    fs.writeFileSync(path.join(frames, String(index).padStart(4, '0') + '.jpg'), await shot(page, .36 + index / COUNT, 'image/jpeg', .97))
  }
}))
await browser.close()
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' })
const encode = '-an -c:v libx264 -preset slow -profile:v high -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart -tune animation -g 360 -x264-params ipratio=1.0:pbratio=1.0:deblock=1,1'.split(' ')
for (const [name, crop, size, crf] of [['wide', '', '1920:720', '21'], ['tall', 'crop=800:900:1540:0,', '640:720', '22']]) {
  const video = path.join(out, `getafe-shoreline-${name}.mp4`)
  ffmpeg('-framerate', '30', '-i', path.join(frames, '%04d.jpg'), '-vf', `${crop}scale=${size}:flags=lanczos:out_color_matrix=bt709:out_range=tv`, ...encode, '-crf', crf, video)
  ffmpeg('-i', video, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', video.replace('.mp4', '.webp'))
}
