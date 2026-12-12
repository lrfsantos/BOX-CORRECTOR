// ============================================================
// box-corrector — testes do núcleo puro lib/notas.js
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseGradeList, findStudentGrade, extractMaxGrade, formatGradeBR,
  randomLessonGrade, normalizeName, createClassStore,
} from '../lib/notas.js';

// --- Parser ---------------------------------------------------------
test('parser aceita espaço, tabulação, dois-pontos e hífen como separadores', () => {
  const text = [
    'Ana Silva 8,5',
    'Bruno Souza\t9,00',
    'Carla Dias: 7',
    'Diego Lima - 10,00',
  ].join('\n');
  const { entries, errors } = parseGradeList(text);
  assert.equal(errors.length, 0);
  assert.deepEqual(entries, [
    { name: 'Ana Silva', grade: 8.5 },
    { name: 'Bruno Souza', grade: 9 },
    { name: 'Carla Dias', grade: 7 },
    { name: 'Diego Lima', grade: 10 },
  ]);
});

test('parser aceita vírgula e ponto como decimal e captura o ÚLTIMO número do fim da linha', () => {
  const { entries, errors } = parseGradeList('Eva 2 - Unidade 1 7,50\nFábio 3 10.00');
  assert.equal(errors.length, 0);
  assert.deepEqual(entries, [
    { name: 'Eva 2 - Unidade 1', grade: 7.5 },
    { name: 'Fábio 3', grade: 10 },
  ]);
});

test('parser NUNCA converte linha inválida em 0,00 — registra erro', () => {
  const { entries, errors } = parseGradeList('Gustavo\n8,5');
  assert.equal(entries.length, 0);
  assert.equal(errors.length, 2); // nome sem nota, nota sem nome
  assert.match(errors[0].reason, /número válido ausente/);
});

test('parser ignora linhas em branco', () => {
  const { entries, errors } = parseGradeList('\nHelena 9,5\n\n');
  assert.equal(errors.length, 0);
  assert.equal(entries.length, 1);
});

// --- Normalização e matcher ------------------------------------------
test('normalizeName remove acentos, espaços extras e caixa', () => {
  assert.equal(normalizeName('  João   DA SILVA  '), 'joao da silva');
});

test('matcher: equivalência fonética PT-BR (z/s, ss/c/ç, ph/f, y/i, duplicadas)', () => {
  const alunos = [
    { name: 'Luiz Carlos' }, { name: 'Misseno, Felipe' },
    { name: 'Phillipe Yasmin' }, { name: 'Ana Cristina' },
  ];
  assert.equal(findStudentGrade('Luís Carlos', alunos).status, 'MATCH');
  assert.equal(findStudentGrade('Felipe Miceno', alunos).status, 'MATCH');
  assert.equal(findStudentGrade('Filipe Iasmin', alunos).status, 'MATCH');
  assert.equal(findStudentGrade('Ana Cristina', alunos).status, 'MATCH');
});

test('matcher: sobrenome único resolve; "Felipe" com 2 alunos => AMBIGUOUS com candidatos', () => {
  const alunos = [
    { name: 'Felipe Augusto de Rezende Misseno' },
    { name: 'Luis Felipe Santos Massaro' },
  ];
  assert.equal(findStudentGrade('Misseno', alunos).status, 'MATCH');
  const amb = findStudentGrade('Felipe', alunos);
  assert.equal(amb.status, 'AMBIGUOUS');
  assert.equal(amb.matches.length, 2, 'nunca escolhe automaticamente entre 2 candidatos');
});

test('normalizeName remove pontuação (formato SOBRENOME, Nome do portal)', () => {
  assert.equal(normalizeName('GIGLIO, ALICE GUEDES'), 'giglio alise guedes');
  assert.equal(normalizeName('Maria Júlia de Castro Dias.'), 'maria julia de castro dias');
});

test('matcher: "Sobrenome, Nome" do portal casa com lista colada "Nome ... Sobrenome"', () => {
  const alunos = [
    { name: 'GIGLIO, ALICE GUEDES' },
    { name: 'COSTA, MARIANA SOUZA DA' },
  ];
  const r1 = findStudentGrade('Alice Guedes Giglio', alunos);
  assert.equal(r1.status, 'MATCH');
  const r2 = findStudentGrade('Mariana Souza da Costa', alunos);
  assert.equal(r2.status, 'MATCH');
});

test('matcher: MATCH exato mesmo com acentos/caixa diferentes', () => {
  const alunos = [{ name: 'João da Silva' }, { name: 'Maria Souza' }];
  const r = findStudentGrade('joao   DA  silva', alunos);
  assert.equal(r.status, 'MATCH');
  assert.equal(r.student.name, 'João da Silva');
});

test('matcher: nome parcial retorna MATCH só com EXATAMENTE 1 compatível', () => {
  const alunos = [{ name: 'Lucas Mendes' }, { name: 'Maria Souza' }];
  assert.equal(findStudentGrade('Lucas', alunos).status, 'MATCH');
});

test('matcher: nome parcial por TOKENS — "ana" NÃO casa com "Mariana Silva"', () => {
  const alunos = [{ name: 'Mariana Silva' }];
  assert.equal(findStudentGrade('Ana', alunos).status, 'MISSING');
  // mas token completo em qualquer posição casa: "silva mariana" => MATCH
  const r = findStudentGrade('Silva Mariana', [{ name: 'Mariana Silva' }]);
  assert.equal(r.status, 'MATCH');
});

test('matcher: dois homônimos => AMBIGUOUS (campo fica em branco)', () => {
  const alunos = [{ name: 'Lucas Mendes' }, { name: 'Lucas Prado' }];
  const r = findStudentGrade('lucas', alunos);
  assert.equal(r.status, 'AMBIGUOUS');
});

test('matcher: aluno ausente => MISSING', () => {
  assert.equal(findStudentGrade('Zeca', [{ name: 'Ana' }]).status, 'MISSING');
});

test('matcher: abreviação do meio na lista ("Gabriela O. G.") casa com nome completo', () => {
  const alunos = [{ name: 'Gabriela Oliveira Giglio' }, { name: 'Gabriela Souza Prado' }];
  assert.equal(findStudentGrade('Gabriela O. G.', alunos).status, 'MATCH');
  // "Maria G. Silva" não pode casar com "Maria Garcia Souza" (Silva falta)
  const alvo = [{ name: 'Maria Gonçalva Silva' }, { name: 'Maria Garcia Souza' }];
  assert.equal(findStudentGrade('Maria G. Silva', alvo).status, 'MATCH');
  assert.equal(findStudentGrade('Maria G. Souza', alvo).status, 'MATCH');
});

// --- Teto dinâmico ----------------------------------------------------
test('extractMaxGrade lê "Inserir nota de 0 a X" com acento e variações', () => {
  assert.equal(extractMaxGrade('Inserir nota de 0 a 5'), 5);
  assert.equal(extractMaxGrade('Inserir nota de 0 a 10'), 10);
  assert.equal(extractMaxGrade('Inserir nota de 0 a 20'), 20);
  assert.equal(extractMaxGrade('inserir nota de 0 a 15,5'), 15.5);
  assert.equal(extractMaxGrade('sem teto aqui'), null);
});

// --- Formatador brasileiro ---------------------------------------------
test('formatGradeBR usa vírgula com 2 casas dentro do teto', () => {
  assert.equal(formatGradeBR(5, 5), '5,00');
  assert.equal(formatGradeBR('7,5', 10), '7,50');
  assert.equal(formatGradeBR(15.5, 20), '15,50');
  assert.equal(formatGradeBR(0, 5), '0,00');
});

test('formatGradeBR bloqueia (null) fora de [0, teto]', () => {
  assert.equal(formatGradeBR(-1, 5), null);
  assert.equal(formatGradeBR(5.01, 5), null);
  assert.equal(formatGradeBR(11, 10), null);
  assert.equal(formatGradeBR('abc', 10), null);
});

test('formatGradeBR: teto ausente (null) NUNCA vira 0 — bloqueia mesmo com nota 0', () => {
  assert.equal(formatGradeBR(0, null), null);
  assert.equal(formatGradeBR(0, ''), null);
  assert.equal(formatGradeBR(0, 'xpto'), null);
});

// --- Gerador (somente Lições de Consolidação) ---------------------------
test('gerador devolve nota formatada dentro da faixa 7,00-10,00', () => {
  for (let i = 0; i < 50; i++) {
    const g = randomLessonGrade();
    assert.match(g, /^\d+,\d{2}$/);
    const v = Number(g.replace(',', '.'));
    assert.ok(v >= 7 && v <= 10, `${g} fora da faixa`);
  }
});

// --- Store isolado por turma ---------------------------------------------
test('gerador: notas humanizadas de 0,5 em 0,5 (nunca 9,18)', () => {
  for (let i = 0; i < 80; i++) {
    const nota = Number(randomLessonGrade().replace(',', '.'));
    assert.equal(nota * 2, Math.round(nota * 2), `nota ${nota} não é múltipla de 0,5`);
    assert.ok(nota >= 7 && nota <= 10);
  }
});

test('createClassStore: dados de uma turma nunca vazam para outra', () => {
  const store = createClassStore();
  store.setList('MAST1-0069', 'Teste Escrito Midterm', [{ name: 'Ana', grade: 8 }]);
  store.setList('MAST1-0070', 'Teste Escrito Midterm', [{ name: 'Bia', grade: 9 }]);
  assert.equal(store.getList('MAST1-0069', 'Teste Escrito Midterm')[0].name, 'Ana');
  assert.equal(store.getList('MAST1-0070', 'Teste Escrito Midterm')[0].name, 'Bia');
  // caixa/espaço diferentes apontam para a MESMA turma (chave normalizada)
  assert.equal(store.getList('mast1-0069 ', 'Teste Escrito Midterm')[0].name, 'Ana');
  store.setGrade('MAST1-0069', 'ana', 'Mid', '5,00');
  assert.equal(store.getGrade('MAST1-0069', 'ana', 'Mid'), '5,00');
  assert.equal(store.getGrade('MAST1-0070', 'ana', 'Mid'), null);
  assert.deepEqual(store.classCodes().sort(), ['MAST1-0069', 'MAST1-0070']);
});

test('createClassStore: rejeita código de turma vazio', () => {
  const store = createClassStore();
  assert.throws(() => store.setList('', 'Mid', []), /código de turma ausente/);
  assert.throws(() => store.setList('   ', 'Mid', []), /código de turma ausente/);
  assert.throws(() => store.getGrade(null, 'ana', 'Mid'), /código de turma ausente/);
});
