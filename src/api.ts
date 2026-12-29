// Firefox exposes Promise-based APIs through browser.*; Chromium uses chrome.*.
declare const browser: typeof chrome | undefined;
export const api = typeof browser === 'undefined' ? chrome : browser;
