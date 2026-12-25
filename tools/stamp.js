/* Writes a hash of the cached files into sw.js, so installed copies pick up changes. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..'), sw = path.join(root, 'sw.js');
function check() {
  const src = fs.readFileSync(sw, 'utf8');
  const files = [...src.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const h = crypto.createHash('sha256');
  for (const f of files) h.update(f).update(fs.readFileSync(path.join(root, f)));
  return { src, files, hash: h.digest('hex').slice(0, 12), current: src.match(/const VERSION = '([^']*)'/)[1] };
}
if (require.main === module) {
  const { src, hash } = check();
  fs.writeFileSync(sw, src.replace(/const VERSION = '[^']*'/, `const VERSION = '${hash}'`));
  console.log('sw.js version', hash);
}
module.exports = { check };
