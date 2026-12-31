import { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { lengths, walk } from '../lib/walk';
import { readWalk, saveWalk, resumeIndex, setCurrentItem, type Length } from '../lib/playlist';
import { readRate } from '../lib/tts';
import type { SavedDigest } from '../lib/listening';
import { formatClock } from '../lib/timed';
import { isTtsSupported } from '../lib/tts';

export default function Morning({ items }: { items: SavedDigest[] }) {
  const [minutes, setMinutes] = useState(20);
  const [length, setLength] = useState<Length>('brief');
  const [error, setError] = useState('');
  const nav = useNavigate();
  const rate = readRate();
  const { queue, seconds } = useMemo(
    () => walk(items, minutes, rate, length),
    [items, minutes, rate, length],
  );
  const last = readWalk();
  const index = resumeIndex(last, true);
  function start() {
    if (!saveWalk(queue)) {
      setError('No space for a walk. Free some device storage and try again.');
      return;
    }
    setCurrentItem(undefined, true);
    nav('/walk', { state: { start: true } });
  }
  return (
    <>
      {items.length > 0 && (
        <section className="panel story morning">
          <div className="digest-h">Your walk · {rate}×</div>
          <h2>
            {queue.length
              ? queue.length +
                (queue.length === 1 ? ' pick' : ' picks') +
                ' · ' +
                (seconds < 60 ? seconds + ' sec' : formatClock(seconds))
              : 'You’re caught up'}
          </h2>
          {queue[0] && <p>{queue[0].editorial?.highlight || queue[0].episodeTitle}</p>}
          <div className="choices" role="group" aria-label="Walk length">
            {[5, 10, 20, 30, 45].map((m) => (
              <button key={m} aria-pressed={minutes === m} onClick={() => setMinutes(m)}>
                {m}m
              </button>
            ))}
          </div>
          <div className="choices" role="group" aria-label="Detail per episode">
            {(Object.keys(lengths) as Length[]).map((l) => (
              <button key={l} aria-pressed={l === length} onClick={() => setLength(l)}>
                {lengths[l]}
              </button>
            ))}
          </div>
          {queue.length > 0 ? (
            <>
              <details>
                <summary>See the lineup</summary>
                <ol>
                  {queue.map((d) => (
                    <li key={d.guid}>
                      {d.showTitle} · {d.episodeTitle}
                    </li>
                  ))}
                </ol>
              </details>
              {isTtsSupported() ? (
                <button className="btn" onClick={start}>
                  Play my briefing
                </button>
              ) : (
                <p>On-device speech is unavailable. Try the private feed in Settings.</p>
              )}
            </>
          ) : (
            <p>No more unheard picks fit. Try another length or explore the archive.</p>
          )}
          {index >= 0 && (
            <p>
              <Link to="/walk">Resume · {last[index]?.episodeTitle}</Link>
            </p>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
      )}
      <nav className="brief-links">
        <Link to="/archive">Research & archive</Link>
        <Link to="/settings#podcast">Private podcast</Link>
      </nav>
    </>
  );
}
