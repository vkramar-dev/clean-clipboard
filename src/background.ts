import { api } from './api.ts';
import { indicator } from './indicator.ts';

// Serialize the small updates within a tab so an old icon cannot finish loading
// over a newer selection. No text or tab history is kept by the worker.
const queue = new Map<number, Promise<void>>();
api.runtime.onMessage.addListener((message, sender, respond) => {
  const tabId = sender.tab?.id;
  if (
    sender.id !== api.runtime.id ||
    tabId === undefined ||
    sender.frameId !== 0 ||
    message?.kind !== 'selection'
  )
    return;
  const { spaces, hidden, controls, deep } = message;
  if (![spaces, hidden, controls, deep].every((n) => Number.isSafeInteger(n) && n >= 0)) return;
  const view = indicator({ spaces, hidden, controls, deep, preserved: 0 });
  const prefix = view.state === 'green' ? '' : view.state + '-';
  const path = Object.fromEntries([16, 32, 48, 128].map((s) => [s, 'icons/' + prefix + s + '.png']));
  const update = (queue.get(tabId) || Promise.resolve())
    .then(async () => {
      await Promise.all([
        api.action.setIcon({ tabId, path }),
        api.action.setBadgeBackgroundColor({ tabId, color: view.color }),
        api.action.setBadgeText({ tabId, text: view.badge }),
        api.action.setTitle({ tabId, title: view.title }),
      ]);
    })
    .then(
      () => respond(true),
      () => respond(false),
    )
    .finally(() => {
      if (queue.get(tabId) === update) queue.delete(tabId);
    });
  queue.set(tabId, update);
  return true;
});
