// ============================================================
// box-corrector — testes do Painel Local (lib/panel.js)
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const panels = [];

async function startPanel(adapter) {
  const { createPanel } = await import('../lib/panel.js');
  const p = await createPanel({ adapter });
  panels.push(p);
  return p;
}

test.after?.(async () => { for (const p of panels) await p.close(); });

const fakeClasses = [
  { code: 'MAST1-0069', name: 'São Paulo' },
  { code: 'MAST1-0070', name: '' },
];

test('painel sobe em 127.0.0.1 com token e CSP estrita na UI', async () => {
  const p = await startPanel();
  const res = await fetch(p.url);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'/);
  assert.ok(!csp.includes('unsafe-inline'));
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const html = await res.text();
  assert.ok(!/<script(?![^>]*src=)/i.test(html), 'sem script inline na UI');
  assert.ok(!/on(click|load|change)=/i.test(html), 'sem handlers inline na UI');
  // rota fora do token => 404
  const bad = await fetch(p.url.replace(/\/[^/]+\/$/, '/outro-token/') + 'api/state');
  assert.equal(bad.status, 404);
});

test('GET /api/state reflete o estado atual', async () => {
  const p = await startPanel();
  const st = await (await fetch(p.url + 'api/state')).json();
  assert.equal(st.status, 'idle');
  assert.deepEqual(st.classes, []);
});

test('POST /api/scan popula turmas via adapter injetável', async () => {
  const p = await startPanel({ scan: async () => fakeClasses, execute: async () => { throw new Error('não deve rodar'); } });
  const r = await (await fetch(p.url + 'api/scan', { method: 'POST', body: '{}' })).json();
  assert.equal(r.ok, true);
  assert.deepEqual(r.classes, fakeClasses);
  const st = await (await fetch(p.url + 'api/state')).json();
  assert.equal(st.classes.length, 2);
  // defaults: continuous true, faixa 7,00-10,00, publish false
  assert.equal(st.selected['MAST1-0069'].publish, false);
  assert.equal(st.selected['MAST1-0069'].continuous, true);
});

test('POST /api/preview-list valida lista contra o teto informado', async () => {
  const p = await startPanel();
  const call = (text, max) => fetch(p.url + 'api/preview-list', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, max }),
  }).then(r => r.json());

  const ok = await call('Ana Silva 8,5\nBruno\t9', '10');
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.entries, [
    { name: 'Ana Silva', grade: '8,50', status: 'OK', matched: null },
    { name: 'Bruno', grade: '9,00', status: 'OK', matched: null },
  ]);

  const fora = await call('Ana 11,00', '10');
  assert.equal(fora.entries[0].status, 'ACIMA DO TETO');

  const semTeto = await call('Ana 8,5', 'xpto');
  assert.equal(semTeto.ok, false);
});

test('POST /api/preview-list: prévia por aluno (MATCH/AMBIGUOUS/MISSING)', async () => {
  const p = await startPanel();
  const call = (text) => fetch(p.url + 'api/preview-list', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, max: '10', students: ['Ana Silva', 'Ana Souza', 'Bruno Souza'] }),
  }).then(r => r.json());

  const r = await call('Ana Silva 8,5\nAna 5,0\nZeca 7,0');
  assert.deepEqual(r.entries, [
    { name: 'Ana Silva', grade: '8,50', status: 'MATCH', matched: 'Ana Silva' },
    { name: 'Ana', grade: '5,00', status: 'AMBIGUOUS', matched: null }, // "Ana" casa com duas
    { name: 'Zeca', grade: '7,00', status: 'MISSING', matched: null }, // não está na turma
  ]);
});

test('POST /api/run: isolamento de payload entre duas turmas simultâneas', async () => {
  const seen = [];
  const p = await startPanel({
    scan: async () => fakeClasses,
    execute: async (code, cfg) => {
      seen.push({ code, continuous: cfg.continuous, publish: cfg.publish, min: cfg.lessonMin });
      const { newClassReport } = await import('../lib/panel.js');
      const cls = newClassReport(code);
      cls.autoFilled = 5;
      return cls;
    },
  });
  await fetch(p.url + 'api/scan', { method: 'POST', body: '{}' });
  const r = await (await fetch(p.url + 'api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classes: {
      'MAST1-0069': { continuous: true, lessonMin: '7,00', lessonMax: '10,00', summative: {}, publish: false },
      'MAST1-0070': { continuous: false, lessonMin: '8,00', lessonMax: '9,00', summative: {}, publish: true },
    } }),
  })).json();
  assert.equal(r.ok, true);
  // cada turma recebeu EXATAMENTE a própria config (faixa já numérica)
  assert.deepEqual(seen, [
    { code: 'MAST1-0069', continuous: true, publish: false, min: 7 },
    { code: 'MAST1-0070', continuous: false, publish: true, min: 8 },
  ]);
  assert.match(r.report.text, /MAST1-0069/);
  assert.match(r.report.text, /Lançadas automaticamente: 5/);
});

test('POST /api/run BLOQUEIA modo inválido e prova com preenchimento aleatório', async () => {
  const seenPublish = [];
  const p = await startPanel();
  const call = (cfg) => fetch(p.url + 'api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classes: { 'MAST1-0069': cfg } }),
  }).then(r => r.json());

  // modo 'random' em avaliação NÃO somativa => rejeitado por modo inválido
  const bad = await call({ continuous: true, summative: { 'Avaliação Contínua Mid': 'random' }, publish: false });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /só Manual ou Colar Lista/);

  // prova com label somativa jamais aceita modo automático
  const prova = await call({ continuous: true, summative: { 'Teste Escrito Final': 'random' }, publish: false });
  assert.equal(prova.ok, false);
  assert.match(prova.error, /somativa/);

  // null e array passavam como 'object' — agora bloqueados
  const nulo = await call({ lessonMin: '7,00', lessonMax: '10,00', summative: { 'Avaliação Contínua Mid': null }, publish: false });
  assert.equal(nulo.ok, false);
  assert.match(nulo.error, /só Manual ou Colar Lista/);
  const lista = await call({ lessonMin: '7,00', lessonMax: '10,00', summative: { 'Avaliação Contínua Mid': [] }, publish: false });
  assert.equal(lista.ok, false);
  // lista colada legítima passa (com adapter funcional)
  const painelOk = await startPanel({
    execute: async (code) => { const { newClassReport } = await import('../lib/panel.js'); return newClassReport(code); },
  });
  const okLista = await fetch(painelOk.url + 'api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classes: { 'MAST1-0069': { lessonMin: '7,00', lessonMax: '10,00', summative: { 'Teste Oral Mid': { list: 'Ana 8,5' } }, publish: false } } }),
  }).then(r => r.json());
  assert.equal(okLista.ok, true);

  // publish truthy acidental ('false' em string) é normalizado para false
  const pub = await startPanel({
    execute: async (code, cfg) => { seenPublish.push(cfg.publish); const { newClassReport } = await import('../lib/panel.js'); return newClassReport(code); },
  });
  seenPublish.length = 0;
  await fetch(pub.url + 'api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classes: { 'MAST1-0069': { lessonMin: '7,00', lessonMax: '10,00', summative: {}, publish: 'false' } } }),
  });
  assert.equal(seenPublish[0], false);

  // JSON quebrado => 400 (não 500)
  const quebrado = await fetch(p.url + 'api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{invalido' });
  assert.equal(quebrado.status, 400);

  // falha de validação NÃO muda o status para 'error' nem trava a próxima execução
  const st = await (await fetch(p.url + 'api/state')).json();
  assert.equal(st.status, 'idle');

  // turma sem código
  const semCodigo = await call({});
  assert.equal(semCodigo.ok, false);
});

test('POST /api/scan: 409 durante varredura ou execução', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const p = await startPanel({
    scan: async () => { await gate; return fakeClasses; },
  });
  const first = fetch(p.url + 'api/scan', { method: 'POST', body: '{}' });
  await new Promise(r => setTimeout(r, 50));
  const second = await fetch(p.url + 'api/scan', { method: 'POST', body: '{}' });
  assert.equal(second.status, 409);
  release();
  const r1 = await (await first).json();
  assert.equal(r1.ok, true);
});

test('POST /api/run: faixa de lições com vírgula é convertida e validada', async () => {
  const seen = [];
  const p = await startPanel({
    execute: async (code, cfg) => {
      seen.push({ min: cfg.lessonMin, max: cfg.lessonMax });
      const { newClassReport } = await import('../lib/panel.js');
      return newClassReport(code);
    },
  });
  const call = (cfg) => fetch(p.url + 'api/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classes: { 'MAST1-0069': cfg } }),
  }).then(r => r.json());

  const ok = await call({ lessonMin: '7,00', lessonMax: '10,00', summative: {}, publish: false });
  assert.equal(ok.ok, true);
  assert.deepEqual(seen[0], { min: 7, max: 10 }); // numéricos limpos

  const invertida = await call({ lessonMin: '10,00', lessonMax: '7,00', summative: {}, publish: false });
  assert.equal(invertida.ok, false);
  assert.match(invertida.error, /faixa.*inválida/);

  const acima = await call({ lessonMin: '9,00', lessonMax: '15,00', summative: {}, publish: false });
  assert.equal(acima.ok, false);

  // lessons: false pula a validação da faixa (professor desmarcou Lições)
  const semLicoes = await call({ lessons: false, lessonMin: 'xpto', lessonMax: '', summative: {}, publish: false });
  assert.equal(semLicoes.ok, true);
});

test('POST /api/run: 409 Conflict em chamada dupla (duplo clique)', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const p = await startPanel({
    execute: async (code) => { await gate; const { newClassReport } = await import('../lib/panel.js'); return newClassReport(code); },
  });
  const body = JSON.stringify({ classes: { 'MAST1-0069': { lessonMin: '7,00', lessonMax: '10,00', summative: {}, publish: false } } });
  const first = fetch(p.url + 'api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  await new Promise(r => setTimeout(r, 50)); // deixa a 1ª entrar em 'running'
  const second = await fetch(p.url + 'api/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error, 'execução já em andamento');
  release();
  const r1 = await (await first).json();
  assert.equal(r1.ok, true);
});

test('POST /api/scan anexa avaliações reais por turma quando o adapter as lê', async () => {
  const p = await startPanel({
    scan: async () => fakeClasses,
    detalhes: async code => ({
      code,
      avaliacoes: [
        { descricao: 'Portfolio - Unit 1 - U1', situacao: 'Pendente', tipo: 'Portfólio', peso: 5 },
        { descricao: 'Teste Escrito Final', situacao: 'Pendente', tipo: 'Teste Escrito', peso: 40 },
      ],
    }),
    execute: async () => { throw new Error('não deve rodar'); },
  });
  const r = await (await fetch(p.url + 'api/scan', { method: 'POST', body: '{}' })).json();
  assert.equal(r.classes[0].avaliacoes.length, 2);
  assert.equal(r.classes[0].avaliacoes[1].peso, 40);
});

test('UI: turmas e pendências aparecem ANTES de qualquer caixa de notas', () => {
  const html = fs.readFileSync(new URL('../ui/painel.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('id="turmas"') < html.indexOf('id="guiado"'), 'turmas antes do guiado');
  assert.match(html, /<section id="guiado" hidden>/);
  const js = fs.readFileSync(new URL('../ui/painel.js', import.meta.url), 'utf8');
  assert.match(js, /guiado[']\).hidden = true/, 'guiado só aparece após seleção');
  assert.ok(!/onclick=/i.test(html), 'sem onclick inline (CSP)');
});
