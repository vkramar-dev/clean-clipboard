import { total, type Counts } from './cleaner.ts';

export function indicator(counts: Counts) {
  const count = total(counts);
  const state = counts.controls ? 'red' : count ? 'orange' : 'green';
  const labels = ['Unusual spaces', 'Hidden breaks', 'Control characters', 'Deep Clean'];
  const breakdown = [counts.spaces, counts.hidden, counts.controls, counts.deep]
    .map((n, i) => (n ? labels[i] + ' · ' + n : ''))
    .filter(Boolean);
  return {
    state,
    badge: count ? (count > 999 ? '999+' : String(count)) : '',
    title: count ? ['Clean Clipboard · ' + count, ...breakdown].join('\n') : 'Clean Clipboard',
    color: counts.controls ? '#B11E33' : '#A74300',
  };
}
