import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { check } from './check.mjs';
const folder = resolve('dist/chromium');
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--disable-extensions-except=' + folder, '--load-extension=' + folder],
});
try {
  const page = await ctx.newPage();
  await page.goto('chrome://extensions');
  const id = await page.evaluate(async () => {
    const info = await chrome.developerPrivate.getExtensionsInfo();
    return info.find((x) => x.name === 'Clean Clipboard')?.id;
  });
  if (!id) throw Error('Extension was not loaded');
  await check(ctx, 'chrome-extension://' + id + '/');
} finally {
  await ctx.close();
}
