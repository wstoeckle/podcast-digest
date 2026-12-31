import { useState } from 'react';
import { lengths, verdicts } from '../lib/walk';
import type { Length } from '../lib/playlist';
import type { Digest } from '../types';
import { digestSpeechText } from '../lib/playlist';
import ListenPlayer from './ListenPlayer';
import TimeChip from './TimeChip';

export default function DigestView({
  guid,
  digest,
  sourceLabel,
  onComplete,
  onSeek,
}: {
  guid: string;
  digest: Digest;
  onComplete?: (() => void) | undefined;
  sourceLabel?: string;
  /** Plays the episode from a time; set when the episode audio is available. */
  onSeek?: ((seconds: number) => void) | undefined;
}) {
  const [length, setLength] = useState<Length>('brief');
  const ed = digest.editorial;
  const best = ed?.claims[0];
  const timedOutline = digest.outline?.some((s) => s.start !== undefined) ?? false;

  return (
    <>
      {ed && (
        <section className="panel story">
          <div className="digest-h">
            {verdicts[ed.verdict]}{' '}
            {best?.start !== undefined && <TimeChip seconds={best.start} onSeek={onSeek} />}
          </div>
          <h2>{ed.highlight}</h2>
          <p>{ed.reason}</p>
          <small className="muted">{digest.model}</small>
        </section>
      )}
      <section className="panel">
        <div className="digest-h">TLDR</div>
        <p className="tldr">{digest.tldr}</p>
      </section>

      <section className="panel">
        {ed && (
          <div className="choices">
            {(Object.keys(lengths) as Length[]).map((l) => (
              <button key={l} aria-pressed={length === l} onClick={() => setLength(l)}>
                {lengths[l]}
              </button>
            ))}
          </div>
        )}
        <ListenPlayer
          storageKey={guid + ':' + length}
          text={digestSpeechText({ ...digest, length })}
          onComplete={onComplete}
        />
      </section>

      {ed && ed.claims.length > 0 && (
        <section className="panel">
          <div className="digest-h">Claims & evidence</div>
          {ed.claims.map((c, i) => (
            <details key={i}>
              <summary>{c.claim}</summary>
              <blockquote>{c.evidence}</blockquote>
              {c.start !== undefined && <TimeChip seconds={c.start} onSeek={onSeek} />}
            </details>
          ))}
        </section>
      )}
      {digest.bullets.length > 0 && (
        <section className="panel">
          <div className="digest-h">Key points</div>
          <ul className="bullets">
            {digest.bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </section>
      )}

      {digest.quotes && digest.quotes.length > 0 && (
        <section className="panel">
          <div className="digest-h">In their words</div>
          <ul className="quotes">
            {digest.quotes.map((q, i) => (
              <li key={i}>
                <blockquote className="quote">{q.text}</blockquote>
                {q.start !== undefined && (
                  <div className="quote-time">
                    <TimeChip seconds={q.start} onSeek={onSeek} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {digest.outline && digest.outline.length > 0 && (
        <section className="panel">
          <div className="digest-h">Episode outline</div>
          <ol className={timedOutline ? 'outline timed' : 'outline'}>
            {digest.outline.map((s, i) => (
              <li key={i}>
                {s.start !== undefined && <TimeChip seconds={s.start} onSeek={onSeek} />}
                <span className="seg-title">{s.title}</span>
                {s.summary && <span className="seg-summary"> — {s.summary}</span>}
              </li>
            ))}
          </ol>
        </section>
      )}

      {(digest.topics.length > 0 || sourceLabel) && (
        <section className="panel">
          {digest.topics.length > 0 && (
            <>
              <div className="digest-h">Topics</div>
              <div className="topics">
                {digest.topics.map((t, i) => (
                  <span className="chip" key={i}>
                    {t}
                  </span>
                ))}
              </div>
            </>
          )}
          {sourceLabel && (
            <p className="muted" style={{ fontSize: '0.82rem', marginTop: '0.8rem' }}>
              Transcript {sourceLabel}.
            </p>
          )}
        </section>
      )}
    </>
  );
}
