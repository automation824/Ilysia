/** Photos hung in the house (homepage tour): captions + optimised URLs (thumb for the wall fallback, full for the viewer). */
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import room from '../data/room.json';
import { img } from './assets';

const photos = import.meta.glob<{ default: ImageMetadata }>('/src/assets/photos/*.{jpg,jpeg,png}', { eager: true });
const meta = (src: string) => (src.startsWith('photos/') ? photos[`/src/assets/${src}`].default : img(src));

export async function roomFrames() {
  return Promise.all(
    room.frames.map(async (f) => {
      const m = meta(f.src);
      const [thumb, full] = await Promise.all([
        getImage({ src: m, width: Math.min(720, m.width), format: 'webp', quality: 76 }),
        getImage({ src: m, width: Math.min(1800, m.width), format: 'webp', quality: 82 }),
      ]);
      return { caption: f.caption, aspect: f.aspect, uv: f.uv, thumb: thumb.src, full: full.src, w: m.width, h: m.height };
    }),
  );
}
export const door = room.door;
