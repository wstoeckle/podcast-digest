import type { OvernightItem, Verdict } from '../types';
import { digestSpeechText, estimateListenSec, type Length } from './playlist';
import { readDigests, readInterests, rememberDigest, type SavedDigest } from './listening';
import { normalizeForMatch } from './digestPrompt';

export const verdicts: Record<Verdict, string> = {
  full: 'Listen in full',
  jump: 'Jump to the best moment',
  digest: 'Digest is enough',
  skip: 'Skip',
};
export const lengths: Record<Length, string> = {
  glance: 'Glance',
  brief: 'Brief',
  deep: 'Deep dive',
};

export function importMorning(items: OvernightItem[]) {
  const known = new Map(readDigests().map((d) => [d.guid, d]));
  for (const row of [...items].reverse()) {
    const old = known.get(row.guid);
    if (old && (!old.overnight || old.editorial || !row.digest?.editorial)) continue;
    const d = row.digest;
    rememberDigest(
      {
        guid: row.guid,
        feedUrl: row.feedUrl,
        episodeTitle: row.episodeTitle,
        showTitle: row.showTitle,
        artwork: row.artwork,
        tldr: d?.tldr ?? row.tldr,
        bullets: d?.bullets ?? [],
        topics: d?.topics ?? [],
        editorial: d?.editorial,
        model: d?.model,
        publishedAt: row.publishedAt,
        overnight: true,
      },
      row.digestedAt,
    );
  }
  return readDigests();
}
export function questions() {
  try {
    return localStorage.getItem('pd.questions') || '';
  } catch {
    return '';
  }
}
export function setQuestions(text: string) {
  try {
    localStorage.setItem('pd.questions', text);
  } catch {
    /* Private browsing */
  }
}
function terms(s: string) {
  return new Set(
    normalizeForMatch(s)
      .split(' ')
      .filter(
        (t) =>
          t.length >= 2 &&
          ![
            'the',
            'for',
            'and',
            'this',
            'why',
            'how',
            'with',
            'what',
            'about',
            'their',
            'from',
            'they',
            'that',
            'are',
            'has',
            'was',
            'who',
          ].includes(t),
      ),
  );
}
export function match(text: string, query: string) {
  const words = terms(text);
  return [...terms(query)].filter((t) => words.has(t)).length;
}
export function searchable(d: SavedDigest) {
  return [
    d.episodeTitle,
    d.showTitle,
    d.tldr,
    ...d.bullets,
    ...d.topics,
    ...(d.editorial?.claims.flatMap((c) => [c.claim, c.evidence]) ?? []),
  ].join(' ');
}
function overlaps(a: string, b: string) {
  const left = terms(a),
    right = terms(b);
  const common = [...left].filter((t) => right.has(t)).length;
  return common >= 4 && common / Math.max(left.size, right.size) >= 0.72;
}
function ideas(d: SavedDigest) {
  return d.editorial?.claims.length ? d.editorial.claims.map((c) => c.claim) : [d.tldr];
}
// Rank locally so opening Home never sends a private listening history to a model.
export function walk(
  items: SavedDigest[],
  minutes: number,
  rate: number,
  length: Length,
  focus = readInterests() + ' ' + questions(),
) {
  const seen = items
    .filter((d) => d.heardAt)
    .slice(0, 30)
    .flatMap(ideas);
  const liked = items
    .filter((d) => d.feedback === 1)
    .map((d) => d.topics.join(' '))
    .join(' ');
  const ranked = items
    .filter((d) => !d.heardAt && d.feedback !== -1 && d.editorial?.verdict !== 'skip')
    .map((d) => ({
      d,
      score:
        match(searchable(d), focus) * 3 +
        match(d.topics.join(' '), liked) +
        (d.feedback === 1 ? 5 : 0) +
        (d.overnight ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score || b.d.addedAt - a.d.addedAt);
  const queue: SavedDigest[] = [];
  let seconds = 0;
  for (const { d } of ranked) {
    const claims = ideas(d);
    if (claims.every((c) => seen.some((s) => overlaps(c, s)))) continue;
    const item = { ...d, length };
    const cost = estimateListenSec(digestSpeechText(item), rate);
    if (!cost || seconds + cost > minutes * 60) continue;
    queue.push(item);
    seen.push(...claims);
    seconds += cost;
  }
  return { queue, seconds };
}
