import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const icons = Object.fromEntries([16, 32, 48, 128].map((s) => [s, 'icons/' + s + '.png']));
const matches = ['http://*/*', 'https://*/*'];
const manifest = {
  manifest_version: 3,
  name: 'Clean Clipboard',
  version,
  description:
    'Spot invisible characters as you select text on the web. Clean on copy with one switch, or inspect pasted text locally.',
  icons,
  permissions: ['storage'],
  action: { default_icon: icons, default_popup: 'popup.html', default_title: 'Clean Clipboard' },
  content_scripts: [
    { matches, js: ['content.js'], run_at: 'document_start' },
    { matches: ['https://chatgpt.com/*'], js: ['page.js'], run_at: 'document_start', world: 'MAIN' },
  ],
};
for (const target of ['chromium', 'firefox']) {
  const outdir = 'dist/' + target;
  await rm(outdir, { recursive: true, force: true });
  await mkdir(outdir, { recursive: true });
  await cp('static', outdir, { recursive: true });
  const config = structuredClone(manifest);
  config.background =
    target === 'firefox' ? { scripts: ['background.js'] } : { service_worker: 'background.js' };
  if (target === 'firefox')
    config.browser_specific_settings = {
      gecko: {
        id: 'clean-clipboard@vkramar-dev',
        strict_min_version: '142.0',
        data_collection_permissions: { required: ['none'] },
      },
    };
  await writeFile(outdir + '/manifest.json', JSON.stringify(config, null, 2) + '\n');
  await build({
    entryPoints: ['src/background.ts', 'src/content.ts', 'src/page.ts', 'src/popup.ts'],
    bundle: true,
    outdir,
    target: ['chrome120', 'firefox140'],
    format: 'iife',
    charset: 'utf8',
  });
  const contents = {};
  for (const file of (await readdir(outdir, { recursive: true, withFileTypes: true })).filter((f) =>
    f.isFile(),
  )) {
    const path = (file.parentPath + '/' + file.name).replaceAll('\\', '/');
    contents[path.slice(outdir.length + 1)] = await readFile(path);
  }
  const bytes = zipSync(contents, { level: 9, mtime: new Date(2026, 0, 1) });
  await writeFile('dist/CleanClipboard-' + target + '-' + version + '.zip', bytes);
}
