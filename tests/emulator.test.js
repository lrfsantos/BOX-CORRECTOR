// ============================================================
// Bateria de estresse contra o EMULADOR local (auditoria 11/12).
//零 portal real, 100% texto/DOM/JSON.
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startEmulator, EMULADOR_ALUNOS } from '../test-support/cnabox-emulator.js';

let emulador, browser, page, semNavegador = null;

test.before(async () => {
  emulador = await startEmulator({ port: 0 });
  try {
    const { launch } = await import('../lib/browser.js');
    ({ browser, page } = await launch({ headless: true, fresh: true }));
  } catch (err) { semNavegador = err.message; }
});
test.after(async () => {
  try { if (browser) await browser.close(); } catch { /* já fechado */ }
  if (emulador) await emulador.close();
});
const pular = t => { if (semNavegador) t.skip(semNavegador); };

test('emulador: scan filtra CONECTA/blacklist e lista turmas presenciais e Teen', async (t) => {
  pular(t);
  process.env.DRY_RUN = 'true';
  const { createCnabox } = await import('../lib/cnabox.js');
  const adapter = await createCnabox({ page, portalUrl: emulador.url.replace(/\/$/, '') });
  await page.goto(emulador.url, { waitUntil: 'domcontentloaded' });
  const classes = await adapter.scan();
  assert.deepEqual(classes.map(c => c.code), ['LAS-EMULADOR-15', 'A1-1-0006', 'TEEN-EMULADOR-01']);
});

test('emulador: 15 alunos x 5 lições com notas 0,5 em 0,5', async (t) => {
  pular(t);
  process.env.DRY_RUN = 'false';
  const { createCnabox } = await import('../lib/cnabox.js');
  const { newClassReport } = await import('../lib/panel.js');
  await page.goto(emulador.url, { waitUntil: 'domcontentloaded' });
  const adapter = await createCnabox({ page, portalUrl: emulador.url.replace(/\/$/, '') });
  await adapter.scan();
  const report = newClassReport('LAS-EMULADOR-15', 'Las Vegas 15');
  await adapter.execute('LAS-EMULADOR-15',
    { continuous: false, lessons: true, lessonMin: 7, lessonMax: 10, summative: {}, publish: false }, report);
  assert.equal(report.autoFilled, 75); // 5 lições x 15 alunos
  const saved = (await (await fetch(emulador.url + 'api/mock/consultar')).json()).saved;
  for (const aluno of Object.keys(saved['Consolidation Activities - U5'].alunos)) {
    const nota = Number(saved['Consolidation Activities - U5'].alunos[aluno].nota.replace(',', '.'));
    assert.equal(nota * 2, Math.round(nota * 2), `nota ${aluno} não é múltipla de 0,5`);
  }
});

test('emulador: Fly/CJ1 — Portfólio 21 (U1-U6, teto 5), prova 40 e Digital Content intactos', async (t) => {
  pular(t);
  process.env.DRY_RUN = 'false';
  const { createCnabox } = await import('../lib/cnabox.js');
  const { newClassReport } = await import('../lib/panel.js');
  await page.goto(emulador.url, { waitUntil: 'domcontentloaded' });
  const adapter = await createCnabox({ page, portalUrl: emulador.url.replace(/\/$/, '') });
  await adapter.scan();
  const d = await adapter.detalhes('A1-1-0006');
  assert.equal(d.avaliacoes.filter(a => /Portfolio/.test(a.descricao)).length, 6);
  assert.equal(d.avaliacoes.find(a => /Teste Escrito Final/.test(a.descricao))?.peso, 40);
  assert.ok(d.avaliacoes.some(a => /Digital content/i.test(a.descricao) && /Sincronizado/i.test(a.situacao)));
  const report = newClassReport('A1-1-0006', 'Georgia');
  await adapter.execute('A1-1-0006',
    { continuous: false, lessons: true, lessonMin: 7, lessonMax: 10, summative: {}, publish: false }, report);
  const saved = (await (await fetch(emulador.url + 'api/mock/consultar')).json()).saved;
  for (let u = 1; u <= 6; u++) {
    const key = `Portfolio - Unit ${u} - U${u}`;
    assert.ok(saved[key], `Portfólio ${key} não lançado`);
    for (const v of Object.values(saved[key].alunos)) {
      const nota = Number(v.nota.replace(',', '.'));
      assert.ok(nota > 0 && nota <= 5, `nota ${nota} fora de (0,5]`);
      assert.equal(nota * 2, Math.round(nota * 2), `nota ${nota} não é múltipla de 0,5`);
    }
  }
  assert.ok(!saved['Teste Escrito Final'], 'prova de 40 NUNCA é preenchida como lição');
  assert.ok(!saved['Digital content - Unit 1 - U1'], 'Digital Content Sincronizado intocado');
});

test('emulador: dois Felipe => AMBIGUOUS; sobrenome único desempata', async (t) => {
  pular(t);
  const { createPanel } = await import('../lib/panel.js');
  const painel = await createPanel();
  const call = text => fetch(painel.url + 'api/preview-list', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, max: '20', students: EMULADOR_ALUNOS }),
  }).then(r => r.json());
  assert.equal((await call('Felipe 8,0')).entries[0].status, 'AMBIGUOUS');
  assert.equal((await call('Misseno 8,0')).entries[0].status, 'MATCH');
  assert.equal((await call('Maria 8,0')).entries[0].status, 'AMBIGUOUS');
  await painel.close();
});
