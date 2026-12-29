import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, inspect, total } from '../src/cleaner.ts';
import { describe, deepAction } from '../src/preview.ts';

test('preview offsets refer to the unmodified source, even after emoji and CRLF', () => {
  const text = '😀\u200B\u00A0a\r\n\x07—\u200D';
  const rules = { ...defaults, deep: true };
  const matches = [];
  const result = inspect(text, rules, true, (...match) => matches.push(match));
  assert.deepEqual(result, inspect(text, rules, true));
  assert.deepEqual(matches, [
    ['\u200B', 2, 'hidden'],
    ['\u00A0', 3, 'spaces'],
    ['\r\n', 5, 'deep'],
    ['\x07', 7, 'controls'],
    ['—', 8, 'deep'],
  ]);
});

test('preview matches follow every combination of enabled rules', () => {
  const text = 'a\u200B\uFEFF\u202F\x07\t\r\n—\u200D';
  for (let mask = 0; mask < 16; mask++) {
    const rules = {
      ...defaults,
      spaces: !!(mask & 1),
      hidden: !!(mask & 2),
      controls: !!(mask & 4),
      deep: !!(mask & 8),
    };
    let seen = 0;
    const result = inspect(text, rules, false, (char, offset, rule) => {
      assert.ok(rules[rule]);
      assert.equal(text.slice(offset, offset + char.length), char);
      seen++;
    });
    assert.equal(seen, total(result.counts));
    assert.deepEqual(result, inspect(text, rules));
  }
});

test('every Deep Clean tooltip names the original symbol and the actual replacement', () => {
  const punctuation = '—–“”‘’…';
  const text = punctuation + '\r\n';
  const rules = { ...defaults, deep: true };
  const labels = [];
  const result = inspect(text, rules, true, (char, offset, rule) => {
    assert.equal(rule, 'deep');
    const [label, description] = describe(char);
    assert.ok(description.startsWith('U+'));
    assert.ok(!description.includes('Formatting character'));
    labels.push(label);
    const output = inspect(char, rules).cleaned;
    assert.equal(deepAction(char), 'Deep Clean · Replace with ' + (output === '\n' ? 'LF' : output));
  });
  assert.deepEqual(labels, [...punctuation, 'CRLF']);
  assert.equal(labels.length, total(result.counts));
  assert.equal(result.cleaned, `--""''...\n`);
  inspect(text, defaults, true, () => assert.fail('Deep Clean is off'));
});
