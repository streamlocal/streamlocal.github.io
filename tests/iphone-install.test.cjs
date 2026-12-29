const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const text = file => fs.readFileSync(path.join(root, file), 'utf8');

test('both entry points install the same standalone app with the same Apple icon', () => {
  const entry = text('index.html');
  assert.equal(text('StreamLocal.html'), entry);
  assert.match(entry, /rel="manifest" href="\.\/manifest\.webmanifest"/);
  assert.match(entry, /rel="apple-touch-icon" sizes="180x180" href="\.\/icons\/apple-touch-icon\.png"/);
  assert.match(entry, /name="apple-mobile-web-app-capable" content="yes"/);
  const manifest = JSON.parse(text('manifest.webmanifest'));
  assert.equal(manifest.name, 'Stream Local');
  assert.equal(manifest.display, 'standalone');
  for (const field of ['id', 'scope', 'start_url']) {
    assert.equal(new URL(manifest[field], 'https://streamlocal.github.io/manifest.webmanifest').href, 'https://streamlocal.github.io/');
  }
  const assets = [...manifest.icons.map(icon => [icon.src, icon.sizes]), ['./icons/apple-touch-icon.png', '180x180']];
  for (const [file, sizes] of assets) {
    const buf = fs.readFileSync(path.join(root, file));
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(buf.subarray(12, 16).toString(), 'IHDR');
    assert.equal(buf.readUInt32BE(16) + 'x' + buf.readUInt32BE(20), sizes);
  }
});
