/** Content images (copied from the original site) resolved through Astro's image pipeline. */
import type { ImageMetadata } from 'astro';
import { getImage } from 'astro:assets';

const files = import.meta.glob<{ default: ImageMetadata }>('/src/assets/content/**/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG}', { eager: true });

export function img(key: string): ImageMetadata {
  const m = files[`/src/assets/content/${key}`];
  if (!m) throw new Error(`Missing content image: ${key}`);
  return m.default;
}

export function hasImg(key?: string | null): key is string {
  return !!key && !!files[`/src/assets/content/${key}`];
}

/** Replace <img data-asset="key" alt=".."> in extracted HTML with optimised, lazy, sized images. */
export async function renderProse(html: string): Promise<string> {
  const re = /<img alt="([^"]*)" data-asset="([^"]+)"\s*\/?>|<img data-asset="([^"]+)" alt="([^"]*)"\s*\/?>/g;
  const jobs: Promise<[string, string]>[] = [];
  for (const m of html.matchAll(re)) {
    const alt = m[1] ?? m[4] ?? '';
    const key = m[2] ?? m[3];
    jobs.push((async () => {
      if (!hasImg(key)) return [m[0], ''];
      const meta = img(key);
      const out = await getImage({ src: meta, width: Math.min(1400, meta.width), format: 'webp' });
      const w = out.attributes.width ?? meta.width, h = out.attributes.height ?? meta.height;
      return [m[0], `<img src="${out.src}" alt="${alt}" width="${w}" height="${h}" loading="lazy" decoding="async">`];
    })());
  }
  let result = html;
  for (const [from, to] of await Promise.all(jobs)) result = result.replace(from, to);
  return result;
}
