// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Redis } from '@upstash/redis';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  activeToken,
  byteRange,
  editions,
  feedUrl,
  matches,
  newToken,
  publish,
  rss,
  tokenKey,
  chunkBytes,
} from '../api/_lib/publication';
import { validFindings } from '../api/_lib/anthropic';
import { parseFeed } from '../src/lib/rss';
import type { OvernightItem } from '../src/types';
import handler from '../api/podcast';
import { redis } from '../api/_lib/redis';
vi.mock('../api/_lib/redis', () => ({ redis: vi.fn() }));
const row: OvernightItem = {
  guid: '1',
  episodeTitle: 'X',
  showTitle: 'Show',
  feedUrl: 'https://show.test',
  tldr: 'One idea.',
  digestedAt: 1,
};
let db: Redis;
const token = newToken();
const audio = Buffer.alloc(chunkBytes + 500, 23);
audio.write('ID3');
beforeEach(() => {
  const values = new Map<string, unknown>();
  db = {
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, v: unknown, opts?: { nx?: boolean }) => {
      if (opts?.nx && values.has(key)) return null;
      values.set(key, v);
      return 'OK';
    },
    del: async (key: string) => values.delete(key),
  } as unknown as Redis;
  vi.mocked(redis).mockReturnValue(db);
  for (const [key, value] of Object.entries({
    PODCAST_FEED_TOKEN: token,
    PODCAST_ORIGIN: 'https://radio.test',
    VERCEL_ENV: 'production',
    OWNER_CODE: 'owner',
    ANTHROPIC_API_KEY: 'test',
    ASSEMBLYAI_API_KEY: 'test',
  }))
    vi.stubEnv(key, value);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo, init: RequestInit) => {
      const data = JSON.parse(String(init.body));
      if (String(input).includes('assemblyai')) {
        expect(data).toMatchObject({
          input: 'Listen up.',
          response_format: 'mp3',
          voice: 'aai-kyla',
        });
        return new Response(audio);
      }
      expect(data.model).toBe('claude-opus-5-6');
      expect(JSON.stringify(data)).not.toContain('https://show.test');
      return Response.json({
        model: data.model,
        usage: { input_tokens: 56, output_tokens: 25 },
        stop_reason: 'end_turn',
        content: [
          {
            type: 'text',
            text: JSON.stringify({ title: 'One & <two>', script: 'Listen up.', findings: [] }),
          },
        ],
      });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
async function request(file: string, range?: string, method = 'GET', key = token) {
  const headers: Record<string, unknown> = {};
  let status = 0,
    body: Buffer | undefined;
  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    setHeader(k: string, v: unknown) {
      headers[k] = v;
    },
    end(b?: Buffer) {
      body = b;
    },
  };
  await handler(
    { method, headers: { range }, query: { file, token: key } } as unknown as VercelRequest,
    res as unknown as VercelResponse,
  );
  return { status, body, headers };
}
it('only provisioned production can initialize and revocation survives redeploys', async () => {
  vi.stubEnv('VERCEL_ENV', 'preview');
  expect(await activeToken(db)).toBe('');
  vi.stubEnv('VERCEL_ENV', 'production');
  expect(matches(await activeToken(db), token)).toBe(true);
  expect(matches(token, 'wrong')).toBe(false);
  await db.set(tokenKey, 'disabled');
  expect(await activeToken(db)).toBe('');
  expect((await request('feed.xml')).status).toBe(404);
});
it('publishes only once, advertises an escaped private RSS feed and supports seeking across chunks', async () => {
  await Promise.all([publish(db, [row]), publish(db, [row])]);
  await publish(db, [row]);
  expect(fetch).toHaveBeenCalledTimes(2);
  const all = await editions(db);
  expect(all.length).toBe(1);
  const feed = rss('https://radio.test', token, all);
  expect(feed).toContain('<itunes:block>Yes</itunes:block>');
  expect(feed).toContain('One &amp; &lt;two&gt;');
  expect(feed).not.toContain(row.feedUrl);
  const file = all[0]!.day + '.mp3';
  expect(parseFeed(feed, feedUrl(token)).episodes[0]?.audioUrl).toBe(
    feedUrl(token).replace('feed.xml', file),
  );
  expect((await request('feed.xml')).body?.toString()).toBe(feed);
  expect((await request(file, undefined, 'GET', 'wrong')).status).toBe(404);
  const sample = await request(file, 'bytes=383995-384010');
  expect(sample.status).toBe(206);
  expect(sample.body?.equals(audio.subarray(383995, 384011))).toBe(true);
  expect(sample.headers['Content-Range']).toBe('bytes 383995-384010/384500');
  expect((await request(file, undefined, 'HEAD')).body).toBeUndefined();
  expect((await request(file, 'bytes=384500-')).status).toBe(416);
  await db.set(tokenKey, newToken());
  expect((await request(file)).status).toBe(404);
  expect((await request('feed.xml')).status).toBe(404);
});
it('keeps a failed audio upload out of the feed and releases the lock', async () => {
  const fetcher = vi.mocked(fetch);
  const real = fetcher.getMockImplementation()!;
  fetcher.mockImplementationOnce(real).mockResolvedValueOnce(new Response('err', { status: 400 }));
  await expect(publish(db, [row])).rejects.toThrow('Narration failed');
  expect(await editions(db)).toEqual([]);
  await publish(db, [row]);
  expect(await editions(db)).toHaveLength(1);
});
it('handles suffix, truncated and malformed range requests', () => {
  expect(byteRange('bytes=-4', 10)).toEqual([6, 9]);
  expect(byteRange('bytes=3-99', 10)).toEqual([3, 9]);
  for (const s of ['bytes=5-2', 'bytes=-', 'bytes=-0', 'bytes=3-5,9-10'])
    expect(byteRange(s, 10)).toBeNull();
});
it('requires two distinct real sources for disagreement and change', () => {
  expect(
    validFindings(
      [
        { kind: 'change', text: 'x', sources: [1, 1, 19] },
        { kind: 'disagreement', text: 'y', sources: [0, 1, 2] },
      ],
      2,
    ),
  ).toEqual([{ kind: 'disagreement', text: 'y', sources: [0, 1] }]);
});
