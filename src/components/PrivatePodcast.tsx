import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { changePodcast, getPodcast } from '../net/api';
import type { FeedSettings } from '../types';
import { questions as localQuestions } from '../lib/walk';
import { readInterests } from '../lib/listening';

export default function PrivatePodcast() {
  const [data, setData] = useState<FeedSettings>();
  const [focus, setFocus] = useState('');
  const [questions, setQuestions] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void getPodcast()
      .then((d) => {
        if (!live) return;
        setData(d);
        setFocus(d.focus);
        setQuestions(d.questions);
        if (location.hash === '#podcast') document.getElementById('podcast')?.scrollIntoView();
      })
      .catch((e: Error) => {
        if (live) setNote(e.message);
      });
    return () => {
      live = false;
    };
  }, []);
  async function run(action: Parameters<typeof changePodcast>[0]) {
    if (busy) return;
    if (
      (action === 'rotate' || action === 'disable') &&
      !window.confirm('This immediately revokes your existing feed and audio links. Continue?')
    )
      return;
    setBusy(true);
    setNote('Working…');
    try {
      const d = await changePodcast(action, focus, questions);
      setData(d);
      setNote(d.message ?? 'Saved.');
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="podcast" className="panel story">
      <div className="digest-h">Pocket Casts</div>
      <h2>Private morning podcast</h2>
      <p>
        One short, AI-narrated episode on days with new material from your overnight shows. Claude
        combines the ideas and AssemblyAI reads the script using your server keys. Audio stays
        available for seven days.
      </p>
      {data && (
        <fieldset disabled={busy}>
          {data.url ? (
            <>
              <p>
                Copy your secret link and paste it in Pocket Casts → Discover → Search. Follow the
                private show. Pocket Casts and anyone with this link can access the audio.
                Downloaded copies survive revocation.
              </p>
              <button
                className="btn"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(data.url!);
                    setNote('Private link copied.');
                  } catch {
                    setNote('Open Show link and copy it manually.');
                  }
                }}
              >
                Copy private RSS link
              </button>
              <details>
                <summary>Show link</summary>
                <input
                  aria-label="Private RSS link"
                  readOnly
                  value={data.url}
                  onFocus={(e) => e.target.select()}
                />
              </details>
              {data.editions[0] ? (
                <p>
                  <Link to="/archive">Listen · {data.editions[0].title}</Link>
                </p>
              ) : (
                <p>Waiting for the first edition. Choose shows under Overnight digests on Home.</p>
              )}
              <button className="btn subtle" onClick={() => run('publish')}>
                Check for a new briefing
              </button>
              <details>
                <summary>Manage access</summary>
                <button className="btn subtle" onClick={() => run('rotate')}>
                  Rotate link
                </button>{' '}
                <button className="btn subtle" onClick={() => run('disable')}>
                  Disable feed
                </button>
              </details>
            </>
          ) : (
            <button className="btn" onClick={() => run('enable')}>
              Enable daily audio
            </button>
          )}
          <details>
            <summary>Personalize future briefings</summary>
            <p>
              Only these preferences are stored on your server and sent to Claude. Leave both blank
              to clear them. Device history is excluded. The resulting audio may reflect these
              preferences.
            </p>
            <button
              className="btn subtle"
              onClick={() => {
                setFocus(readInterests());
                setQuestions(localQuestions());
              }}
            >
              Fill from this device
            </button>
            <label>
              Interests
              <textarea
                rows={3}
                maxLength={2000}
                value={focus}
                onChange={(e) => setFocus(e.target.value)}
              />
            </label>
            <label>
              Standing questions
              <textarea
                rows={3}
                maxLength={2000}
                value={questions}
                onChange={(e) => setQuestions(e.target.value)}
              />
            </label>
            <button className="btn" onClick={() => run('profile')}>
              Save podcast preferences
            </button>
          </details>
        </fieldset>
      )}
      <p role="status">{note}</p>
    </section>
  );
}
