import { firefox } from 'playwright';
import { resolve } from 'node:path';
import { connectWithMaxRetries } from '../node_modules/web-ext/lib/firefox/remote.js';
import { check } from './check.mjs';

// Use only the temporary test profile. The developer server is loopback-only.
const port = Number(process.env.WEB_EXT_TEST_PORT || 63421);
const browser = await firefox.launch({
  executablePath: process.env.FIREFOX_PATH || undefined,
  args: ['--start-debugger-server', String(port)],
  firefoxUserPrefs: {
    'devtools.debugger.remote-enabled': true,
    'devtools.debugger.force-local': true,
    'devtools.debugger.prompt-connection': false,
    'devtools.chrome.enabled': true,
  },
});
let remote;
try {
  remote = await connectWithMaxRetries({ port, maxRetries: 50, retryInterval: 200 });
  await remote.installTemporaryAddon(resolve('dist/firefox'), false);
  await check(await browser.newContext(), null);
} finally {
  remote?.disconnect();
  await browser.close();
}
