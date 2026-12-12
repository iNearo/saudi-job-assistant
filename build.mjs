// The extension in src/ runs as is (plain scripts, no bundling): Load unpacked → src/.
// This copies it to dist/ for a release zip. --version=1.2.3 stamps the version (from the git tag in CI).
import { cp, rm, readFile, writeFile } from 'node:fs/promises';

const versionArg = process.argv.find((a) => a.startsWith('--version='))?.split('=')[1];
await rm('dist', { recursive: true, force: true });
await cp('src', 'dist', { recursive: true });
if (versionArg) {
  const m = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
  m.version = versionArg.replace(/^v/, '');
  await writeFile('dist/manifest.json', JSON.stringify(m, null, 2));
}
console.log('dist/ ready');
