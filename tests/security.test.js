// ============================================================
// box-corrector — testes do sanitizeLog (lib/security.js)
// Calibração com snapshots reais de 11/12 (diretriz da auditoria).
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeLog, abreviarNome } from '../lib/security.js';

test('rótulos estruturais de avaliações NUNCA são mascarados (bug dos snapshots)', () => {
  const html = '<td>Oral Test - MID</td><td>Written Test - FINAL</td>' +
    '<td>Continuous Performance - U1</td><td>Consolidation Activities - U5</td>' +
    '<td>Written Production - U1</td><td>Oral Production - U2</td>' +
    '<td>Digital Content - Unit 1</td><td>Portfolio - Unit 2</td><td>Project - U3</td>' +
    '<td>Lições de Consolidação</td><td>Avaliação Contínua</td><td>Web Lesson - U1</td>';
  const out = sanitizeLog(html);
  for (const rotulo of ['Oral Test - MID', 'Written Test - FINAL', 'Continuous Performance - U1',
    'Consolidation Activities - U5', 'Written Production - U1', 'Oral Production - U2',
    'Digital Content - Unit 1', 'Portfolio - Unit 2', 'Project - U3',
    'Lições de Consolidação', 'Avaliação Contínua', 'Web Lesson - U1']) {
    assert.ok(out.includes(rotulo), `perdeu o rótulo "${rotulo}"`);
  }
  assert.ok(!out.includes('[ALUNO ANONIMIZADO]'), 'rótulo virou "aluno": ' + out);
});

test('nome de pessoa real continua anonimizado perto dos rótulos', () => {
  const out = sanitizeLog('<td>Oral Test - MID</td><td>Lucas Prado Mendes</td>');
  assert.ok(out.includes('Oral Test - MID'));
  assert.match(out, /\[ALUNO ANONIMIZADO\]/);
  assert.ok(!out.includes('Lucas Prado'), 'nome passou pelo sanitizador');
});

test('e-mail e credenciais continuam redactados', () => {
  const out = sanitizeLog('contato professor@teste.local e CNABOX_PASS=segredo123');
  assert.ok(out.includes('[EMAIL]'));
  assert.match(out, /CNABOX_PASS=\[REDACTADO\]/);
});

test('abreviarNome: primeiro nome + iniciais dos sobrenomes', () => {
  assert.equal(abreviarNome('Gabriela de Oliveira Giglio'), 'Gabriela O. G.');
  assert.equal(abreviarNome(''), '[ALUNO]');
});
