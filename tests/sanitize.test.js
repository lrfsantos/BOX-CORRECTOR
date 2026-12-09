// ============================================================
// box-corrector — testes do sanitizador (sanitize.js)
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { _test } from '../sanitize.js';

test('nomes de alunos viram "Aluno Teste N" e são consistentes entre ocorrências', () => {
  const out = _test.anonimizarTexto('>Maria da Silva< e depois >Maria da Silva< de novo; >João Souza<');
  assert.match(out, /Aluno Teste 1/);
  assert.match(out, /Aluno Teste 2/);
  assert.equal((out.match(/Aluno Teste 1/g) || []).length, 2); // mesma pessoa, mesmo rótulo
});

test('rótulos de UI NUNCA são anonimizados (proteção case-insensitive)', () => {
  const html = '<span>Turmas</span> <button>Lançar</button> <span>Situação: Pendente</span> ' +
    '<span>Inserir nota de 0 a 10</span> <span>Teste Oral Midterm</span> <span>Avaliação Contínua</span>';
  const out = _test.anonimizarTexto(html);
  for (const rotulo of ['Turmas', 'Lançar', 'Situação: Pendente', 'Inserir nota de 0 a 10',
    'Teste Oral Midterm', 'Avaliação Contínua']) {
    assert.ok(out.includes(rotulo), `perdeu o rótulo "${rotulo}"`);
  }
  assert.ok(!out.includes('Aluno Teste'));
});

test('nome de aluno dentro de linha com rótulos ainda é anonimizado', () => {
  const out = _test.anonimizarTexto('<td>Teste Escrito</td><td>Lucas Prado Mendes</td><td>Pendente</td>');
  assert.match(out, /Aluno Teste 1/);
  assert.ok(out.includes('Teste Escrito') && out.includes('Pendente'));
});
