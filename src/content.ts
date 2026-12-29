import { clearMarks, showSelectionMarks } from './selectionMarks.ts';
import { api } from './api.ts';
import { inspect, settings, total, summarize, codeLimit, type Summary, type Counts } from './cleaner.ts';
import { configure, report, ready, type RecordOfCopy } from './protocol.ts';

let rules = settings({ mode: 'monitor' });
let last: RecordOfCopy | null = null;
let pending: Summary | null = null;
let timer = 0;
let badgeKey = '';
let marksEnabled = true;
let markFrame = 0;

function resetMarks() {
  cancelAnimationFrame(markFrame);
  clearMarks();
}
function updateMarks(counts: Counts | null) {
  if (!marksEnabled || !counts || !total(counts)) return resetMarks();
  // On a rule change, swap the old and new marks in the same frame.
  cancelAnimationFrame(markFrame);
  markFrame = requestAnimationFrame(() => showSelectionMarks(rules));
}

// Only ChatGPT has a page-context bridge for its built-in Copy buttons.
const supportsButtons = location.origin === 'https://chatgpt.com';
function sendSettings() {
  if (supportsButtons)
    document.dispatchEvent(new CustomEvent(configure, { detail: JSON.stringify(rules) }));
}
function editable(node: Node | null) {
  const el = node instanceof Element ? node : node?.parentElement;
  return (
    !!el &&
    ((el instanceof HTMLElement && el.isContentEditable) ||
      !!el.closest('input,textarea,[role=textbox]'))
  );
}

function selectionText() {
  const selection = document.getSelection();
  if (
    !selection ||
    selection.isCollapsed ||
    !selection.rangeCount ||
    editable(selection.anchorNode) ||
    editable(selection.focusNode) ||
    document.activeElement?.matches('input,textarea')
  )
    return '';
  let text = selection.toString();
  // Some browsers render a no-break space as ASCII in the visible selection.
  // Never pull in hidden DOM text or change line breaks.
  if (rules.spaces && selection.rangeCount === 1 && text.includes(' ')) {
    const rangeText = selection.getRangeAt(0).toString();
    if (rangeText !== text && rangeText.replaceAll('\u00A0', ' ') === text) text = rangeText;
  }
  return text;
}

function notify(counts: Counts | null) {
  const { spaces = 0, hidden = 0, controls = 0, deep = 0 } = counts ?? {};
  const key = [spaces, hidden, controls, deep].join('/');
  if (key === badgeKey || !api.runtime.id) return;
  badgeKey = key;
  api.runtime
    .sendMessage({ kind: 'selection', spaces, hidden, controls, deep })
    .then((ok) => {
      if (!ok && badgeKey === key) badgeKey = '';
    })
    .catch(() => {
      if (badgeKey === key) badgeKey = '';
    });
}

function preview() {
  clearTimeout(timer);
  timer = 0;
  const text = selectionText();
  pending = text ? summarize(inspect(text, rules, true)) : null;
  notify(pending);
  updateMarks(pending);
}

document.addEventListener('selectionchange', () => {
  resetMarks();
  clearTimeout(timer);
  if (document.getSelection()?.isCollapsed || document.activeElement?.matches('input,textarea')) {
    timer = 0;
    pending = null;
    notify(null);
    return;
  }
  timer = window.setTimeout(preview, 150);
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    badgeKey = '';
    last = null;
    preview();
  }
});

if (supportsButtons) document.addEventListener(ready, sendSettings);
api.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.selectionMarks) {
    marksEnabled = changes.selectionMarks.newValue !== false;
    if (!changes.rules) {
      if (!marksEnabled) resetMarks();
      else if (selectionText()) showSelectionMarks(rules);
    }
  }
  if (changes.rules) {
    const next = settings(changes.rules.newValue);
    if (JSON.stringify(rules) !== JSON.stringify(next)) last = null;
    rules = next;
    sendSettings();
    preview();
  }
});
api.storage.local.get(['rules', 'selectionMarks']).then((value) => {
  marksEnabled = value.selectionMarks !== false;
  rules = settings(value.rules);
  sendSettings();
  preview();
});
api.runtime.onMessage.addListener((request, sender, reply) => {
  if (sender.id === api.runtime.id && request === 'latest') {
    if (timer) preview();
    reply({ last, pending });
  }
});

if (supportsButtons)
  document.addEventListener(report, (event) => {
    const raw = (event as CustomEvent).detail;
    if (typeof raw !== 'string' || raw.length > 400) return;
    try {
      const { hidden, spaces, controls, deep, preserved, codes, more, mode, via } = JSON.parse(raw);
      if ((via !== 'writeText' && via !== 'write') || mode !== rules.mode) return;
      if (![hidden, spaces, controls, deep, preserved].every((n) => Number.isSafeInteger(n) && n >= 0))
        return;
      if (typeof more !== 'boolean' || !Array.isArray(codes) || codes.length > codeLimit) return;
      if (
        !codes.every(
          (pair) =>
            Array.isArray(pair) &&
            pair.length === 2 &&
            Number.isInteger(pair[0]) &&
            pair[0] >= 0 &&
            pair[0] <= 0x10ffff &&
            Number.isSafeInteger(pair[1]) &&
            pair[1] > 0,
        )
      )
        return;
      clearTimeout(timer);
      timer = 0;
      pending = null;
      last = { hidden, spaces, controls, deep, preserved, codes, more, mode, via, at: Date.now() };
    } catch {
      return;
    }
  });

// A quick Ctrl+C must use the current selection even inside the debounce window.
window.addEventListener(
  'copy',
  (event) => {
    if (!event.isTrusted || event.composedPath().some((el) => el instanceof HTMLElement && editable(el)))
      return;
    const text = selectionText();
    if (!text) return;
    const waiting = !!timer;
    clearTimeout(timer);
    timer = 0;
    const result = inspect(text, rules, true);
    if (waiting) updateMarks(result.counts);
    const { cleaned, counts } = result;
    pending = null;
    notify(counts);
    last = { ...summarize(result), mode: rules.mode, via: 'selection', at: Date.now() };
    if (rules.mode === 'clean' && total(counts) > 0 && event.clipboardData && event.cancelable) {
      event.clipboardData.setData('text/plain', cleaned);
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);
