import { firefox } from 'playwright';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { cp, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { connectWithMaxRetries } from '../node_modules/web-ext/lib/firefox/remote.js';
import assert from 'node:assert/strict';

// Only the throwaway copy exposes its popup to the test page. This allows
// toolbar logic to run against real extension storage and tab messaging.
const dir = await mkdtemp(join(tmpdir(), 'cc-counter-'));
await cp(resolve('dist/firefox'), dir, { recursive: true });
const manifest = join(dir, 'manifest.json');
const config = JSON.parse(await readFile(manifest, 'utf8'));
config.web_accessible_resources = [{ resources: ['popup.html'], matches: ['https://chatgpt.com/*'] }];
// Firefox limits extension iframes to a subset of APIs. Forward only
// the two read-only tab calls to a test-only background script.
config.background.scripts.push('test-bg.js');
await writeFile(
  join(dir, 'test-bg.js'),
  `
  browser.runtime.onMessage.addListener((req,sender)=>{
    if (sender.id !== browser.runtime.id) return;
    if(req.kind==='badge'){
      const id=sender.tab.id;
      return Promise.all([browser.action.getBadgeText({tabId:id}),browser.action.getTitle({tabId:id}),browser.action.getBadgeBackgroundColor({tabId:id})]);
    }
    if(req.kind==='tabs')return browser.tabs.query({currentWindow:true,active:true}).then(t=>t.map(x=>({id:x.id})));
    if(req.kind==='get')return browser.tabs.sendMessage(req.id,'latest',{frameId:0});
  });`,
);
const popup = join(dir, 'popup.js');
await writeFile(
  popup,
  (await readFile(popup, 'utf8'))
    .replace('api.tabs.query(', 'testTabs.query(')
    .replace('api.tabs.sendMessage(', 'testTabs.sendMessage(')
    .replace(
      '(() => {',
      `(() => {
  const testTabs={
    query:()=>browser.runtime.sendMessage({kind:'tabs'}),
    sendMessage:(id)=>browser.runtime.sendMessage({kind:'get',id})
  };`,
    ),
);
await writeFile(manifest, JSON.stringify(config));
const port = Number(process.env.WEB_EXT_TEST_PORT || 63422);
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
  await remote.installTemporaryAddon(dir, false);
  const ext = (await remote.client.request('listAddons')).addons.find(
    (x) => x.id === config.browser_specific_settings.gecko.id,
  );
  const url = ext.manifestURL.replace('manifest.json', 'popup.html');
  const p = await browser.newPage({ locale: 'en-US' });
  p.setDefaultTimeout(15000);
  p.on('pageerror', (err) => console.error(err.message));
  await p.route(/^https?:/, (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html>
   <p id="a">Hel&#8203;lo&#160;World!&#8239;This is a test.</p>
   <p id="plain">Hello</p><p id="control">A&#1;B</p><p id="editor" contenteditable="true">a&#8203;b</p>
   <button id="native" aria-label="Copy" onclick="navigator.clipboard.writeText(document.querySelector('p').textContent)">C</button>
   <button id="rich" aria-label="Copy" onclick="navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([document.querySelector('p').textContent],{type:'text/plain'})})])">R</button>
   <textarea></textarea><iframe width="420" height="620" src="${url}"></iframe>
   <script>document.addEventListener('copy', e=>{
     if(e.target.nodeName==='TEXTAREA')return;
     e.clipboardData.setData('text/plain',getSelection().getRangeAt(0).toString());
     e.preventDefault();e.stopImmediatePropagation();
   },true)</script>`,
    }),
  );
  await p.goto('https://chatgpt.com/c/test');
  const panel = p.frameLocator('iframe');
  const click = async (selector) => panel.locator(selector).click();
  const raw = 'Hel\u200Blo\u00A0World!\u202FThis is a test.';
  const cleaned = 'Hello World! This is a test.';
  async function reopenPopup() {
    await p.evaluate(
      () =>
        new Promise((resolve) => {
          const frame = document.querySelector('iframe');
          frame.addEventListener('load', () => resolve(true), { once: true });
          frame.src = frame.src;
        }),
    );
    await panel.locator('#clean').waitFor();
  }
  async function copy(id, expected, via, count) {
    await p.click(id);
    if (id === '#a' || id === '#plain') {
      await p.evaluate((id) => getSelection().selectAllChildren(document.querySelector(id)), id);
      await p.keyboard.press('Control+c');
    }
    await p.fill('textarea', '');
    await p.press('textarea', 'Control+v');
    assert.equal(await p.inputValue('textarea'), expected);
    await reopenPopup();
    await panel
      .locator('#detail')
      .filter({ hasText: new RegExp(via + '$|^' + via + ' ·') })
      .waitFor();
    console.log(
      id,
      await panel.locator('#number').innerText(),
      await panel.locator('#detail').innerText(),
    );
    await panel
      .locator('#number')
      .filter({ hasText: String(count) })
      .waitFor();
    assert.equal(await panel.locator('#number').innerText(), String(count));
    console.log(
      id,
      await panel.locator('#summary').innerText(),
      await panel.locator('#number').innerText(),
      await panel.locator('#detail').innerText(),
    );
  }
  await panel.locator('#clean:checked').waitFor();
  const codes = () => panel.locator('#codes span').allTextContents();
  assert.equal(await panel.locator('#language, #hint').count(), 0);
  assert.equal(await panel.locator('.toggle span').first().innerText(), 'Auto Clean On Copy');
  assert.ok(await panel.locator('#selectionMarks').isChecked());
  const expectedCodes = ['U+200B', 'U+00A0', 'U+202F'];
  const badge = async (expected, label = '', color = null) => {
    const value = await panel.locator('#clean').evaluate(
      async (_, [expected, label]) => {
        const end = Date.now() + 4000;
        let current;
        do {
          current = await browser.runtime.sendMessage({ kind: 'badge' });
          if (current[0] === expected && current[1].includes(label)) break;
          await new Promise((resolve) => setTimeout(resolve, 80));
        } while (Date.now() < end);
        return current;
      },
      [expected, label],
    );
    assert.equal(value[0], expected);
    assert.ok(value[1].includes(label), value[1]);
    if (color) assert.deepEqual(value[2].slice(0, 3), color);
    console.log('Badge', value);
  };
  const select = async (id) =>
    p.evaluate((id) => getSelection().selectAllChildren(document.querySelector(id)), id);
  await select('#a');
  await badge('3', 'Unusual spaces', [167, 67, 0]);
  const overlay = p.locator('[data-clean-clipboard-marks]');
  await overlay.waitFor({ state: 'attached' });
  assert.equal(await p.locator('#a').textContent(), raw);
  assert.equal(await p.evaluate(() => getSelection().getRangeAt(0).toString()), raw);
  await reopenPopup();
  await panel.locator('#summary').filter({ hasText: 'Found in selection' }).waitFor();
  assert.equal(await panel.locator('#number').innerText(), '3');
  assert.deepEqual(await codes(), expectedCodes);
  await click('#selectionMarks');
  await select('#a');
  await overlay.waitFor({ state: 'detached' });
  await badge('3');
  await click('#selectionMarks');
  await select('#a');
  await overlay.waitFor({ state: 'attached' });
  await click('#settings summary');
  await click('#spaces');
  await select('#a');
  await badge('1', 'Hidden breaks');
  await click('#spaces');
  await click('#settings summary');
  await select('#control');
  await badge('1', 'Control characters', [177, 30, 51]);
  await select('#editor');
  await badge('');
  await overlay.waitFor({ state: 'detached' });
  await select('#a');
  await badge('3');
  await p.evaluate(() => getSelection().removeAllRanges());
  await badge('');
  await click('#clean');
  await select('#a');
  await badge('3', 'Unusual spaces');
  await select('#plain');
  await badge('');

  await copy('#plain', 'Hello', 'Selection', 0);
  assert.deepEqual(await codes(), []);
  await copy('#a', raw, 'Selection', 3);
  assert.deepEqual(await codes(), expectedCodes);
  await copy('#native', raw, 'Copy button', 3);
  await copy('#rich', raw, 'Copy button', 3);
  await click('#clean');
  await copy('#a', cleaned, 'Selection', 3);
  await copy('#native', cleaned, 'Copy button', 3);
  await copy('#rich', cleaned, 'Copy button', 3);
  assert.deepEqual(await codes(), expectedCodes);
  assert.equal(await panel.locator('nav').count(), 0);
  assert.equal(await panel.locator('#input').isVisible(), false);
  await click('#inspector summary');
  await panel.locator('#input').fill(cleaned);
  assert.equal(await panel.locator('#manualCount').innerText(), 'Changes · 0');
  assert.equal(await panel.locator('#number').innerText(), '3');
  await click('#example');
  assert.equal(await panel.locator('#manualCount').innerText(), 'Changes · 3');
  assert.equal(await panel.locator('#points').innerText(), 'U+200B · U+00A0 · U+202F');
  await click('#settings summary');
  await click('#spaces');
  assert.equal(await panel.locator('#manualCount').innerText(), 'Changes · 1');
  await click('#spaces');
  await click('#settings summary');
  await click('#inspector summary');
  await click('#inspector summary');
  assert.equal(await panel.locator('#manualCount').innerText(), 'Changes · 3');
  await click('#clear');
  assert.equal(await panel.locator('#manualCount').innerText(), '');
  assert.equal(await panel.locator('#copy').isDisabled(), true);
  console.log('Single-page inspector passed');
  await click('#settings summary');
  assert.equal(await panel.locator('#deep').isChecked(), false);
  assert.equal(await panel.locator('#scope').innerText(), '3 / 4 rules on');
  await click('#example');
  await click('#deep');
  assert.equal(await panel.locator('#manualCount').innerText(), 'Changes · 4');
  assert.ok((await panel.locator('#points').innerText()).includes('U+2014'));
  await click('#showMarks');
  const deepMark = panel.locator('#preview mark[data-rule="deep"]');
  assert.equal(await deepMark.innerText(), '—');
  assert.match(await deepMark.getAttribute('title'), /U\+2014 · Em Dash\nDeep Clean · Replace with -/);
  await click('#showMarks');
  // Simulate a paste where the browser still supplies the original line endings.
  await click('#clear');
  await panel.locator('#input').evaluate((input) => {
    const value = 'A\r\nB\rC\n\rD\nE';
    const event = new ClipboardEvent('paste', { clipboardData: new DataTransfer() });
    // Firefox creates its own data store for a synthetic ClipboardEvent.
    event.clipboardData.setData('text/plain', value);
    if (event.clipboardData.getData('text/plain') !== value) throw Error('Invalid paste fixture');
    input.dispatchEvent(event);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  });
  assert.equal(await panel.locator('#manualCount').innerText(), 'Changes · 1');
  assert.equal(await panel.locator('#points').innerText(), 'CRLF → LF');
  await click('#showMarks');
  const marks = panel.locator('#preview mark');
  assert.deepEqual(await marks.allTextContents(), ['CRLF']);
  assert.match(await marks.first().getAttribute('title'), /U\+000D U\+000A/);
  await click('#deep');
  assert.equal(await marks.count(), 0);
  assert.equal(await panel.locator('#manualCount').innerText(), 'Changes · 0');
  await click('#deep');
  assert.deepEqual(await marks.allTextContents(), ['CRLF']);
  assert.equal(await panel.locator('#manualCount').innerText(), 'Changes · 1');
  await click('#showMarks');
  const special = '“A” — B…';
  await p.evaluate((s) => (document.querySelector('#a').textContent = s), special);
  await select('#a');
  await badge('4', 'Deep Clean');
  await overlay.waitFor({ state: 'attached' });
  assert.equal(await p.locator('#a').textContent(), special);
  await copy('#a', '"A" - B...', 'Selection', 4);
  await panel.locator('#deep:checked').waitFor({ state: 'attached' });
  await p.evaluate((s) => (document.querySelector('#a').textContent = s), 'A\r\nB…');
  await copy('#native', 'A\nB...', 'Copy button', 2);
  assert.deepEqual(await codes(), ['U+000D (CRLF)', 'U+2026']);
  await copy('#rich', 'A\nB...', 'Copy button', 2);
  await click('#settings summary');
  await click('#deep');
  await copy('#native', 'A\nB…', 'Copy button', 0);
  const many = 'A\u200B\u00A0\u202F\u2060\u2009\u200BB';
  await p.evaluate((s) => (document.querySelector('#a').textContent = s), many);
  await copy('#native', 'A   B', 'Copy button', 6);
  assert.deepEqual(await codes(), ['U+200B × 2', 'U+00A0', 'U+202F', 'U+2060']);
  assert.ok((await panel.locator('#codes').textContent()).endsWith('…'));
  console.log('Preview truncation and duplicates passed');
  console.log('Deep Clean selection, toolbar, settings and copy buttons passed');
} finally {
  remote?.disconnect();
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
