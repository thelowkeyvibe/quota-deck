'use strict';

// Draws the three-bar logo as assets/tray.png, tray@2x.png and icon.ico. Run once: node scripts/make-icon.js
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BARS = [[0, 9, [83, 155, 255]], [8, 0, [241, 140, 98]], [16, 4, [174, 138, 255]]];
const LOGO = { width: 21, height: 23, bar: 5, radius: 2 };
const SAMPLES = 8;

function colorAt(x, y) {
  for (const [left, top, color] of BARS) {
    const dx = Math.max(left + LOGO.radius - x, x - (left + LOGO.bar - LOGO.radius), 0);
    const dy = Math.max(top + LOGO.radius - y, y - (LOGO.height - LOGO.radius), 0);
    if (Math.hypot(dx, dy) <= LOGO.radius) return color;
  }
  return null;
}

function pixel(size, column, row) {
  const scale = LOGO.height / (size * 0.92);
  const hits = [];
  for (let i = 0; i < SAMPLES * SAMPLES; i += 1) {
    const x = (column + ((i % SAMPLES) + 0.5) / SAMPLES - size / 2) * scale + LOGO.width / 2;
    const y = (row + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES - size / 2) * scale + LOGO.height / 2;
    const color = colorAt(x, y);
    if (color) hits.push(color);
  }
  if (hits.length === 0) return [0, 0, 0, 0];
  const mean = [0, 1, 2].map((k) => Math.round(hits.reduce((sum, color) => sum + color[k], 0) / hits.length));
  return [...mean, Math.round((hits.length / SAMPLES ** 2) * 255)];
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const rows = Array.from({ length: size }, (_, row) => [0, ...Array.from({ length: size }, (__, column) => pixel(size, column, row)).flat()]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(Buffer.from(rows.flat()))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function ico(sizes) {
  const images = sizes.map(png);
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  images.forEach((image, i) => {
    const at = 6 + 16 * i;
    head.set([sizes[i] % 256, sizes[i] % 256, 0, 0, 1, 0, 32, 0], at);
    head.writeUInt32LE(image.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += image.length;
  });
  return Buffer.concat([head, ...images]);
}

const assets = path.join(__dirname, '..', 'assets');
fs.writeFileSync(path.join(assets, 'tray.png'), png(16));
fs.writeFileSync(path.join(assets, 'tray@2x.png'), png(32));
fs.writeFileSync(path.join(assets, 'icon.ico'), ico([16, 24, 32, 48, 64, 256]));
