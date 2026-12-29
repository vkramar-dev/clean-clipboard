export type Mode = 'clean' | 'monitor';
export interface Settings {
  mode: Mode;
  spaces: boolean;
  hidden: boolean;
  controls: boolean;
  deep: boolean;
}
export interface Counts {
  spaces: number;
  hidden: number;
  controls: number;
  deep: number;
  preserved: number;
}

export const defaults: Settings = {
  mode: 'clean',
  spaces: true,
  hidden: true,
  controls: true,
  deep: false,
};
export const ruleKeys = ['spaces', 'hidden', 'controls', 'deep'] as const;
export function settings(data: unknown): Settings {
  const input = data as (Partial<Omit<Settings, 'mode'>> & { mode?: string }) | undefined;
  const valid = { ...defaults };
  if (input?.mode === 'off' || input?.mode === 'monitor') valid.mode = 'monitor';
  for (const k of ruleKeys) {
    if (typeof input?.[k] === 'boolean') valid[k] = input[k];
  }
  return valid;
}

// Match CRLF as a single unit before matching individual control characters.
// A standalone CR, LF or tab always passes through unchanged.
export const deepReplacements: ReadonlyMap<string, string> = new Map([
  ['\r\n', '\n'],
  ['—', '-'],
  ['–', '-'],
  ['“', '"'],
  ['”', '"'],
  ['‘', "'"],
  ['’', "'"],
  ['…', '...'],
]);

export type MatchHandler = (char: string, offset: number, rule: (typeof ruleKeys)[number]) => void;

// Intentionally preserve joiners (e.g. emoji families and Persian), variation
// selectors, bidi controls and script-specific marks. Never normalize the alphabet.
export function inspect(
  text: string,
  rules: Settings = defaults,
  collect = false,
  onMatch?: MatchHandler,
) {
  const counts: Counts = { spaces: 0, hidden: 0, controls: 0, deep: 0, preserved: 0 };
  const points = new Map<number, number>();
  function track(char: string, offset: number, rule: (typeof ruleKeys)[number]) {
    counts[rule]++;
    onMatch?.(char, offset, rule);
    if (!collect) return;
    const id = char.codePointAt(0)!;
    points.set(id, (points.get(id) || 0) + 1);
  }
  const cleaned = text.replace(
    /\r\n|[—–“”‘’…\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\p{Cf}\p{Cc}]/gu,
    (char, offset: number) => {
      const replacement = deepReplacements.get(char);
      if (replacement !== undefined) {
        if (!rules.deep) return char;
        track(char, offset, 'deep');
        return replacement;
      }
      if (char === '\t' || char === '\n' || char === '\r') return char;
      if (/\p{Zs}/u.test(char)) {
        if (!rules.spaces) return char;
        track(char, offset, 'spaces');
        return ' ';
      }
      if (/[\u00AD\u200B\u2060\uFEFF]/u.test(char)) {
        if (!rules.hidden) return char;
        track(char, offset, 'hidden');
        return '';
      }
      if (/\p{Cc}/u.test(char)) {
        if (!rules.controls) return char;
        track(char, offset, 'controls');
        return '';
      }
      counts.preserved++;
      return char;
    },
  );
  return { cleaned, counts, points };
}

export function total(c: Counts) {
  return c.hidden + c.spaces + c.controls + c.deep;
}

// Share only a short list of matched code points with the popup, never the text.
export const codeLimit = 4;
export type Summary = Counts & { codes: [number, number][]; more: boolean };

export function summarize(result: ReturnType<typeof inspect>): Summary {
  const { counts, points } = result;
  return { ...counts, codes: Array.from(points).slice(0, codeLimit), more: points.size > codeLimit };
}

export function codeLabel([id, count]: [number, number]) {
  const code = 'U+' + id.toString(16).toUpperCase().padStart(4, '0');
  return (id === 13 ? 'U+000D (CRLF)' : code) + (count > 1 ? ' × ' + count : '');
}
