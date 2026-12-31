import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { readDigests, feedback, readInterests, type SavedDigest } from '../lib/listening';
import { importMorning, questions, searchable, setQuestions, verdicts, match } from '../lib/walk';
import { isOvernightOn } from '../lib/overnight';
import { compareSources, getOvernight, getPodcast } from '../net/api';
import type { Briefing, FeedSettings, ResearchSource } from '../types';
import { bookmark } from '../lib/tts';
import { formatClock } from '../lib/timed';
import { formatDate } from '../lib/format';
import ListenPlayer from '../components/ListenPlayer';

function source(d: SavedDigest): ResearchSource {
  return {
    title: d.episodeTitle,
    show: d.showTitle,
    date: d.publishedAt,
    summary: [d.tldr, ...d.bullets].join(' ').slice(0, 2000),
    claims: d.editorial?.claims ?? [],
  };
}
function episode(d: SavedDigest) {
  return d.feedUrl
    ? '/episode?feed=' + encodeURIComponent(d.feedUrl) + '&guid=' + encodeURIComponent(d.guid)
    : undefined;
}
const labels = {
  idea: 'Key idea',
  change: 'What changed',
  disagreement: 'Where they disagree',
  answer: 'Research answer',
};
function Report({ report, items }: { report: Briefing; items: SavedDigest[] }) {
  return (
    <>
      {report.findings.map((f, i) => (
        <article className="finding" key={i}>
          <div className="digest-h">{labels[f.kind]}</div>
          <p>{f.text}</p>
          {f.sources.map((n) => {
            const s = report.sources[n];
            if (!s) return null;
            const d = items.find((x) => x.episodeTitle === s.title && x.showTitle === s.show);
            const href = d && episode(d);
            return (
              <details key={n}>
                <summary>
                  {s.show} · {s.title}
                </summary>
                <p>{s.summary}</p>
                {s.claims.map((c, j) => (
                  <blockquote key={j}>{c.evidence}</blockquote>
                ))}
                {href && <Link to={href}>Open episode →</Link>}
              </details>
            );
          })}
        </article>
      ))}
      <details>
        <summary>Read the script · {report.model}</summary>
        <p>{report.script}</p>
      </details>
    </>
  );
}

export default function Archive() {
  const [params] = useSearchParams();
  const [items, setItems] = useState(readDigests);
  const [feed, setFeed] = useState<FeedSettings>();
  const [day, setDay] = useState(params.get('day') ?? '');
  const [query, setQuery] = useState('');
  const [research, setResearch] = useState(questions);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Briefing>();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let live = true;
    void getPodcast()
      .then((s) => {
        if (live) setFeed(s);
      })
      .catch(() => {});
    if (isOvernightOn())
      void getOvernight()
        .then((s) => {
          if (live) setItems(importMorning(s.items));
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const edition = feed?.editions.find((e) => e.day === day) ?? feed?.editions[0];
  const filtered = items.filter((d) =>
    searchable(d).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const selected = [...filtered]
    .sort((a, b) => match(searchable(b), research) - match(searchable(a), research))
    .slice(0, 20);
  async function compare() {
    setBusy(true);
    setNote('');
    setReport(undefined);
    try {
      setReport(await compareSources(selected.map(source), readInterests(), research));
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="story">
      <Link to="/" className="back-link">
        ← Home
      </Link>
      <h1>Research & archive</h1>
      {edition && feed?.url && (
        <section className="panel">
          <select
            aria-label="Daily edition"
            value={edition.day}
            onChange={(e) => setDay(e.target.value)}
          >
            {feed.editions.map((d) => (
              <option key={d.day} value={d.day}>
                {formatDate(new Date(d.created).toISOString())}
              </option>
            ))}
          </select>
          <h2>{edition.title}</h2>
          <audio
            key={edition.day}
            controls
            preload="metadata"
            onLoadedMetadata={(e) => {
              const sec = bookmark('edition:' + edition.day);
              if (sec > 0 && sec < e.currentTarget.duration) e.currentTarget.currentTime = sec;
            }}
            onTimeUpdate={(e) =>
              bookmark('edition:' + edition.day, Math.floor(e.currentTarget.currentTime))
            }
            onEnded={() => bookmark('edition:' + edition.day, -1)}
            src={feed.url.replace(/feed\.xml$/, edition.day + '.mp3')}
          />
          <Report report={edition} items={items} />
        </section>
      )}
      <section className="panel">
        <div className="digest-h">Research questions</div>
        <textarea
          aria-label="Standing questions"
          rows={3}
          maxLength={2000}
          disabled={busy}
          value={research}
          placeholder="What are founders learning about distribution? One question per line."
          onChange={(e) => {
            setResearch(e.target.value);
            setSaved(false);
          }}
        />
        <button
          className="btn subtle"
          onClick={() => {
            setQuestions(research);
            setSaved(true);
          }}
        >
          {saved ? 'Saved on this device' : 'Save on this device'}
        </button>
        <p className="muted">
          These questions help rank your walks. To include them in the daily podcast, copy them in{' '}
          <Link to="/settings#podcast">podcast settings</Link>.
        </p>
      </section>
      <h2>Saved digests</h2>
      <input
        aria-label="Search archive"
        disabled={busy}
        type="search"
        placeholder="Search claims, quotes, topics or shows"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setReport(undefined);
        }}
      />
      <p className="muted">
        {filtered.length} matches · Compare sends the {selected.length} best matches, their
        evidence, interests and questions to Claude. Owner only.
      </p>
      <button className="btn" disabled={!selected.length || busy} onClick={compare}>
        {busy ? 'Comparing…' : 'Compare views & answer questions'}
      </button>
      {note && <p role="alert">{note}</p>}
      {report && (
        <section className="panel">
          <h2>{report.title}</h2>
          <ListenPlayer text={report.script} />
          <Report report={report} items={items} />
        </section>
      )}
      {filtered.map((d) => {
        const href = episode(d);
        return (
          <article key={d.guid} className="panel">
            <div className="digest-h">
              {d.showTitle} · {formatDate(d.publishedAt ?? new Date(d.addedAt).toISOString())}
            </div>
            <h2>{href ? <Link to={href}>{d.episodeTitle}</Link> : d.episodeTitle}</h2>
            {d.editorial && <strong>{verdicts[d.editorial.verdict]}</strong>}
            <p>{d.tldr}</p>
            {d.editorial?.claims.map((c, i) => (
              <details key={i}>
                <summary>{c.claim}</summary>
                <blockquote>{c.evidence}</blockquote>
                {href && c.start !== undefined && (
                  <Link to={href + '&at=' + c.start}>Open at {formatClock(c.start)}</Link>
                )}
              </details>
            ))}
            <div className="choices">
              {([1, -1] as const).map((v) => (
                <button
                  key={v}
                  aria-pressed={d.feedback === v}
                  onClick={() => {
                    feedback(d.guid, d.feedback === v ? undefined : v);
                    setItems(readDigests());
                  }}
                >
                  {v === 1 ? 'More like this' : 'Skip on walks'}
                </button>
              ))}
            </div>
          </article>
        );
      })}
      {!filtered.length && <p className="empty">No matching digests on this device.</p>}
    </div>
  );
}
