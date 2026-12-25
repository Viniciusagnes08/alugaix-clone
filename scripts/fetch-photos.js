import { mkdir, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { samplePath, samplePhotos } from '../sample-photos.js';

const file = (path) => fileURLToPath(new URL('../public' + path, import.meta.url));
await mkdir(file('/images/exemplos'), { recursive: true });
let failed = 0;
for (const [id, photos] of Object.entries(samplePhotos))
  for (const [room, image] of photos) {
    const target = file(samplePath(id, room));
    if (await stat(target).catch(() => null)) continue;
    try {
      const res = await fetch(`https://images.unsplash.com/photo-${image}?w=1600&q=80&fm=jpg`, {
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      // Re-encoding rejects anything that is not an image and strips metadata.
      const jpg = await sharp(Buffer.from(await res.arrayBuffer()))
        .resize({ width: 1400, withoutEnlargement: true })
        .jpeg({ quality: 78, mozjpeg: true })
        .toBuffer();
      await writeFile(target, jpg);
    } catch (error) {
      failed++;
      console.error(`Foto ${id}-${room} não baixada: ${error.message}`);
    }
  }
console.log(failed ? `${failed} fotos não foram baixadas.` : 'Fotos de exemplo prontas.');
process.exitCode = failed ? 1 : 0;
