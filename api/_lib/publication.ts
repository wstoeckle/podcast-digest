import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Redis } from '@upstash/redis';
import type { Edition, ResearchSource, OvernightItem } from '../../src/types.js';
import { synthesize } from './anthropic.js';
import { resolveModel, DEFAULT_OVERNIGHT_MODEL } from './claudeConfig.js';
import { episodeId } from './overnight.js';

const DAY = 86400;
const prefix = 'brief:1:';
export const profileKey = prefix + 'profile';
export const tokenKey = prefix + 'token';
const issueKey = prefix + 'issues';
const lockKey = prefix + 'publishing';
export const audioKey = (day: string, part: number) => prefix + 'audio:' + day + ':' + part;
export const chunkBytes = 384000;
export const newToken = () => randomBytes(32).toString('hex');
export const origin = () =>
  new URL(
    process.env.PODCAST_ORIGIN ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL
        : 'http://localhost:3000'),
  ).origin;
export const feedUrl = (token: string) => origin() + '/private/' + token + '/feed.xml';
export function matches(token: string, provided: unknown) {
  return (
    !!token &&
    typeof provided === 'string' &&
    /^[a-f0-9]{64}$/.test(provided) &&
    token.length === 64 &&
    timingSafeEqual(Buffer.from(token, 'ascii'), Buffer.from(provided, 'ascii'))
  );
}
// The configured initial token never supersedes a rotation or an explicit disable.
export async function activeToken(kv: Redis) {
  const value = await kv.get<string>(tokenKey);
  if (value !== null) return value === 'disabled' ? '' : value;
  const initial = process.env.PODCAST_FEED_TOKEN;
  if (
    !initial ||
    !matches(initial, initial) ||
    !process.env.OWNER_CODE ||
    process.env.VERCEL_ENV !== 'production'
  )
    return '';
  await kv.set(tokenKey, initial, { nx: true });
  const current = await kv.get<string>(tokenKey);
  return current === 'disabled' ? '' : (current ?? '');
}
export async function editions(kv: Redis) {
  const entries = (await kv.get<Edition[]>(issueKey)) ?? [];
  return entries.filter((x) => Date.now() - x.created < 7 * DAY * 1000);
}
export async function profile(kv: Redis) {
  return (
    (await kv.get<{ focus: string; questions: string }>(profileKey)) ?? { focus: '', questions: '' }
  );
}
function source(row: OvernightItem): ResearchSource {
  const d = row.digest;
  return {
    title: row.episodeTitle.slice(0, 300),
    show: row.showTitle.slice(0, 200),
    date: row.publishedAt,
    summary: [row.tldr, ...(d?.bullets ?? [])].join(' ').slice(0, 2600),
    claims: d?.editorial?.claims ?? [],
  };
}
export async function narrate(input: string, key: string) {
  const result = await fetch('https://tts.us.assemblyai.com/v1/openai/audio/speech', {
    method: 'POST',
    signal: AbortSignal.timeout(120000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.ASSEMBLYAI_TTS_MODEL?.trim() || 'assemblyai-tts-1-1',
      voice: process.env.ASSEMBLYAI_VOICE?.trim() || 'aai-kyla',
      input,
      response_format: 'mp3',
    }),
  });
  if (!result.ok) throw new Error('Narration failed (' + result.status + ')');
  const data = Buffer.from(await result.arrayBuffer());
  if (
    data.length < 1000 ||
    data.length > 4200000 ||
    !(data.toString('ascii', 0, 3) === 'ID3' || (data[0] === 255 && ((data[1] ?? 0) & 224) === 224))
  )
    throw new Error('Invalid MP3');
  return data;
}

// Never publish a partial upload. Chunks fit small Redis request limits.
// Each UTC day gets at most one immutable edition, even across cron retries.
export async function publish(kv: Redis, rows: OvernightItem[]) {
  const token = await activeToken(kv);
  if (!token) return 'Private feed is off.';
  const day = new Date().toISOString().slice(0, 10);
  const claude = process.env.ANTHROPIC_API_KEY;
  const tts = process.env.ASSEMBLYAI_API_KEY;
  if (!claude || !tts) throw new Error('Missing narration or Claude key');
  if (!(await kv.set(lockKey, day, { nx: true, ex: 300 })))
    return 'A briefing is already in progress.';
  try {
    const previous = await editions(kv);
    if (previous.some((e) => e.day === day)) return 'Today’s briefing is ready.';
    const seen = new Set(previous.flatMap((e) => e.covered));
    const picks = rows
      .filter((r) => {
        const id = episodeId(r.guid);
        if (seen.has(id) || r.digest?.editorial?.verdict === 'skip') return false;
        seen.add(id);
        return true;
      })
      .slice(0, 8);
    if (!picks.length) return 'Waiting for new episodes worth covering.';
    const { focus, questions } = await profile(kv);
    const history = previous.flatMap((e) => e.sources.slice(0, e.covered.length)).slice(0, 12);
    const report = await synthesize(
      [...picks.map(source), ...history],
      focus,
      questions,
      picks.length,
      claude,
      resolveModel(process.env.OVERNIGHT_MODEL, DEFAULT_OVERNIGHT_MODEL),
    );
    const audio = await narrate(report.script, tts);
    for (let i = 0; i * chunkBytes < audio.length; i++) {
      await kv.set(
        audioKey(day, i),
        audio.subarray(i * chunkBytes, (i + 1) * chunkBytes).toString('base64'),
        { ex: 8 * DAY },
      );
    }
    if ((await activeToken(kv)) !== token) return 'Feed settings changed. Try again.';
    const issue: Edition = {
      ...report,
      day,
      created: Date.now(),
      bytes: audio.length,
      covered: picks.map((x) => episodeId(x.guid)),
    };
    await kv.set(issueKey, [issue, ...previous].slice(0, 7), { ex: 8 * DAY });
    console.log(
      JSON.stringify({ event: 'briefing_ready', day, count: picks.length, bytes: audio.length }),
    );
    return 'Your briefing is ready.';
  } finally {
    await kv.del(lockKey);
  }
}
function xml(s: string) {
  return s
    .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
export function rss(base: string, token: string, issues: Edition[]) {
  const root = xml(base + '/private/' + token + '/');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom"><channel>' +
    '<title>Podcast Digest · My morning briefing</title><description>New ideas from the shows you chose. Summarized and narrated by AI.</description>' +
    '<link>' +
    xml(base) +
    '/</link><language>en-us</language><itunes:author>Podcast Digest</itunes:author><itunes:block>Yes</itunes:block><itunes:explicit>false</itunes:explicit>' +
    '<itunes:image href="' +
    xml(base) +
    '/icons/icon-512.png"/><atom:link href="' +
    root +
    'feed.xml" rel="self" type="application/rss+xml"/>' +
    issues
      .map(
        (e) =>
          '<item><title>' +
          xml(e.title) +
          '</title><guid isPermaLink="false">podcast-digest-' +
          e.day +
          '</guid><pubDate>' +
          new Date(e.created).toUTCString() +
          '</pubDate>' +
          '<description>' +
          xml(
            e.script +
              '\n\nSources\n' +
              e.sources
                .slice(0, e.covered.length)
                .map((s) => s.show + ' — ' + s.title)
                .join('\n'),
          ) +
          '</description>' +
          '<link>' +
          xml(base) +
          '/archive?day=' +
          e.day +
          '</link>' +
          '<enclosure url="' +
          root +
          e.day +
          '.mp3" length="' +
          e.bytes +
          '" type="audio/mpeg"/></item>',
      )
      .join('') +
    '</channel></rss>'
  );
}
export function byteRange(value: string | undefined, size: number) {
  if (!value) return [0, size - 1] as const;
  const m = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!m || (!m[1] && !m[2])) return null;
  const first = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const last = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return first <= last ? ([first, last] as const) : null;
}
