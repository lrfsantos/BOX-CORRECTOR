// ============================================================
// box-corrector — testes do relatório de auditoria (lib/panel.js)
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newClassReport, formatReport } from '../lib/panel.js';

test('relatório registra pendências no formato [Turma] -> [Avaliação] -> [Aluno] — [Motivo]', () => {
  const cls = newClassReport('MAST1-0069', 'São Paulo');
  cls.autoFilled = 10;
  cls.pending.push(
    { evaluation: 'Teste Escrito Mid', student: 'Ana Silva', reason: 'aluno ausente na lista colada (MISSING)' },
    { evaluation: 'Teste Escrito Mid', student: 'Lucas Prado', reason: 'homônimo ambíguo (AMBIGUOUS)' },
  );
  const text = formatReport({ classes: [cls] });
  assert.match(text, /Turma MAST1-0069 \(São Paulo\)/);
  assert.match(text, /Lançadas automaticamente: 10/);
  assert.match(text, /\[MAST1-0069\] -> \[Teste Escrito Mid\] -> \[Ana Silva\] — aluno ausente na lista colada \(MISSING\)/);
  assert.match(text, /\[MAST1-0069\] -> \[Teste Escrito Mid\] -> \[Lucas Prado\] — homônimo ambíguo \(AMBIGUOUS\)/);
});

test('relatório consolida múltiplas turmas sem misturar contadores', () => {
  const a = newClassReport('MAST1-0069');
  a.autoFilled = 5;
  a.skipped = 2;
  const b = newClassReport('MAST1-0070', 'Rio de Janeiro');
  b.manual = 4;
  b.fromList = 3;
  const text = formatReport({ classes: [a, b] });
  assert.match(text, /- Lançadas automaticamente: 5\n\s*- Já Realizado \(puladas\): 2/);
  assert.match(text, /- Preenchimento Manual \(puladas\): 4\n\s*- Preenchidas por lista colada: 3/);
  // MAST1-0070 não herda os contadores da 0069
  const idx70 = text.indexOf('MAST1-0070');
  assert.ok(!text.slice(idx70).includes('automaticamente: 5'));
});
