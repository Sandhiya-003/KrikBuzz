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

// Simple monochrome notification badge (72x72)
const badgeSvg = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72">
     <circle cx="36" cy="36" r="28" fill="#ffffff"/>
     <path d="M22 18 L36 32 L28 38 L44 54" fill="none" stroke="#000000" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
   </svg>`
);
await sharp(badgeSvg).png().toFile(path.join(iconsDir, 'badge-72.png'));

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
