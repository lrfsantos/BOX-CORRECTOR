// ============================================================
// box-corrector — testes das guardas lib/guard.js
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isWebLessonsLabel, assertNotWebLessons,
  validateGradeValue, isSummativeEvaluation, assertNotRandomFill,
} from '../lib/guard.js';

// --- Bloqueio de Lições Web -------------------------------------------
test('accordion "Lições Web" é detectado em qualquer variação de caixa/acento', () => {
  assert.equal(isWebLessonsLabel('Lições Web'), true);
  assert.equal(isWebLessonsLabel('LICOES WEB'), true);
  assert.equal(isWebLessonsLabel('lições web — unidade 3'), true);
});

test('assertNotWebLessons lança erro ao tentar tocar Lições Web', () => {
  assert.throws(() => assertNotWebLessons('Lições Web'), /BLOQUEIO/);
  assert.throws(() => assertNotWebLessons('lições web'), /BLOQUEIO/);
});

test('assertNotWebLessons permite os accordions legítimos', () => {
  assert.doesNotThrow(() => assertNotWebLessons('Lições de Consolidação'));
  assert.doesNotThrow(() => assertNotWebLessons('Teste Escrito'));
  assert.doesNotThrow(() => assertNotWebLessons('Avaliação Contínua'));
});

// --- Validação contra o teto dinâmico -----------------------------------
test('validateGradeValue aceita notas dentro de [0, teto]', () => {
  assert.equal(validateGradeValue('5,00', 5).ok, true);
  assert.equal(validateGradeValue('0,00', 10).ok, true);
  assert.equal(validateGradeValue(15.5, 20).ok, true);
});

test('validateGradeValue BLOQUEIA fora do teto, negativas e teto ausente', () => {
  assert.equal(validateGradeValue(6, 5).ok, false);
  assert.equal(validateGradeValue(-0.5, 10).ok, false);
  assert.equal(validateGradeValue('7,00', null).ok, false);
  assert.equal(validateGradeValue('xpto', 10).ok, false);
});

test('validateGradeValue: teto null NUNCA vira 0 — bloqueia mesmo com nota 0', () => {
  assert.equal(validateGradeValue(0, null).ok, false);
  assert.equal(validateGradeValue(0, '').ok, false);
});

// --- Provas nunca recebem nota aleatória ---------------------------------
test('Teste Oral e Teste Escrito são somativos', () => {
  assert.equal(isSummativeEvaluation('Teste Oral (Midterm)'), true);
  assert.equal(isSummativeEvaluation('teste escrito — final'), true);
});

test('assertNotRandomFill lança erro em prova', () => {
  assert.throws(() => assertNotRandomFill('Teste Oral'), /somativa/);
});

test('assertNotRandomFill permite atividades formativas', () => {
  assert.doesNotThrow(() => assertNotRandomFill('Lições de Consolidação Unidade 1'));
  assert.doesNotThrow(() => assertNotRandomFill('Avaliação Contínua Mid'));
});
