/**
 * Reads an event's HTML (from the original events calendar) for the event page:
 * - lines with a time ("Dinner & Special Service 7:00pm", "In-Person Reception / 5 PM Pacific") become cues
 *   of the evening's running order; the other times on the same line (other time zones) stay with the cue,
 * - lines or blocks that only repeat the date are dropped (the date is on the ticket),
 * - the first remaining text is the announcement (lead); videos and credits come from readStory,
 * - without any time in the text, the cues are the listed start (and end) of the event.
 * Only the original wording is used: a cue's label is the text that stood next to its time.
 */
import { readStory, type Part } from './story';
import { parts as dateParts } from './content';

export type Cue = { time: string; zone?: string; label: string; note: string[]; zones: string[] };

const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const TIME = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?(?![a-z])(?:\s+(Pacific|Mountain|Central|Eastern|PST|PDT|PT|MST|MT|CST|CT|EST|EDT|ET)\b)?/gi;
const HAS_TIME = new RegExp(TIME.source, 'i');   // non-global: .test keeps no position
const DATE_ONLY = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+)?(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}$/i;

const fmt = (h: string, m: string | undefined, ap: string) => `${Number(h)}${m ? `:${m}` : ''} ${ap.toLowerCase()}m`;
const minutes = (t: string) => {
  const m = t.match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])m/i);
  if (!m) return -1;
  return ((Number(m[1]) % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + Number(m[2] ?? 0);
};

export function readEvening(html: string, start: string, end?: string | null) {
  const story = readStory(html);
  const cues: Cue[] = [];
  const rest: Part[] = [];
  for (const part of story) {
    if (part.kind !== 'html' || !/^(h[2-6]|p)$/.test(part.tag)) { rest.push(part); continue; }
    const inner = part.html.replace(/^<[^>]+>/, '').replace(/<\/[a-z0-9]+>$/i, '');
    const lines = inner.split(/<br\s*\/?>/i).map(strip).filter(Boolean).filter((l) => !DATE_ONLY.test(l));
    if (!lines.length) continue;                       // the block only repeated the date
    const at = lines.findIndex((l) => HAS_TIME.test(l));
    if (at < 0) { rest.push(part); continue; }
    const line = lines[at];
    TIME.lastIndex = 0;
    const found = [...line.matchAll(TIME)];
    const left = line.replace(TIME, '').replace(/[•·|]/g, ' ').replace(/^\s*at\b/i, '').replace(/\s+/g, ' ').trim();
    const others = lines.filter((_, k) => k !== at);
    const label = left || others.shift() || '';
    const [first, ...more] = found;
    cues.push({
      time: fmt(first[1], first[2], first[3]), zone: first[4], label, note: others,
      zones: more.map((m) => `${fmt(m[1], m[2], m[3])}${m[4] ? ` ${m[4]}` : ''}`),
    });
  }
  // no times in the text: the listed start and end of the evening
  const s = dateParts(start), e = end ? dateParts(end) : null;
  if (!cues.length && s?.time) cues.push({ time: s.time, label: 'The evening begins', note: [], zones: [] });
  const last = cues.length ? minutes(cues[cues.length - 1].time) : -1;
  if (e?.time && e.time !== s?.time && minutes(e.time) > last) cues.push({ time: e.time, label: 'The evening ends', note: [], zones: [] });

  const leadAt = rest.findIndex((p) => p.kind === 'html');
  const lead = leadAt === 0 ? (rest.shift() as Extract<Part, { kind: 'html' }>) : null;
  return { lead, cues, rest };
}
