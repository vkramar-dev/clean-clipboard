import { api } from './api.ts';
import { createPreview } from './preview.ts';
import { inspect, settings, total, ruleKeys as keys, codeLabel, type Summary } from './cleaner.ts';

import type { RecordOfCopy } from './protocol.ts';
const el = (id: string) => document.getElementById(id)!;
const input = el('input') as HTMLTextAreaElement;
const showMarks = el('showMarks') as HTMLButtonElement;
const preview = el('preview');
const copy = el('copy') as HTMLButtonElement;
const check = (id: string) => el(id) as HTMLInputElement;
let pending: Summary | null = null;
let connected = false;
let last: RecordOfCopy | null = null;
let rules = settings(null);
let resetTimer = 0;

function render() {
  clearTimeout(resetTimer);
  el('status').textContent = '';
  copy.textContent = 'Copy cleaned text';
  check('clean').checked = rules.mode === 'clean';
  const enabled = keys.filter((k) => rules[k]).length;
  el('scope').textContent = enabled + ' / ' + keys.length + ' rules on';
  for (const key of keys) check(key).checked = rules[key];
  const c = pending ?? last;
  const count = c ? total(c) : 0;
  el('number').textContent = c && enabled ? String(count) : '';
  el('box').dataset.flag = pending && count ? (c?.controls ? 'red' : 'orange') : '';
  let summary = 'Ready to check',
    detail = 'Select text on a web page.';
  if (!enabled) {
    summary = 'All rules are off';
    detail = 'Enable a rule below to check text.';
  } else if (!connected) {
    summary = 'Page unavailable';
    detail = 'Reload the page or check text manually.';
  } else if (pending) {
    summary = count ? 'Found in selection' : 'Selection is clean';
    detail = '';
  } else if (last) {
    summary = !count
      ? 'Last copy · unchanged'
      : last.mode === 'clean'
        ? 'Last copy · changed'
        : 'Last copy · detected';
    detail = [
      last.via === 'selection' ? 'Selection' : 'Copy button',
      new Date(last.at).toLocaleTimeString('en-GB', { hour12: false }),
    ].join(' · ');
  }
  el('summary').textContent = summary;
  el('detail').textContent = detail;
  const codes = el('codes');
  codes.replaceChildren();
  if (c && count && enabled) {
    for (const pair of c.codes) {
      const item = document.createElement('span');
      item.textContent = codeLabel(pair);
      codes.append(item);
    }
    if (c.more) codes.append('…');
  }
  for (const key of keys) el(key[0]).textContent = c ? String(c[key]) : '';
  el('preserved').hidden = !c?.preserved;
  el('preserved').textContent = 'Preserved formatting marks · ' + (c?.preserved || 0);
  renderInspector();
}

// The textarea exposes LF even for pasted CR and CRLF. Keep the original text
// from the user's paste event while the visible value matches it.
let pasted: string | null = null;
function inspectorText() {
  if (pasted !== null && pasted.replace(/\r\n?/g, '\n') !== input.value) pasted = null;
  return pasted ?? input.value;
}

function renderInspector() {
  const text = inspectorText();
  showMarks.disabled = !text;
  if (!text) showMarks.setAttribute('aria-pressed', 'false');
  const visible = showMarks.getAttribute('aria-pressed') === 'true';
  input.hidden = visible;
  preview.hidden = !visible;
  const view = visible ? createPreview(text, preview) : null;
  const { counts, points, cleaned } = inspect(text, rules, true, view?.match);
  if (view) view.finish();
  else preview.replaceChildren();
  el('manualCount').textContent = input.value ? 'Changes · ' + total(counts) : '';
  const labels = Array.from(
    points,
    ([id, count]) =>
      (id === 13 ? 'CRLF → LF' : 'U+' + id.toString(16).toUpperCase().padStart(4, '0')) +
      (count > 1 ? ' × ' + count : ''),
  );
  if (counts.preserved) labels.push('Preserved formatting marks · ' + counts.preserved);
  el('points').textContent = labels.join(' · ');
  copy.disabled = !cleaned;
  (el('clear') as HTMLButtonElement).disabled = !input.value;
}
let requestId = 0;
async function save() {
  last = null;
  pending = null;
  requestId++;
  render();
  try {
    await api.storage.local.set({ rules });
    void refresh();
  } catch {
    el('status').textContent = 'Could not save your settings.';
  }
}
async function start() {
  const values = await api.storage.local.get(['rules', 'language', 'selectionMarks']);
  rules = settings(values.rules);
  if (values.language !== undefined) void api.storage.local.remove('language');
  const marks = check('selectionMarks');
  marks.checked = values.selectionMarks !== false;
  marks.onchange = async () => {
    marks.disabled = true;
    try {
      await api.storage.local.set({ selectionMarks: marks.checked });
    } catch {
      marks.checked = !marks.checked;
      el('status').textContent = 'Could not save your settings.';
    } finally {
      marks.disabled = false;
    }
  };
  check('clean').onchange = () => {
    rules.mode = check('clean').checked ? 'clean' : 'monitor';
    void save();
  };
  for (const key of keys)
    check(key).onchange = () => {
      rules[key] = check(key).checked;
      void save();
    };
  const inspector = el('inspector') as HTMLDetailsElement;
  inspector.ontoggle = () => {
    if (inspector.open) (preview.hidden ? input : preview).focus({ preventScroll: true });
  };
  showMarks.onclick = () => {
    showMarks.setAttribute('aria-pressed', String(preview.hidden));
    renderInspector();
    if (preview.hidden) input.focus();
    else preview.scrollTop = 0;
  };
  input.onpaste = (event) => {
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    const source = inspectorText();
    // Translate textarea selection offsets to offsets in the original text.
    function index(offset: number) {
      let i = 0;
      for (let n = 0; n < offset && i < source.length; n++) {
        if (source[i++] === '\r' && source[i] === '\n') i++;
      }
      return i;
    }
    pasted =
      source.slice(0, index(input.selectionStart)) + text + source.slice(index(input.selectionEnd));
  };
  input.oninput = render;
  el('example').onclick = () => {
    pasted = null;
    input.value = 'Cof\u200Bfee\u00A0and tea — 10\u202Feuros';
    render();
  };
  el('clear').onclick = () => {
    pasted = null;
    input.value = '';
    render();
    input.focus();
  };
  copy.onclick = async () => {
    const { cleaned } = inspect(inspectorText(), rules);
    try {
      await navigator.clipboard.writeText(cleaned);
      copy.textContent = '✓ Copied';
      resetTimer = window.setTimeout(() => (copy.textContent = 'Copy cleaned text'), 1600);
    } catch {
      pasted = cleaned;
      input.value = cleaned;
      showMarks.setAttribute('aria-pressed', 'false');
      render();
      input.select();
      el('status').textContent = 'Copy failed. Select and copy the result below.';
    }
  };
  render();
  await refresh();
}
async function refresh() {
  const id = ++requestId;
  try {
    const [tab] = await api.tabs.query({ currentWindow: true, active: true });
    const result = await api.tabs.sendMessage(tab.id!, 'latest', { frameId: 0 });
    if (id !== requestId) return;
    connected = !!result;
    last = result?.last || null;
    pending = result?.pending || null;
    render();
  } catch {
    if (id === requestId) {
      pending = null;
      connected = false;
      last = null;
      render();
    }
  }
}
void start();
