import postsData from '../content/posts.json';
import eventsData from '../content/events.json';
import aboutData from '../content/about.json';
import albumData from '../content/album.json';
import seriesData from '../content/series.json';
import testimonialsData from '../content/testimonials.json';
import galleryData from '../content/gallery.json';

export type Post = (typeof postsData)[number];
export type Event = (typeof eventsData)[number];

export const posts = postsData;
export const events = eventsData;
export const about = aboutData;
export const album = albumData;
export const series = seriesData;
export type Episode = (typeof seriesData.episodes)[number];
/** Episodes that are out (have a video), newest first; and the one to feature. */
export const releasedEpisodes = seriesData.episodes.filter((e) => !!e.youtube).sort((a, b) => b.n - a.n);
export const latestEpisode = releasedEpisodes[0];
export const testimonials = testimonialsData;
export const gallery = galleryData;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Parse the wall-clock parts of an ISO string (ignores the offset: events are listed in local venue time). */
export function parts(iso?: string | null) {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const hh = m[4] ? +m[4] : null, mm = m[5] ? +m[5] : 0;
  const time = hh === null ? '' : `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
  return { y, mo, d, day: DAYS[dow], month: MONTHS[mo - 1], mon: MONTHS[mo - 1].slice(0, 3), time };
}

export const fmtDate = (iso?: string | null) => {
  const p = parts(iso);
  return p ? `${p.month} ${p.d}, ${p.y}` : '';
};

export const isPast = (iso?: string | null) => !!iso && new Date(iso).getTime() < Date.now();

export function neighbours<T>(list: T[], i: number) {
  return { prev: i > 0 ? list[i - 1] : null, next: i < list.length - 1 ? list[i + 1] : null };
}
