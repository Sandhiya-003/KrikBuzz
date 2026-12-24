import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const iconsDir = path.resolve(__dirname, '../public/icons');
const srcSvg = path.join(iconsDir, 'icon.svg');

const svgBuf = await fs.readFile(srcSvg);

await sharp(svgBuf)
  .resize(192, 192)
  .png()
  .toFile(path.join(iconsDir, 'icon-192.png'));

await sharp(svgBuf)
  .resize(512, 512)
  .png()
  .toFile(path.join(iconsDir, 'icon-512.png'));

await sharp(svgBuf)
  .resize(180, 180)
  .png()
  .toFile(path.join(iconsDir, 'apple-touch-icon.png'));

// Maskable icon: safe zone padding (inner 72% centered on solid brand color #0E5A3A)
const inner = await sharp(svgBuf).resize(370, 370).png().toBuffer();
await sharp({
  create: {
    width: 512,
    height: 512,
    channels: 4,
    background: '#0E5A3A',
  },
})
  .composite([{ input: inner, gravity: 'center' }])
  .png()
  .toFile(path.join(iconsDir, 'icon-512-maskable.png'));

console.log('Generated PWA icons in', iconsDir);
