const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { check } = require('../tools/stamp.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('offline cache is stamped with the current files', () => {
  const { hash, current } = check();
  assert.equal(current, hash, 'run `npm run stamp`');
});
test('everything the page loads is cached for offline play', () => {
  const { files } = check(), html = read('index.html'), css = read('style.css');
  const used = [...html.matchAll(/(?:src|href)="([^"]+)"/g), ...css.matchAll(/url\(([^)]+)\)/g)].map(m => m[1]);
  used.push(...JSON.parse(read('manifest.webmanifest')).icons.map(i => i.src));
  for (const f of used) assert.ok(files.includes(f), `${f} is not in sw.js`);
});
