/**
 * Reads a news post's HTML (as extracted from the original site) into parts for the storybook page:
 * - videos (YouTube facades) become their own parts,
 * - runs of credit lines ("Role: Name", "Produced by Name") become a credits programme, with the short
 *   headings between them ("Additional Artists", "GMCLA Staff") as its groups,
 * - everything else stays as HTML, in order.
 * Nothing is rewritten: credit lines are only split where the text itself has a colon or "… by …".
 */

export type CreditRow = { role?: string; name: string };
export type CreditGroup = { title?: string; rows: CreditRow[] };
export type Part =
  | { kind: 'html'; html: string; tag: string }
  | { kind: 'video'; id: string }
  | { kind: 'credits'; groups: CreditGroup[] };

const BLOCK = /<(h[1-6]|p|div|ul|ol|figure|blockquote)\b[^>]*>[\s\S]*?<\/\1>/g;
const strip = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, '’').replace(/&quot;/g, '"');
// a line with an instrument and a name but a missing colon ("Guitar Max Wagener") in a list of "Bass: …" lines
const INSTRUMENT = /^(guitar|bass|drums|piano|keys|keyboards|saxophone|sax|violin|viola|cello|trumpet|trombone|flute|clarinet|percussion|vocals|harp|organ)\s+(.+)$/i;

/** split one line of text into a credit, or null if it reads as prose */
function credit(line: string, inList: boolean): CreditRow | null {
  const t = decode(line);
  if (!t || t.length > 140 || /https?:|www\.|@/.test(t)) return null;
  const colon = t.match(/^([^:]{2,48}):\s*(.{2,})$/);
  // not a time ("Service 7:00pm") and not a sentence before the colon
  if (colon && !(/\d$/.test(colon[1]) && /^\d/.test(colon[2])) && !/[.!?“”"]/.test(colon[1])) return { role: colon[1].trim(), name: colon[2].trim() };
  const by = t.match(/^([A-Z][^.!?“”"]{1,58}? by)\s+(.{2,})$/);
  if (by && by[1].split(' ').length <= 9) return { role: by[1].trim(), name: by[2].trim() };
  if (inList) {
    const ins = t.match(INSTRUMENT);
    if (ins) return { role: ins[1], name: ins[2].trim() };
  }
  return null;
}

type Raw = { tag: string; html: string; inner: string; lines: string[] };

export function readStory(html: string): Part[] {
  // 1. top-level blocks; loose text between them becomes a paragraph
  const raws: Raw[] = [];
  let at = 0;
  const push = (tag: string, outer: string, inner: string) => {
    const lines = inner.split(/<br\s*\/?>/i).map(strip).filter(Boolean);
    raws.push({ tag, html: outer, inner, lines });
  };
  for (const m of html.matchAll(BLOCK)) {
    const loose = html.slice(at, m.index);
    if (strip(loose)) push('p', `<p>${loose.trim()}</p>`, loose.trim());
    const inner = m[0].replace(/^<[^>]+>/, '').replace(/<\/[a-z0-9]+>$/i, '');
    if (m[1] === 'p' && !strip(inner) && !/<img/i.test(inner)) { at = m.index! + m[0].length; continue; }   // empty <p></p>
    push(m[1], m[0], inner);
    at = m.index! + m[0].length;
  }
  const tail = html.slice(at);
  if (strip(tail)) push('p', `<p>${tail.trim()}</p>`, tail.trim());

  // 2. classify
  type C = { raw: Raw; video?: string; credits?: CreditRow[]; title?: boolean };
  const cs: C[] = raws.map((raw) => {
    const yt = raw.html.match(/data-youtube="([\w-]{6,})"/);
    if (yt && raw.tag === 'div') return { raw, video: yt[1] };
    if (!/^(h[2-6]|p)$/.test(raw.tag) || /<(img|a)\b/i.test(raw.inner)) return { raw };
    const rows = raw.lines.map((l) => credit(l, true));
    const hits = rows.filter(Boolean).length;
    if (hits && hits / raw.lines.length >= 0.6) return { raw, credits: raw.lines.map((l, i) => rows[i] ?? { name: decode(l) }) };
    return { raw };
  });
  // a short line on its own right before a run of credits is that group's title ("Additional Artists")
  cs.forEach((c, i) => {
    const next = cs[i + 1];
    if (!c.credits && !c.video && c.raw.lines.length === 1 && c.raw.lines[0].length <= 40 && !/[.!?:]$/.test(c.raw.lines[0]) && next?.credits) c.title = true;
  });

  // 3. assemble: consecutive credits (and their titles) become one programme
  const parts: Part[] = [];
  type G = CreditGroup & { single: boolean };
  let groups: G[] | null = null;
  const flush = () => {
    if (groups) {
      const n = groups.reduce((s, g) => s + g.rows.length, 0);
      if (n >= 3) parts.push({ kind: 'credits', groups: groups.map(({ title, rows }) => ({ title, rows })) });
      else groups.forEach((g) => parts.push({ kind: 'html', tag: 'p', html: `<p>${[g.title, ...g.rows.map((r) => (r.role ? `${r.role}: ${r.name}` : r.name))].filter(Boolean).join('<br>')}</p>` }));
    }
    groups = null;
  };
  let pendingTitle: string | undefined;
  for (const c of cs) {
    if (c.title) { pendingTitle = decode(c.raw.lines[0]); groups ??= []; continue; }
    if (c.credits) {
      groups ??= [];
      const single = c.raw.lines.length === 1;
      const last = groups[groups.length - 1];
      // single-line credit paragraphs in a row (the album post) share one group
      if (last && last.single && single && !pendingTitle) last.rows.push(...c.credits);
      else groups.push({ title: pendingTitle, rows: c.credits, single });
      pendingTitle = undefined;
      continue;
    }
    flush();
    pendingTitle = undefined;
    if (c.video) parts.push({ kind: 'video', id: c.video });
    else parts.push({ kind: 'html', tag: c.raw.tag, html: c.raw.html });
  }
  flush();
  return parts;
}

/** "Valley Opera & Performing Arts - The Wizard and I" → kicker + main (for two-size headlines) */
export function splitTitle(title: string): { kicker?: string; main: string } {
  const m = title.match(/^(.{6,60}?)\s+[-–—]\s+(.+)$/) ?? title.match(/^(.{6,60}?):\s+(.+)$/);
  return m ? { kicker: m[1].trim(), main: m[2].trim() } : { main: title };
}
