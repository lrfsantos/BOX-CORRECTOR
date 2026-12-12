// ============================================================
// box-corrector — testes do adapter real (lib/cnabox.js)
// Foco nos helpers puros e nas travas de contrato.
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRY_RUN, PANEIS, classifyEvalRow, valorParaAluno } from '../lib/cnabox.js';
import { assertClassAllowed } from '../lib/guard.js';
import { extractMaxGrade } from '../lib/notas.js';

test('DRY_RUN é true por padrão (padrão inegociável da 2B)', () => {
  assert.equal(DRY_RUN, true);
});

test('PANEIS cobre os 5 painéis e Lições Web está marcada para nunca abrir', () => {
  assert.deepEqual(PANEIS.map(p => p.id),
    ['avaliacao5', 'avaliacao4', 'avaliacao3', 'avaliacao21', 'avaliacao2', 'avaliacao1']);
  assert.equal(PANEIS.find(p => p.id === 'avaliacao3').label, 'Lições Web');
});

test('assertClassAllowed BLOQUEIA as turmas da BLOCKED_CLASSES (caixa irrelevante)', () => {
  for (const code of ['A1-2-0240', 'MAST1-0372', 'MAST2-0381', 'mast2-0381']) {
    assert.throws(() => assertClassAllowed(code), /BLOQUEIO/);
  }
  assert.doesNotThrow(() => assertClassAllowed('MAST1-0069'));
});

test('classifyEvalRow: linha Lições Web (temWebLesson:checked) nunca é processada', () => {
  assert.deepEqual(classifyEvalRow({ descricao: 'Web Lesson U1', situacao: 'Pendente', temWebLesson: true, hasLancar: true }), { kind: 'weblesson' });
});

test('classifyEvalRow: Realizado => skip; Pendente com/sem Lançar; situação estranha => manual', () => {
  assert.deepEqual(classifyEvalRow({ descricao: 'CP MID', situacao: 'Realizado', temWebLesson: false, hasLancar: false }), { kind: 'realizado' });
  assert.deepEqual(classifyEvalRow({ descricao: 'U5', situacao: 'Pendente', temWebLesson: false, hasLancar: true }), { kind: 'lancar' });
  assert.deepEqual(classifyEvalRow({ descricao: 'Oral Final', situacao: 'Pendente', temWebLesson: false, hasLancar: false }), { kind: 'sem-acao' });
  assert.deepEqual(classifyEvalRow({ descricao: 'X', situacao: 'Sincronizado', temWebLesson: false, hasLancar: false }), { kind: 'outro' });
});

test('extractMaxGrade aceita piso decimal: "Inserir nota de 0,00 a 10,00" => 10', () => {
  assert.equal(extractMaxGrade('Inserir nota de 0,00 a 10,00'), 10);
  assert.equal(extractMaxGrade('Inserir nota de 0 a 10'), 10);
  assert.equal(extractMaxGrade('Inserir nota de 0,00 a 20,00'), 20);
  assert.equal(extractMaxGrade('Inserir nota de 0,50 a 8,50'), 8.5);
  assert.equal(extractMaxGrade('sem teto aqui'), null);
});

test('PANEIS inclui Portfólio 21 (Fly/CJ1) e valorParaAluno respeita teto 5,0 com passos de 0,5', () => {
  assert.ok(PANEIS.some(p => p.id === 'avaliacao21' && /Portfólio/i.test(p.label)));
  const cfg = { continuous: false, lessons: true, summative: {} };
  for (let i = 0; i < 60; i++) {
    const r = valorParaAluno({ painel: 'avaliacao21', descricao: 'Portfolio - Unit 1 - U1', nome: 'Ana', cfg, maxAllowed: 5, entries: [] });
    assert.equal(r.ok, true);
    const v = Number(r.value.replace(',', '.'));
    assert.ok(v > 0 && v <= 5, `nota ${v} fora de (0,5]`);
    assert.equal(v * 2, Math.round(v * 2), `nota ${v} não é múltipla de 0,5`);
  }
  const r = valorParaAluno({ painel: 'avaliacao21', descricao: 'Portfolio - Unit 2 - U2', nome: 'Ana', cfg, maxAllowed: 3, entries: [] });
  assert.ok(Number(r.value.replace(',', '.')) <= 3);
});
