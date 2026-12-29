import assert from 'node:assert/strict';
export async function check(context, base) {
  const page = await context.newPage();
  const popup = await context.newPage();
  for (const p of [page, popup]) {
    p.setDefaultTimeout(7500);
    p.on('pageerror', (err) => console.error('Page error', err.message));
  }
  // Serve a local fixture at the matched origin. Never contact ChatGPT.
  await context.route(/^https?:/, (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `
    <!doctype html><meta charset="utf-8"><p id="a">ABC&#8203;def&#8239;1</p>
    <button id="native" data-testid="copy-turn-action-button" onclick="
    navigator.clipboard.writeText('Button:' + document.querySelector('p').textContent)
      .then(()=>this.dataset.done='yes',()=>this.dataset.done='no')">Copy</button>
    <button id="items" data-testid="copy-turn-action-button" onclick="
    navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob(['Items:' + document.querySelector('p').textContent],{type:'text/plain'}),
      'text/html': new Blob(['<em>rich</em>'],{type:'text/html'})
    })]).then(()=>this.dataset.done='yes',()=>this.dataset.done='no')">Copy</button>
    <textarea id="paste"></textarea>`,
    }),
  );
  await page.goto('https://chatgpt.com/extension-test');
  if (base) {
    await popup.goto(base + 'popup.html');
    await popup.waitForSelector('#clean:checked');
    console.log('Popup loaded');
    assert.equal(await popup.locator('#language').count(), 0);
  }
  const raw = 'ABC\u200Bdef\u202F1',
    cleaned = 'ABCdef 1';
  async function paste() {
    await page.fill('textarea', '');
    await page.press('textarea', 'Control+v');
    return await page.inputValue('textarea');
  }
  // A click can finish before the asynchronous clipboard write completes.
  async function copyFromButton(selector) {
    await page.click(selector);
    await page.waitForSelector(selector + '[data-done]');
    assert.equal(
      await page.getAttribute(selector, 'data-done'),
      'yes',
      selector + ' clipboard write failed',
    );
    return await paste();
  }
  async function selection() {
    await page.bringToFront();
    await page.click('#a');
    await page.evaluate(() => window.getSelection().selectAllChildren(document.getElementById('a')));
    await page.keyboard.press('Control+c');
    return await paste();
  }
  async function mode(value) {
    await popup.bringToFront();
    await popup.setChecked('#clean', value === 'clean');
    await popup.waitForFunction(
      (value) =>
        new Promise((resolve) =>
          (globalThis.browser ?? chrome).storage.local
            .get('rules')
            .then((r) => resolve(r.rules?.mode === value)),
        ),
      value,
    );
    await page.bringToFront();
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    );
  }
  const layer = page.locator('[data-clean-clipboard-marks]');
  await page.bringToFront();
  await page.evaluate(() => getSelection().selectAllChildren(document.getElementById('a')));
  await layer.waitFor({ state: 'attached' });
  assert.equal(await page.locator('#a').textContent(), raw);
  assert.equal(await page.evaluate(() => getSelection().getRangeAt(0).toString()), raw);
  await page.keyboard.press('Control+c');
  assert.equal(await paste(), cleaned);
  await page.evaluate(() => getSelection().removeAllRanges());
  await layer.waitFor({ state: 'detached' });
  console.log('Selection markers and clean copy passed');
  assert.equal(await copyFromButton('#native'), 'Button:' + cleaned);
  console.log('Button copy passed');
  await page.fill('textarea', raw);
  await page.press('textarea', 'Control+a');
  await page.press('textarea', 'Control+c');
  assert.equal(await paste(), raw);
  console.log('Native editable copy preserved');
  await page.evaluate(() => {
    document.addEventListener(
      'copy',
      (e) => {
        e.clipboardData.setData('text/plain', getSelection().toString());
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true,
    );
  });
  assert.equal(await selection(), cleaned);
  console.log('Site with custom selection handler passed');
  if (await page.evaluate(() => typeof ClipboardItem === 'function' && !!navigator.clipboard.write)) {
    assert.equal(await copyFromButton('#items'), 'Items:' + cleaned);
    console.log('ClipboardItem button passed');
  }
  for (const url of ['https://unrelated.test/', 'http://example.test/']) {
    await page.goto(url);
    await page.waitForLoadState('load');
    assert.equal(await selection(), cleaned);
    await page.fill('textarea', raw);
    await page.press('textarea', 'Control+a');
    await page.press('textarea', 'Control+c');
    assert.equal(await paste(), raw);
    if (url.startsWith('https:')) {
      assert.equal(await copyFromButton('#native'), 'Button:' + raw);
    }
    console.log(url, 'selection, native editing and Copy button scope passed');
  }
  if (!base) return;
  await page.goto('https://chatgpt.com/extension-test');
  await mode('monitor');
  assert.equal(await selection(), raw);
  await mode('clean');
  await popup.bringToFront();
  await popup.click('#settings summary');
  await popup.click('#hidden');
  await page.bringToFront();
  assert.equal(await selection(), 'ABC\u200Bdef 1');
  console.log('Mode and rule changes passed');
  await popup.bringToFront();
  await popup.click('#hidden');
  await popup.click('#settings summary');
  await popup.click('#inspector summary');
  await popup.click('#example');
  assert.equal(await popup.innerText('#manualCount'), 'Changes · 3');
  if (process.env.PREVIEW_DIR) {
    await popup.locator('body').screenshot({ path: process.env.PREVIEW_DIR + '/inspect.png' });
    await popup.click('#inspector summary');
    await popup.locator('body').screenshot({ path: process.env.PREVIEW_DIR + '/auto.png' });
    await popup.click('#inspector summary');
  }
  const markers = popup.locator('#preview mark');
  const original = await popup.inputValue('#input');
  await popup.click('#showMarks');
  assert.deepEqual(await markers.allTextContents(), ['ZWSP', 'NBSP', 'NNBSP']);
  assert.match(
    await markers.first().getAttribute('title'),
    /U\+200B · Zero Width Space\nHidden break · Remove/,
  );
  await popup.click('#settings summary');
  await popup.click('#hidden');
  assert.deepEqual(await markers.allTextContents(), ['NBSP', 'NNBSP']);
  await popup.click('#hidden');
  await popup.click('#deep');
  assert.deepEqual(await markers.allTextContents(), ['ZWSP', 'NBSP', '—', 'NNBSP']);
  await popup.click('#deep');
  assert.deepEqual(await markers.allTextContents(), ['ZWSP', 'NBSP', 'NNBSP']);
  await popup.click('#settings summary');
  await popup.click('#showMarks');
  assert.equal(await popup.inputValue('#input'), original);
  assert.ok(await popup.isVisible('#input'));
  await popup.fill('#input', '<b>🙂</b>\u200B\u0007\u200D');
  await popup.click('#showMarks');
  assert.equal(await popup.locator('#preview b').count(), 0);
  assert.deepEqual(await markers.allTextContents(), ['ZWSP', 'BEL']);
  await popup.click('#clear');
  assert.equal(await markers.count(), 0);
  assert.ok(await popup.isDisabled('#showMarks'));
  await popup.click('#example');
  await popup.click('#showMarks');
  if (process.env.PREVIEW_DIR) {
    await popup.locator('body').screenshot({ path: process.env.PREVIEW_DIR + '/marks.png' });
  }
  console.log('Invisible character preview passed');
  await popup.click('#copy');
  await popup.locator('#copy').filter({ hasText: '✓ Copied' }).waitFor();
  await page.bringToFront();
  assert.equal(await paste(), 'Coffee and tea — 10 euros');
  await popup.reload();
  await popup.waitForSelector('html[lang=en]');
  assert.equal(await popup.inputValue('#input'), '');
  assert.deepEqual(
    await popup.evaluate(async () =>
      Object.keys(await (globalThis.browser ?? chrome).storage.local.get(null)).sort(),
    ),
    ['rules'],
  );
  console.log('Inspector, clipboard and persistence passed');
}
