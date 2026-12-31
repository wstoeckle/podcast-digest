import type { VercelRequest, VercelResponse } from '@vercel/node';
import { access } from './_lib/access.js';
import { redis } from './_lib/redis.js';
import { jsonBody, methodNotAllowed, str } from './_lib/http.js';
import { rateLimit, tooMany } from './_lib/ratelimit.js';
import {
  activeToken,
  editions,
  feedUrl,
  newToken,
  profile,
  profileKey,
  publish,
  tokenKey,
} from './_lib/publication.js';
import { readyItems } from './overnight.js';
import { synthesize } from './_lib/anthropic.js';
import type { ResearchSource } from '../src/types.js';

export default async function briefing(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  const cron =
    req.method === 'GET' &&
    !!process.env.CRON_SECRET &&
    req.headers.authorization === 'Bearer ' + process.env.CRON_SECRET;
  if (!process.env.OWNER_CODE?.trim() || (!cron && !access(req).owner))
    return res.status(403).json({ error: 'Enter your owner code in Settings.' });
  if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed(res, 'GET, POST');
  const kv = redis();
  if (!kv) return res.status(503).json({ error: 'Private briefings need Redis.' });
  try {
    let message = '';
    if (cron) {
      const rows = await readyItems(kv, true);
      message = await publish(kv, rows);
      return res.status(200).json({ message });
    }
    if (req.method === 'POST') {
      const body = jsonBody(req);
      const rl = await rateLimit(req, { name: 'briefing', perHour: 12, globalPerHour: 24 });
      if (rl && !rl.ok) return tooMany(res, rl);
      const focus = str(body.focus)?.slice(0, 2000) ?? '';
      const questions = str(body.questions)?.slice(0, 2000) ?? '';
      switch (body.action) {
        case 'compare': {
          if (!process.env.ANTHROPIC_API_KEY)
            return res.status(503).json({ error: 'A server Claude key is required.' });
          if (
            !Array.isArray(body.sources) ||
            body.sources.length < 1 ||
            body.sources.length > 20 ||
            JSON.stringify(body.sources).length > 100000
          )
            return res.status(400).json({ error: 'Select up to 20 smaller digests.' });
          const sources: ResearchSource[] = body.sources.map((row) => ({
            title: str(row?.title)?.slice(0, 300) ?? '',
            show: str(row?.show)?.slice(0, 200) ?? '',
            summary: str(row?.summary)?.slice(0, 2600) ?? '',
            date: str(row?.date)?.slice(0, 30),
            claims: Array.isArray(row?.claims)
              ? row.claims
                  .slice(0, 5)
                  .map((c: Record<string, unknown>) => ({
                    claim: str(c?.claim)?.slice(0, 500) ?? '',
                    evidence: str(c?.evidence)?.slice(0, 350) ?? '',
                  }))
              : [],
          }));
          return res
            .status(200)
            .json(
              await synthesize(
                sources,
                focus,
                questions,
                sources.length,
                process.env.ANTHROPIC_API_KEY,
              ),
            );
        }
        case 'profile':
          await kv.set(profileKey, { focus, questions });
          message = 'Saved for future briefings.';
          break;
        case 'disable':
          await kv.set(tokenKey, 'disabled');
          message = 'Feed disabled. Previous links no longer work.';
          break;
        case 'rotate':
          await kv.set(tokenKey, newToken());
          message = 'Subscribe again with your new link.';
          break;
        case 'enable':
          if (!(await activeToken(kv))) await kv.set(tokenKey, newToken());
          message = await publish(kv, await readyItems(kv, true));
          break;
        case 'publish':
          message = await publish(kv, await readyItems(kv, true));
          break;
        default:
          return res.status(400).json({ error: 'Unknown command.' });
      }
    }
    const token = await activeToken(kv);
    return res
      .status(200)
      .json({
        url: token ? feedUrl(token) : null,
        ...(await profile(kv)),
        editions: await editions(kv),
        message,
      });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'briefing_failed',
        status: (err as { status?: number })?.status,
        stage:
          err instanceof Error && err.message.startsWith('Narration failed')
            ? err.message
            : 'generation or storage',
      }),
    );
    return res
      .status(502)
      .json({
        error:
          'Could not finish the briefing. Check provider access and try again. Saved episodes are unaffected.',
      });
  }
}
