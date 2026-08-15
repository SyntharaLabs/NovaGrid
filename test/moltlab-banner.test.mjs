import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const source = await readFile(new URL('public/index.html', root), 'utf8');

function between(text, start, end) {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `missing block ${start}`);
  return text.slice(from, to);
}

test('MoltLab artwork is an exact source-faithful embedded-only asset', async () => {
  const asset = await readFile(new URL('public/moltlab-nova-grid-banner.jpg', root));
  assert.equal(createHash('sha256').update(asset).digest('hex'), 'f44a8f3cd4e69009786076da7b664f2e88cb8b78a523bf165ea6cad294b4cd39');
  assert.match(source, /new URLSearchParams\(location\.search\)\.get\('embedded'\) === 'moltlab'/);
  assert.match(source, /document\.documentElement\.classList\.add\('moltlab-embedded'\)/);
  assert.match(source, /\.moltlab-banner\{display:none/);
  assert.match(source, /\.moltlab-embedded \.moltlab-banner\{display:block/);
});

test('MoltLab host banner stays diffuse and Nova Grid remains the primary game title', () => {
  const banner = between(source, '<header class="moltlab-banner"', '</header>');
  assert.match(banner, /<img src="\.\/moltlab-nova-grid-banner\.jpg" width="1190" height="456"/);
  assert.match(banner, /alt="MoltLab cosmic banner with red mascot"/);
  const style = between(source, '.moltlab-banner{', '}');
  assert.match(style, /border:0/);
  assert.match(style, /box-shadow:0 10px 30px rgba\(0,0,0,\.16\)/);
  assert.doesNotMatch(style, /border:1px/);
  assert.match(source, /\.moltlab-banner img\{[^}]*object-fit:cover;[^}]*object-position:50% 45%;[^}]*filter:brightness\(\.56\) saturate\(\.58\) contrast\(\.90\);[^}]*opacity:\.74/s);
  assert.match(source, /\.moltlab-banner::after\{[^}]*linear-gradient\(180deg,rgba\(6,8,13,\.22\),rgba\(6,8,13,\.62\)\)/s);
  assert.match(source, /\.moltlab-banner::before\{[^}]*radial-gradient\(70% 150% at 50% 40%,transparent 20%,rgba\(6,8,13,\.50\) 100%\)/s);
  assert.ok(source.indexOf('<h1>NOVA GRID</h1>') < source.indexOf('<header class="moltlab-banner"'));
  assert.match(source, /\.moltlab-embedded h1\{[^}]*margin-bottom:0/s);
  assert.match(source, /\.moltlab-banner\{[^}]*height:clamp\(72px,13vw,96px\)/s);
  assert.match(source, /@media\(max-width:560px\)[\s\S]*\.moltlab-banner\{height:70px/s);
});

test('standalone Nova Grid hierarchy remains unchanged outside embedded mode', () => {
  assert.match(source, /<body data-visual="nova-modern-v2">/);
  assert.match(source, /<h1>NOVA GRID<\/h1>/);
  assert.match(source, /\.moltlab-banner\{display:none/);
  assert.doesNotMatch(source, /body[^\n{]*\{[^}]*background-image:\s*url\([^)]*moltlab/s);
});
