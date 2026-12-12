// ============================================================
// box-corrector — End-to-end contra o clone mock local (2B-2)
// Nada aqui toca o portal real. ZERO imagens/screenshots:
// toda verificação é feita por texto, DOM e JSON.
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startMock } from '../test-support/mock-cnabox.js';

const ORAL = 'Oral Test - FINAL';
const ESCRITO = 'Written Test - FINAL';

const ORAL_LISTA = [
  'Aluno Teste 1 9,50', 'Aluno Teste 2 8,00', 'Aluno Teste 3 7,50',
  'Aluno Teste 4 10,00', 'Aluno Teste 5 6,00', 'Aluno Teste 6 21,00', // 21 > teto 20
].join('\n');
const ESCRITO_LISTA = [
  'Aluno Teste 1 15,50', 'Aluno Teste 2 20,00', 'Aluno Teste 3 18,00',
  'Aluno Teste 4 12,00', 'Aluno Teste 5 0,00', 'Aluno Teste 6 19,50',
].join('\n');

function config(publish) {
  return {
    continuous: true,
    lessons: true,
    lessonMin: 7,
    lessonMax: 10,
    summative: {
      'Oral Test Final': { list: ORAL_LISTA },
      'Written Test Final': { list: ESCRITO_LISTA },
    },
    publish,
  };
}

let mock, browser, page;
let semNavegador = null;

test.before(async () => {
  mock = await startMock({ port: 0 });
  try {
    const { launch } = await import('../lib/browser.js');
    ({ browser, page } = await launch({ headless: true, fresh: true }));
  } catch (err) {
    semNavegador = err.message; // CI sem Edge/Chrome: testes marcados como skipped
  }
});

test.after(async () => {
  try { if (browser) await browser.close(); } catch { /* já fechado */ }
  if (mock) await mock.close();
});

function pularSeSemNavegador(t) {
  if (semNavegador) t.skip(`navegador indisponível: ${semNavegador}`);
}

async function consultar() {
  return (await fetch(mock.url + 'api/mock/consultar')).json();
}

async function resetar() {
  await fetch(mock.url + 'api/mock/reset', { method: 'POST' });
  await page.goto(mock.url, { waitUntil: 'domcontentloaded' }); // volta à tela de escola
}

async function executar(dryRun, cfg) {
  process.env.DRY_RUN = dryRun ? 'true' : 'false';
  const { createCnabox } = await import('../lib/cnabox.js');
  const { newClassReport } = await import('../lib/panel.js');
  const adapter = await createCnabox({ page, portalUrl: mock.url.replace(/\/$/, '') });
  const classes = await adapter.scan();
  const report = newClassReport('MAST1-0069', 'Houston');
  await adapter.execute('MAST1-0069', cfg, report);
  return { classes, report };
}

async function savedAte(quantidade) {
  for (let i = 0; i < 40; i++) {
    const data = await consultar();
    if (Object.keys(data.saved).length >= quantidade) return data.saved;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('mock não registrou todas as avaliações a tempo');
}

test('2B-3: login automático via creds loga no mock /Account/Login e varre', async (t) => {
  pularSeSemNavegador(t);
  process.env.DRY_RUN = 'true';
  const { createCnabox } = await import('../lib/cnabox.js');
  const adapter = await createCnabox({
    page,
    portalUrl: mock.url.replace(/\/$/, ''),
    creds: { user: 'professor@teste.local', pass: 's3nh4-de-teste' },
  });
  await page.goto(mock.url + 'Account/Login', { waitUntil: 'domcontentloaded' });
  const classes = await adapter.scan();
  assert.ok(!page.url().includes('Account/Login'), 'deve sair da tela de login');
  assert.deepEqual(classes.map(c => c.code), ['MAST1-0069', 'TEEN_UP5-0002']);
});

test('2B-2: DRY_RUN=true varre, preenche em simulação e NUNCA salva', async (t) => {
  pularSeSemNavegador(t);
  await resetar();
  const cfgManual = {
    ...config(false),
    summative: { 'Oral Test Final': 'manual', 'Written Test Final': 'manual' },
  };
  const { classes, report } = await executar(true, cfgManual);

  // Blacklist filtrada em scan() sem abortar a listagem (CONECTA também).
  assert.deepEqual(classes.map(c => c.code), ['MAST1-0069', 'TEEN_UP5-0002']);
  assert.ok(!classes.some(c => /A1-2-0240|MAST1-0372|MAST2-0381/.test(c.code)));

  const saved = (await consultar()).saved;
  assert.deepEqual(saved, {}, 'DRY_RUN=true não pode gravar nenhuma nota');

  assert.ok(report.pending.some(p => /DRY_RUN=true/.test(p.reason) && /simulação/.test(p.reason)));
  // O modal real usa div.row + input[name="Nota"]: 5 unidades (U5-U9) x 6 alunos = 30 campos.
  const simulados = report.pending
    .filter(p => /DRY_RUN=true/.test(p.reason))
    .reduce((soma, p) => soma + Number(/(\d+) campo\(s\)/.exec(p.reason)?.[1] ?? 0), 0);
  assert.equal(simulados, 30, 'DRY_RUN deve preencher 30 campos em simulação');
  // Lições Web jamais aberta (nem mesmo no clone).
  const abertas = await page.evaluate(() => window._mockAbertas || []);
  assert.ok(!abertas.includes('avaliacao3'), 'accordion Lições Web foi aberto');
});

test('2B-2: DRY_RUN=false contra o mock preenche, valida tetos e publica só se pedido', async (t) => {
  pularSeSemNavegador(t);
  await resetar();
  const { report } = await executar(false, config(true));

  const saved = await savedAte(7);
  const esperadas = [
    ...[5, 6, 7, 8, 9].map(u => `Consolidation Activities - U${u}`),
    ORAL, ESCRITO,
  ];
  for (const nome of esperadas) assert.ok(saved[nome], `avaliação não salva: ${nome}`);

  // Formatação brasileira em TODAS as notas gravadas (sem ponto decimal).
  for (const [av, payload] of Object.entries(saved)) {
    for (const [aluno, v] of Object.entries(payload.alunos)) {
      assert.match(v.nota, /^\d{1,2},\d{2}$/, `${av}/${aluno}: ${v.nota}`);
    }
  }

  // Lições => faixa 7,00–10,00 (Avaliação Contínua já está Realizado no mock).
  for (const u of [5, 6, 7, 8]) {
    const v = Number(saved[`Consolidation Activities - U${u}`].alunos['Aluno Teste 1'].nota.replace(',', '.'));
    assert.ok(v >= 7 && v <= 10, `lição U${u} fora da faixa: ${v}`);
  }
  // U9 tem teto dinâmico 5: a faixa 7-10 é limitada ao teto, nunca estoura.
  for (const aluno of Object.keys(saved['Consolidation Activities - U9'].alunos)) {
    const v = Number(saved['Consolidation Activities - U9'].alunos[aluno].nota.replace(',', '.'));
    assert.ok(v >= 0 && v <= 5, `lição U9 (teto 5) estourada: ${aluno} ${v}`);
  }
  // 5 lições (U5-U9), 6 alunos cada = 30 campos (contínua já Realizado).
  assert.equal(report.autoFilled, 30);

  // Provas: lista colada, teto dinâmico e toggle SIM/NÃO.
  assert.equal(saved[ESCRITO].alunos['Aluno Teste 1'].nota, '15,50');
  assert.equal(saved[ESCRITO].alunos['Aluno Teste 6'].feito, true);
  assert.equal(saved[ESCRITO].publicar, true);
  assert.equal(saved[ORAL].alunos['Aluno Teste 6'].nota, '0,00', 'nota 21,00 acima do teto 20');
  assert.equal(saved[ORAL].alunos['Aluno Teste 6'].feito, false);
  assert.equal(report.fromList, 11);

  const pend = report.pending.find(p => p.evaluation === ORAL && p.student === 'Aluno Teste 6');
  assert.ok(pend, 'aluno com nota acima do teto deve ir para o relatório');
  assert.match(pend.reason, /teto 20/);

  const abertas = await page.evaluate(() => window._mockAbertas || []);
  assert.ok(!abertas.includes('avaliacao3'), 'accordion Lições Web foi aberto');
});

test('2B-3: salvamento não confirmado (badge continua Pendente) aborta o lote', async (t) => {
  pularSeSemNavegador(t);
  await resetar();
  process.env.DRY_RUN = 'false';
  const { createCnabox } = await import('../lib/cnabox.js');
  const { newClassReport } = await import('../lib/panel.js');
  const adapter = await createCnabox({ page, portalUrl: mock.url.replace(/\/$/, '') });
  await adapter.scan();
  // Depois do scan (a troca de escola recarrega o documento e zeraria a flag).
  await page.evaluate(() => { window._mockModoFalha = true; });
  const cfgManual = {
    ...config(false),
    summative: { 'Oral Test Final': 'manual', 'Written Test Final': 'manual' },
  };
  await assert.rejects(
    () => adapter.execute('MAST1-0069', cfgManual, newClassReport('MAST1-0069', 'Houston')),
    /Salvamento não confirmado/,
    'lote deve abortar na primeira avaliação sem confirmação',
  );
  await page.evaluate(() => { window._mockModoFalha = false; });
});

test('2B-3: login recusado (senha inválida) aborta o scan sem expor credenciais', async (t) => {
  pularSeSemNavegador(t);
  process.env.DRY_RUN = 'true';
  const { createCnabox } = await import('../lib/cnabox.js');
  const adapter = await createCnabox({
    page,
    portalUrl: mock.url.replace(/\/$/, ''),
    creds: { user: 'professor@teste.local', pass: 'senha-recusada' },
  });
  await page.goto(mock.url + 'Account/Login', { waitUntil: 'domcontentloaded' });
  await assert.rejects(adapter.scan(), (e) => {
    assert.match(e.message, /Login automático não concluiu/);
    assert.match(e.message, /senha inválidos/i);
    assert.ok(!e.message.includes('senha-recusada'), 'a senha não pode aparecer na mensagem');
    return true;
  });
});

test('2B-3: livros novos (TEEN_UP5) — Written/Oral Production e Project com faixas próprias', async (t) => {
  pularSeSemNavegador(t);
  await resetar();
  process.env.DRY_RUN = 'false';
  const { createCnabox } = await import('../lib/cnabox.js');
  const { newClassReport } = await import('../lib/panel.js');
  const adapter = await createCnabox({ page, portalUrl: mock.url.replace(/\/$/, '') });
  const classes = await adapter.scan();
  assert.ok(classes.some(c => c.code === 'TEEN_UP5-0002'), 'Sala 02V (presencial virtual) deve ser permitida');
  assert.ok(!classes.some(c => /CONECTA/i.test(c.code)), 'turma CONECTA deve ser bloqueada silenciosamente');
  const report = newClassReport('TEEN_UP5-0002', 'Teens Up 5');
  await adapter.execute('TEEN_UP5-0002',
    { continuous: true, lessons: false, summative: {}, publish: false }, report);
  const data = await savedAte(3);
  const faixas = {
    'Written Production - U1': [7, 10],
    'Oral Production - U1': [10, 15],
    'Project - U1': [7, 10],
  };
  for (const [av, [lo, hi]] of Object.entries(faixas)) {
    assert.ok(data[av], `avaliação não salva: ${av}`);
    for (const [aluno, v] of Object.entries(data[av].alunos)) {
      const n = Number(v.nota.replace(',', '.'));
      assert.ok(n >= lo && n <= hi, `${av}/${aluno} fora da faixa ${lo}-${hi}: ${n}`);
    }
  }
  assert.equal(report.autoFilled, 18); // 3 avaliações x 6 alunos
});

test('2B-3: Publicar em DRY_RUN=true só simula a contagem e fecha em Fechar', async (t) => {
  pularSeSemNavegador(t);
  await resetar();
  const cfgPub = {
    ...config(true),
    summative: { 'Oral Test Final': 'manual', 'Written Test Final': 'manual' },
  };
  const { report } = await executar(true, cfgPub);
  const pend = report.pending.find(p => /Publicar simulado/.test(p.reason));
  assert.ok(pend, 'Publicar simulado deve registrar no relatório');
  assert.match(pend.reason, /4 marcado\(s\), 2 desmarcado\(s\) por nota 0,00/);
  const pub = (await (await fetch(mock.url + 'api/mock/publicar-consultar')).json()).publicado;
  assert.deepEqual(pub, {}, 'DRY_RUN=true não pode publicar nada');
});

test('2B-7: modo Apenas Publicar abre ZERO modal Editar e desmarca 0,00 (DRY_RUN=true)', async (t) => {
  pularSeSemNavegador(t);
  await resetar();
  process.env.DRY_RUN = 'true';
  const { createCnabox } = await import('../lib/cnabox.js');
  const { newClassReport } = await import('../lib/panel.js');
  const adapter = await createCnabox({ page, portalUrl: mock.url.replace(/\/$/, '') });
  await adapter.scan();
  const report = newClassReport('MAST1-0069', 'Houston');
  await adapter.execute('MAST1-0069',
    { mode: 'publicar', continuous: false, lessons: false, summative: {}, publish: true }, report);
  assert.equal(await page.evaluate(() => window._mockModalEditarAbertas || 0), 0,
    'nenhum modal Editar pode ser aberto no modo Apenas Publicar');
  const pend = report.pending.find(p => /Publicar simulado/.test(p.reason));
  assert.ok(pend, 'Publicar simulado deve registrar no relatório');
  assert.match(pend.reason, /desmarcado\(s\) por nota 0,00/);
  assert.equal(report.autoFilled, 0, 'nenhuma nota lançada');
  const pub = (await (await fetch(mock.url + 'api/mock/publicar-consultar')).json()).publicado;
  assert.deepEqual(pub, {}, 'DRY_RUN=true não pode publicar nada');
});

test('2B-6: nenhuma nota >0 => Cancelar, nunca Salvar (Pendente preservado)', async (t) => {
  pularSeSemNavegador(t);
  await resetar();
  process.env.DRY_RUN = 'false';
  const { createCnabox } = await import('../lib/cnabox.js');
  const { newClassReport } = await import('../lib/panel.js');
  const adapter = await createCnabox({ page, portalUrl: mock.url.replace(/\/$/, '') });
  await adapter.scan();
  const cfg = { continuous: false, lessons: true, lessonMin: 0, lessonMax: 0, summative: {}, publish: false };
  const report = newClassReport('MAST1-0069', 'Houston');
  await adapter.execute('MAST1-0069', cfg, report);
  assert.deepEqual((await consultar()).saved, {}, 'salvar com notas 0,00 é proibido');
  const bloqueio = report.pending.filter(p => /nenhuma nota > 0/.test(p.reason));
  assert.ok(bloqueio.length >= 1, 'deve registrar o bloqueio no relatório');
});

test('2B-5: avaliação com todas as notas já preenchidas é cancelada (nada salvo)', async (t) => {
  pularSeSemNavegador(t);
  await resetar();
  process.env.DRY_RUN = 'false';
  const notas = Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [`Aluno Teste ${i + 1}`, '8,50']));
  const { createCnabox } = await import('../lib/cnabox.js');
  const { newClassReport } = await import('../lib/panel.js');
  const adapter = await createCnabox({ page, portalUrl: mock.url.replace(/\/$/, '') });
  await adapter.scan();
  await page.evaluate((n) => { window._mockNotasExistentes = n; }, notas);
  const cfg = {
    continuous: false, lessons: true, summative: {}, publish: false,
  };
  const report = newClassReport('MAST1-0069', 'Houston');
  await adapter.execute('MAST1-0069', cfg, report);
  const saved = (await consultar()).saved;
  assert.ok(!saved['Consolidation Activities - U5'], 'modal com todas as notas existentes não pode salvar');
  const pend = report.pending.filter(p => /não foi alterado pois já tinha algo no lugar/.test(p.reason));
  // O mock aplica as notas existentes a todas as avaliações (5 x 6 alunos).
  assert.equal(pend.length, 30);
  assert.match(pend[0].student, /\.$/, 'nome abreviado no relatório');
  await page.evaluate(() => { window._mockNotasExistentes = null; });
});

test('2B-4: lista com nome fora da turma cancela a prova INTEIRA (sem parcial)', async (t) => {
  pularSeSemNavegador(t);
  await resetar();
  const listaErrada = [
    'Aluno Teste 1 9,00', 'Aluno Teste 2 8,00', 'Aluno Teste 3 7,50',
    'Aluno Teste 4 10,00', 'Aluno Teste 5 6,00', 'Aluno Teste 6 9,00',
    'Zeca De Outra Turma 8,00', // nome que não existe no modal
  ].join('\n');
  const cfgLista = {
    continuous: false,
    lessons: false,
    summative: {
      'Oral Test Final': { list: listaErrada },
      'Written Test Final': 'manual',
    },
    publish: false,
  };
  const { report } = await executar(false, cfgLista);
  const saved = (await consultar()).saved;
  assert.ok(!saved[ORAL], 'prova com lista de outra turma não pode ser salva');
  const pend = report.pending.find(p => p.evaluation === ORAL && /nome ausente no modal/.test(p.reason));
  assert.ok(pend, 'nome ausente no modal deve ir ao relatório');
  assert.equal(pend.student, 'Zeca De Outra Turma');
});

test('2B-5: fluxo guiado — grade oficial bloqueia execução até tudo verde', async (t) => {
  pularSeSemNavegador(t);
  const { createPanel } = await import('../lib/panel.js');
  const painel = await createPanel({
    adapter: {
      scan: async () => [{
        code: 'LAS-0001', name: 'Las Vegas', situacao: 'Em andamento',
        students: ['Felipe Augusto de Rezende Misseno', 'Luis Felipe Santos Massaro', 'Gabriel Henrique Machado'],
      }],
      execute: async () => { throw new Error('não deve executar neste teste'); },
      detalhes: async code => ({ code, avaliacoes: [
        { descricao: 'Oral Test - FINAL', situacao: 'Pendente', tipo: 'Teste Oral' },
      ] }),
    },
  });
  const pg = await browser.newPage();
  try {
    await pg.goto(painel.url, { waitUntil: 'domcontentloaded' });
    await pg.waitForSelector('#lista-turmas input[type=checkbox]', { timeout: 12000 });
    // Etapa 2 vem ANTES da 3: só depois de marcar a turma aparece a prova.
    assert.equal(await pg.locator('#guiado').isVisible(), false);
    await pg.click('#lista-turmas input[type="checkbox"]');
    await pg.waitForSelector('#guiado:not([hidden])', { timeout: 8000 });
    await pg.check('input[name="plano"][value="ambas"]');
    assert.equal(await pg.locator('#grade-oficial').isVisible(), true);
    assert.equal(await pg.locator('#btn-run').isDisabled(), true, 'sem notas, executar bloqueado');
    await pg.fill('#grade-colar', 'Misseno 8,5\nMassaro 9,0\nGabriel 7,5');
    await pg.waitForFunction(() => {
      const b = [...document.querySelectorAll('.grade-tabela .badge')];
      return b.length === 3 && b.every(x => x.textContent === 'OK');
    }, null, { timeout: 8000 });
    assert.equal(await pg.locator('#btn-run').isEnabled(), true, 'tudo verde libera execução');
    // Nota acima do teto volta a bloquear.
    await pg.locator('.grade-tabela tr[data-nome*="Misseno"] input.nota').fill('25,00');
    assert.equal(await pg.locator('#btn-run').isDisabled(), true);
    // AMBIGUOUS: "Felipe" casa com 2; vínculo resolve com 1 clique.
    await pg.fill('#grade-colar', 'Felipe 8,0');
    await pg.waitForFunction(() =>
      [...document.querySelectorAll('.grade-tabela .badge')].some(x => x.textContent === 'AMBIGUOUS'),
    null, { timeout: 8000 });
    assert.equal(await pg.locator('#btn-run').isDisabled(), true);
    const amb = pg.locator('.grade-tabela tr').last();
    await amb.locator('select.vincular').selectOption('Luis Felipe Santos Massaro');
    await pg.waitForFunction(() =>
      [...document.querySelectorAll('.grade-tabela .badge')].every(x => x.textContent === 'OK'),
    null, { timeout: 8000 });
    // A nota 25,00 anterior continua acima do teto: corrigir para liberar.
    await pg.locator('.grade-tabela tr[data-nome*="Misseno"] input.nota').fill('8,50');
    assert.equal(await pg.locator('#btn-run').isEnabled(), true);
  } finally {
    await pg.close();
    await painel.close();
  }
});

test('2B-4: painel UI — prévia por aluno na caixa de colagem (MATCH/ACIMA DO TETO/MISSING)', async (t) => {
  pularSeSemNavegador(t);
  const { createPanel } = await import('../lib/panel.js');
  const painel = await createPanel({
    adapter: {
      scan: async () => [{
        code: 'MAST1-0069', name: 'Houston', situacao: 'Em andamento',
        students: ['Ana Silva', 'Bruno Souza'],
      }],
      execute: async () => { throw new Error('não deve executar neste teste'); },
    },
  });
  const pg = await browser.newPage();
  try {
    await pg.goto(painel.url, { waitUntil: 'domcontentloaded' });
    await pg.waitForSelector('#lista-turmas input[type=checkbox]', { timeout: 12000 });
    await pg.click('#lista-turmas input[type="checkbox"]');
    const wrap = pg.locator('.somativa[data-eval="Teste Oral Final"]');
    await wrap.locator('select[name="modo"]').selectOption('list');
    await wrap.locator('textarea[name="lista"]')
      .fill('Ana Silva 18,5\nBruno\t25,00\nZeca 5,0');
    const linhas = wrap.locator('.preview-tabela tr');
    await linhas.first().waitFor({ state: 'visible', timeout: 8000 });
    assert.equal(await linhas.count(), 3);
    assert.match(await linhas.nth(0).innerText(), /Ana Silva[\s\S]*18,50[\s\S]*MATCH/);
    assert.match(await linhas.nth(1).innerText(), /Bruno[\s\S]*ACIMA DO TETO/);
    assert.match(await linhas.nth(2).innerText(), /Zeca[\s\S]*MISSING/);
    // Nota acima do teto impede o envio (data-valid false).
    assert.equal(
      await wrap.locator('textarea[name="lista"]').getAttribute('data-valid'), 'false');
  } finally {
    await pg.close();
    await painel.close();
  }
});
