import crypto from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { stateKey, stateTransaction } from './authState.js';

// The portal's own number check for the public contact form. The browser gets a
// picture of the number and a signed ticket. The number itself is never sent,
// and each ticket allows one attempt, right or wrong.
const TTL_MS = 20 * 60 * 1000;
const LENGTH = 5;
const DIGITS = '23456789'; // 0 and 1 are easy to misread once distorted.
const WIDTH = 240;
const HEIGHT = 80;
const localSecret = crypto.randomBytes(32).toString('hex');

function secret() {
  const value = process.env.AUTH_SESSION_SECRET || process.env.CMS_SESSION_SECRET || process.env.SESSION_SECRET;
  if (value) return value;
  if (process.env.NODE_ENV === 'production') throw new Error('Contact number check is not configured.');
  return localSecret;
}
const sign = (nonce, expires, answer) => crypto.createHmac('sha256', secret()).update(`contact-challenge:v1:${nonce}:${expires}:${answer}`).digest('base64url');

const arc = (cx, cy, rx, ry, from, to) => Array.from({ length: 13 }, (_, index) => {
  const angle = (from + (to - from) * index / 12) * Math.PI / 180;
  return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)];
});
// Each digit is drawn as pen strokes inside a box from -1 to 1.
const STROKES = {
  2: [[...arc(0, -.45, .55, .5, 190, 380), [-.6, .95], [.65, .95]]],
  3: [[...arc(0, -.48, .5, .47, 205, 450)], [...arc(0, .46, .58, .5, 270, 520)]],
  4: [[[.3, .95], [.3, -.95], [-.65, .35], [.7, .35]]],
  5: [[[.55, -.95], [-.45, -.95], [-.52, -.1], ...arc(0, .35, .58, .58, 235, 510)]],
  6: [[[.4, -.95], [-.25, -.35], ...arc(0, .38, .55, .56, 200, 560)]],
  7: [[[-.6, -.95], [.6, -.95], [-.15, .95]], [[-.25, 0], [.45, 0]]],
  8: [arc(0, -.48, .45, .45, 0, 360), arc(0, .46, .57, .5, 0, 360)],
  9: [[[-.4, .95], [.25, .35], ...arc(0, -.38, .55, .56, 20, 380)]],
};
const random = (from, to) => from + (to - from) * crypto.randomInt(0, 100001) / 100000;

function segments(answer) {
  const lines = [];
  const add = (points, radius) => points.slice(1).forEach((point, index) => lines.push([...points[index], ...point, radius]));
  [...answer].forEach((digit, index) => {
    const angle = random(-.32, .32), shear = random(-.2, .2), sizeX = random(13, 17), sizeY = random(19, 24), radius = random(1.7, 2.6);
    const x = 32 + index * 44 + random(-5, 5), y = HEIGHT / 2 + random(-9, 9);
    for (const stroke of STROKES[digit]) add(stroke.map(([px, py]) => {
      const sx = (px + py * shear) * sizeX + random(-.5, .5), sy = py * sizeY + random(-.5, .5);
      return [x + sx * Math.cos(angle) - sy * Math.sin(angle), y + sx * Math.sin(angle) + sy * Math.cos(angle)];
    }), radius);
  });
  for (let line = 0; line < 3; line++) {
    const base = random(15, HEIGHT - 15), height = random(5, 13), phase = random(0, 6), length = random(18, 36);
    add(Array.from({ length: 25 }, (_, index) => [index * 10, base + height * Math.sin(phase + index * 10 / length)]), random(.6, 1));
  }
  return lines;
}

const crcTable = Array.from({ length: 256 }, (_, value) => { for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1; return value >>> 0; });
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  const size = Buffer.alloc(4), check = Buffer.alloc(4);
  size.writeUInt32BE(data.length); check.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([size, body, check]);
}

function drawNumber(answer) {
  const ink = new Float32Array(WIDTH * HEIGHT);
  for (const [x1, y1, x2, y2, radius] of segments(answer)) {
    const dx = x2 - x1, dy = y2 - y1, square = dx * dx + dy * dy || 1;
    for (let y = Math.max(0, Math.floor(Math.min(y1, y2) - radius - 1)); y <= Math.min(HEIGHT - 1, Math.ceil(Math.max(y1, y2) + radius + 1)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(x1, x2) - radius - 1)); x <= Math.min(WIDTH - 1, Math.ceil(Math.max(x1, x2) + radius + 1)); x++) {
        const along = Math.min(1, Math.max(0, ((x - x1) * dx + (y - y1) * dy) / square));
        const cover = Math.min(1, Math.max(0, radius + .5 - Math.hypot(x - x1 - along * dx, y - y1 - along * dy)));
        if (cover > ink[y * WIDTH + x]) ink[y * WIDTH + x] = cover;
      }
    }
  }
  const noise = crypto.randomBytes(WIDTH * HEIGHT);
  const rows = Buffer.alloc((WIDTH + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const index = y * WIDTH + x;
    const paper = noise[index] < 10 ? 120 : 238 + noise[index] % 16;
    rows[y * (WIDTH + 1) + x + 1] = Math.round(paper + (35 + noise[index] % 30 - paper) * ink[index]);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0); header.writeUInt32BE(HEIGHT, 4); header[8] = 8; // 8-bit greyscale
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

export function createContactChallenge(now = Date.now()) {
  const answer = Array.from({ length: LENGTH }, () => DIGITS[crypto.randomInt(DIGITS.length)]).join('');
  const nonce = crypto.randomBytes(16).toString('base64url'), expires = now + TTL_MS;
  return { ticket: `${nonce}.${expires}.${sign(nonce, expires, answer)}`, image: `data:image/png;base64,${drawNumber(answer).toString('base64')}`, length: LENGTH };
}

export async function verifyContactChallenge(ticket, answer, now = Date.now()) {
  const match = /^([\w-]{22})\.(\d{13})\.([\w-]{43})$/.exec(typeof ticket === 'string' ? ticket : '');
  if (!match) return false;
  const [, nonce, expires, signature] = match;
  if (Number(expires) <= now || Number(expires) > now + TTL_MS) return false;
  // Mark the ticket as used before comparing, so guesses cannot be repeated.
  const first = await stateTransaction(stateKey('contact-challenge', nonce), async used => ({ value: true, expires: Number(expires), result: used !== true }));
  if (!first) return false;
  const expected = Buffer.from(sign(nonce, expires, String(answer ?? '').replace(/\s/g, '')));
  return crypto.timingSafeEqual(expected, Buffer.from(signature));
}
