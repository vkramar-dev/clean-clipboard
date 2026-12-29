import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, settings, inspect, total, summarize, codeLabel } from '../src/cleaner.ts';
test('converts Unicode space separators without collapsing runs', () => {
  const text = 'a\u202F\u00A0b\u2009c\u3000d';
  assert.equal(inspect(text).cleaned, 'a  b c d');
  assert.equal(inspect(text).counts.spaces, 4);
});
test('removes soft hyphen, word joiner, BOM and zero width space', () => {
  const r = inspect('\uFEFFВ\u00ADо\u200Bв\u2060а');
  assert.equal(r.cleaned, 'Вова');
  assert.equal(total(r.counts), 4);
});
test('keeps multiline code and indentation, drops control bytes', () => {
  assert.equal(inspect('\0\t a\x7f\x81\r\nb').cleaned, '\t a\r\nb');
});
test('preserves multilingual text, emoji, directional marks and joiners', () => {
  const text = 'София 🇧🇬 сімʼя 👩🏽‍💻 👨‍👩‍👧‍👦 می‌خواهم \u200fשלום 中文 e\u0301 🕊️';
  const r = inspect(text);
  assert.equal(r.cleaned, text);
  assert.ok(r.counts.preserved >= 5);
  assert.equal(total(r.counts), 0);
});
test('rules can be disabled independently', () => {
  for (const [key, x] of [
    ['spaces', '\u2009'],
    ['controls', '\0'],
    ['hidden', '\u200B'],
  ]) {
    const r = inspect(x, { ...defaults, [key]: false });
    assert.equal(r.cleaned, x);
    assert.equal(total(r.counts), 0);
  }
});
test('invalid preferences use safe defaults', () => {
  assert.deepEqual(settings({ mode: 'x', spaces: 3, foo: 5 }), defaults);
  assert.deepEqual(settings(null), defaults);
});
test('cleaning twice is stable, including empty selections', () => {
  for (const s of ['', '\u200B', '\r\n', 'a\u00A0b\uFEFF', 'a'.repeat(100000) + '\0']) {
    const r = inspect(s);
    assert.equal(total(inspect(r.cleaned).counts), 0);
  }
});
test('manual inspection lists only the code points subject to replacement', () => {
  const text = 'a\u200B\u200B\u00A0b\u200D';
  assert.deepEqual(
    [...inspect(text, defaults, true).points],
    [
      [0x200b, 2],
      [0xa0, 1],
    ],
  );
  assert.equal(inspect(text).points.size, 0);
});
import { indicator } from '../src/indicator.ts';
test('migrates prior settings without enabling automatic edits for previous Off or Monitor', () => {
  assert.equal(settings({ mode: 'off' }).mode, 'monitor');
  assert.equal(settings({ mode: 'monitor' }).mode, 'monitor');
  assert.equal(settings({ mode: 'clean' }).mode, 'clean');
  assert.equal(settings({}).mode, 'clean');
  assert.equal(settings({ mode: 'off', hidden: false }).hidden, false);
});
test('badge represents enabled replacements only and gives priority to controls', () => {
  const show = (text, opts = defaults) => indicator(inspect(text, opts).counts);
  assert.equal(show('👩‍💻').badge, '');
  assert.equal(show('abc').state, 'green');
  assert.equal(show('a\u200B\u00A0\u202Fb').badge, '3');
  assert.equal(show('a\u200B\u00A0\u202Fb').state, 'orange');
  assert.equal(show('a\u200B\u00A0\u202Fb', { ...defaults, spaces: false }).badge, '1');
  assert.equal(show('\0\u200B').state, 'red');
  assert.equal(show('\0'.repeat(1000)).badge, '999+');
  assert.ok(indicator(inspect('\0').counts).title.includes('Control characters'));
});

const deep = { ...defaults, deep: true };
test('Deep Clean is opt-in and does not change legacy preferences', () => {
  const legacy = settings({ mode: 'monitor', hidden: false, controls: true, spaces: true });
  assert.equal(legacy.deep, false);
  assert.equal(settings({ deep: true }).deep, true);
  assert.equal(settings({ deep: 'true' }).deep, false);
  const original = '—–“”‘’…\r\n';
  assert.equal(inspect(original).cleaned, original);
  assert.equal(total(inspect(original, legacy).counts), 0);
});
test('only CRLF becomes LF, including with control removal disabled', () => {
  for (const controls of [false, true]) {
    for (const s of [
      '\r\n',
      '\n\r',
      '\r',
      '\n',
      'x\r\n\r\ny\rz\np\n\rq',
      '\r\r\n',
      '\t\r\n\n',
      '\\r\\n',
    ]) {
      const result = inspect(s, { ...deep, controls }, true);
      assert.equal(result.cleaned, s.replaceAll('\r\n', '\n'));
      const pairs = s.split('\r\n').length - 1;
      assert.equal(total(result.counts), pairs);
      assert.equal(result.counts.deep, pairs);
      assert.equal(result.points.get(13) ?? 0, pairs);
    }
  }
});
test('Deep Clean converts only the specified punctuation, one change per match', () => {
  const raw = '“Hello…” — ‘a–b’ «мир» − 👩‍💻';
  const r = inspect(raw, deep, true);
  assert.equal(r.cleaned, '"Hello..." - \'a-b\' «мир» − 👩‍💻');
  assert.equal(r.counts.deep, 7);
  assert.equal(total(r.counts), 7);
  assert.equal(total(inspect(r.cleaned, deep).counts), 0);
});
test('Deep Clean totals are included in the icon, separate from control characters', () => {
  const r = inspect('a\u200B\u00a0—\r\n…', deep);
  assert.equal(r.cleaned, 'a -\n...');
  const view = indicator(r.counts);
  assert.equal(view.badge, '5');
  assert.equal(view.state, 'orange');
  assert.ok(view.title.includes('Deep Clean · 3'));
  assert.equal(indicator(inspect('…\0', deep).counts).state, 'red');
});

test('short preview groups repeats, truncates after four distinct codes and keeps the full count', () => {
  const view = (s) => summarize(inspect(s, deep, true));
  const four = view('X\u200B\u200B\u00A0—…');
  assert.deepEqual(four.codes.map(codeLabel), ['U+200B × 2', 'U+00A0', 'U+2014', 'U+2026']);
  assert.equal(four.more, false);
  const six = view('X\u200B\u200B\u00A0—…\u2009\u0007\u200B');
  assert.deepEqual(six.codes.map(codeLabel), ['U+200B × 3', 'U+00A0', 'U+2014', 'U+2026']);
  assert.equal(six.more, true);
  assert.equal(total(six), 8);
  assert.deepEqual(view('ABC').codes, []);
  assert.deepEqual(view('\r\n').codes.map(codeLabel), ['U+000D (CRLF)']);
  assert.deepEqual(summarize(inspect('abc—\u200B', { ...defaults, hidden: false }, true)).codes, []);
});
