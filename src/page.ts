// Runs in the page world, with no extension APIs. Only plain-text writes from
// ChatGPT's copy controls are eligible. Never read the system clipboard.
import { inspect, settings, total, summarize, type Settings, type Summary } from './cleaner.ts';
import { configure, report, ready } from './protocol.ts';

let rules: Settings = settings({ mode: 'monitor' });
let expires = 0;
document.addEventListener(configure, (event) => {
  const data = (event as CustomEvent).detail;
  if (typeof data !== 'string' || data.length > 200) return;
  try {
    rules = settings(JSON.parse(data));
  } catch {
    return;
  }
});
document.dispatchEvent(new Event(ready));

const clipboard = navigator.clipboard;
if (clipboard && typeof clipboard.writeText === 'function') {
  const original = clipboard.writeText;
  window.addEventListener(
    'click',
    (event) => {
      expires = 0;
      if (!event.isTrusted) return;
      const button = event.composedPath().find((it) => it instanceof HTMLButtonElement);
      if (!(button instanceof HTMLButtonElement)) return;
      const label = button.getAttribute('aria-label') || button.title || button.innerText;
      if (
        button.dataset.testid === 'copy-code-button' ||
        button.dataset.testid === 'copy-turn-action-button' ||
        /^(copy|копировать|скопировать|копирай|копіювати)(\s|$)/i.test(label.trim())
      ) {
        expires = performance.now() + 1000;
      }
    },
    true,
  );
  let serial = 0;
  function eligible() {
    return expires !== 0 && performance.now() <= expires;
  }
  function record(id: number, counts: Summary, mode: Settings['mode'], via: 'writeText' | 'write') {
    if (id !== serial || mode !== rules.mode) return;
    document.dispatchEvent(
      new CustomEvent(report, { detail: JSON.stringify({ ...counts, mode, via }) }),
    );
  }
  try {
    clipboard.writeText = function (text: string) {
      if (this !== clipboard || !eligible() || typeof text !== 'string')
        return original.call(this, text);
      expires = 0;
      const id = ++serial;
      const result = inspect(text, rules, true);
      const mode = rules.mode;
      const promise = original.call(this, mode === 'clean' ? result.cleaned : text);
      promise.then(
        () => record(id, summarize(result), mode, 'writeText'),
        () => {},
      );
      return promise;
    };
  } catch {
    /* Leave selection copy available on a read-only API. */
  }

  // Inspect the outgoing item supplied by the page. Never read the OS clipboard.
  // Leave images, files, custom formats and multi-item writes alone.
  const write = clipboard.write;
  if (typeof write === 'function') {
    try {
      clipboard.write = async function (items: ClipboardItem[]) {
        if (this !== clipboard || !eligible() || !Array.isArray(items) || items.length !== 1)
          return write.call(this, items);
        const item = items[0];
        if (
          !item?.types?.includes('text/plain') ||
          !item.types.every((type) => type === 'text/plain' || type === 'text/html')
        )
          return write.call(this, items);
        expires = 0;
        const id = ++serial;
        const current = rules;
        const mode = current.mode;
        const source = item.getType('text/plain').then((blob) => blob.text());
        if (mode === 'monitor') {
          const outcome = write.call(this, items);
          Promise.all([source, outcome]).then(
            ([text]) => record(id, summarize(inspect(text, current, true)), mode, 'write'),
            () => {},
          );
          return outcome;
        }
        let text: string;
        try {
          text = await source;
        } catch {
          return write.call(this, items);
        }
        if (id !== serial) return;
        const result = inspect(text, current, true);
        if (total(result.counts) > 0) await original.call(this, result.cleaned);
        else await write.call(this, items);
        record(id, summarize(result), mode, 'write');
      };
    } catch {
      /* Plain writeText may still be available. */
    }
  }
}
