import type { VercelRequest, VercelResponse } from '@vercel/node';
import { redis } from './_lib/redis.js';
import {
  activeToken,
  editions,
  audioKey,
  byteRange,
  chunkBytes,
  matches,
  origin,
  publish,
  rss,
} from './_lib/publication.js';
import { readyItems } from './overnight.js';

export default async function podcast(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (!['GET', 'HEAD'].includes(req.method ?? '')) return res.status(405).end();
  if (!process.env.OWNER_CODE?.trim() || process.env.VERCEL_ENV === 'preview')
    return res.status(404).end();
  const kv = redis();
  if (!kv) return res.status(503).end();
  try {
    const token = await activeToken(kv);
    if (!matches(token, req.query.token)) return res.status(404).end();
    let all = await editions(kv);
    const file = req.query.file;
    if (file === 'feed.xml') {
      // A deployment can explicitly provision its first edition. A valid subscriber
      // can trigger that initial run only once. Further polling is always read-only.
      if (
        req.method === 'GET' &&
        !all.length &&
        token === process.env.PODCAST_FEED_TOKEN &&
        (await kv.set('brief:1:started', true, { nx: true }))
      ) {
        await publish(kv, await readyItems(kv));
        all = await editions(kv);
      }
      const body = Buffer.from(rss(origin(), token, all));
      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
      res.setHeader('Content-Length', body.length);
      return res.status(200).end(req.method === 'HEAD' ? undefined : body);
    }
    const issue = all.find((x) => x.day + '.mp3' === file);
    if (!issue) return res.status(404).end();
    const size = issue.bytes;
    const range = byteRange(req.headers.range, size);
    res.setHeader('Accept-Ranges', 'bytes');
    if (!range) {
      res.setHeader('Content-Range', 'bytes */' + size);
      return res.status(416).end();
    }
    const [first, last] = range;
    const start = Math.floor(first / chunkBytes);
    const parts: Buffer[] = [];
    if (req.method !== 'HEAD') {
      for (let i = start; i <= Math.floor(last / chunkBytes); i++) {
        const part = await kv.get<string>(audioKey(issue.day, i));
        if (!part) return res.status(503).end();
        parts.push(Buffer.from(part, 'base64'));
      }
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', last - first + 1);
    if (req.headers.range)
      res.setHeader('Content-Range', 'bytes ' + first + '-' + last + '/' + size);
    return res
      .status(req.headers.range ? 206 : 200)
      .end(
        req.method === 'HEAD'
          ? undefined
          : Buffer.concat(parts).subarray(
              first - start * chunkBytes,
              last - start * chunkBytes + 1,
            ),
      );
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'podcast_failed',
        status: (err as { status?: number })?.status,
        stage:
          err instanceof Error && err.message.startsWith('Narration failed')
            ? err.message
            : 'generation or storage',
      }),
    );
    return res.status(503).end();
  }
}
