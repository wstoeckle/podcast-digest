import { beforeEach, expect, it } from 'vitest';
import { walk, importMorning } from './walk';
import { feedback, markHeard, readDigests } from './listening';
import { groundDigest, parseDigestResponse } from './digestPrompt';
import { digestSpeechText, readWalk, saveWalk, setCurrentItem, resumeIndex } from './playlist';
import { bookmark } from './tts';
beforeEach(() => localStorage.clear());
const text = '[0:01] The cost of battery production fell sharply.\n[0:35] Actual sales declined.';
const d = groundDigest(
  parseDigestResponse(
    JSON.stringify({
      tldr: 'Manufacturing changed',
      topics: ['batteries'],
      bullets: [],
      verdict: 'jump',
      highlight: 'Costs fell',
      reason: 'Example',
      glance: 'A glimpse.',
      brief: 'The short version.',
      deep: 'Learn more.',
      claims: [
        { claim: 'Costs are down', evidence: 'The cost of battery production fell sharply' },
        { claim: 'No', evidence: 'These are imaginary words' },
      ],
    }),
  ),
  text,
);
const row = {
  guid: '1',
  feedUrl: 'https://feed.test',
  showTitle: 'Show',
  episodeTitle: 'E',
  tldr: d.tldr,
  digest: d,
  digestedAt: 3,
};
it('verifies evidence and derives the jump from real words only', () => {
  expect(d.editorial?.claims).toHaveLength(1);
  expect(d.editorial?.claims[0]?.start).toBe(1);
  expect(groundDigest(d, 'plain').editorial?.verdict).toBe('digest');
});
it('imports unopened overnight results without resetting local choices', () => {
  const items = importMorning([row]);
  expect(digestSpeechText(walk(items, 5, 1, 'deep').queue[0]!)).toBe('Learn more.');
  feedback('1', -1);
  expect(walk(importMorning([row]), 5, 1, 'brief').queue).toHaveLength(0);
  feedback('1', 1);
  markHeard(readDigests()[0]!);
  expect(importMorning([row])[0]?.feedback).toBe(1);
  expect(walk(readDigests(), 5, 1, 'brief').queue).toHaveLength(0);
});
it('deduplicates claims within a walk and across completed plays', () => {
  const old = { ...row, digest: undefined, tldr: 'The battery supply chain changed dramatically.' };
  const items = importMorning([old, { ...old, guid: 'other' }]);
  const { queue } = walk(items, 5, 1, 'brief');
  expect(queue.length).toBe(1);
  markHeard(queue[0]!);
  expect(walk(readDigests(), 5, 1, 'brief').queue).toHaveLength(0);
});
it('resumes by episode after reordering and keeps the manual queue independent', () => {
  const items = importMorning([row, { ...row, guid: 'b' }]);
  saveWalk(items);
  setCurrentItem(items[1], true);
  expect(resumeIndex(readWalk().reverse(), true)).toBe(0);
  expect(resumeIndex(items, false)).toBe(-1);
  expect(bookmark('walk:b', 3)).toBe(3);
  expect(bookmark('walk:b')).toBe(3);
  expect(bookmark('walk:b', -1)).toBe(0);
});
