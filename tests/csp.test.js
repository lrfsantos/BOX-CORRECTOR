// ============================================================
// box-corrector — higiene de CSP da UI (sem inline script/style)
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const uiDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');

test('nenhum arquivo ui/*.html contém <script> inline ou handlers inline', () => {
  for (const f of fs.readdirSync(uiDir).filter(f => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(uiDir, f), 'utf8');
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `${f}: <script> inline proibido`);
    assert.ok(!/\son(click|load|change|input|error)=/i.test(html), `${f}: handler inline proibido`);
  }
});

test('nenhum style="" inline no HTML (CSP style-src self)', () => {
  for (const f of fs.readdirSync(uiDir).filter(f => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(uiDir, f), 'utf8');
    assert.ok(!/\sstyle="/i.test(html), `${f}: style inline proibido`);
  }
});

test('nenhuma origem externa na UI (sem CDN, sem fontes remotas)', () => {
  for (const f of fs.readdirSync(uiDir).filter(f => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(uiDir, f), 'utf8');
    assert.ok(!/https?:\/\//i.test(html), `${f}: referência externa proibida`);
  }
});
