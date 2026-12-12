// ============================================================
// box-corrector — NÚCLEO PURO: notas
// Parser de listas coladas, matcher seguro de alunos, extrator de
// teto dinâmico, formatador brasileiro e store isolado por turma.
// Nenhuma função aqui toca rede, DOM ou processo: 100% testável.
// ============================================================

// --- Normalização de nomes -----------------------------------------
// Remove acentos, pontuação (portal usa "SOBRENOME, Nome" em alguns
// modais) e espaços extras; caixa é irrelevante.
export function normalizeName(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,;:'"()&/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    // Equivalências fonéticas básicas do PT-BR (auditoria 11/12).
    .replace(/ph/g, 'f')
    .replace(/y/g, 'i')
    .replace(/ç/g, 's')
    .replace(/ss/g, 's')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/([lnt])\1/g, '$1')
    .replace(/z\b/g, 's');
}

// --- Parser de lista colada (Nome Nota) -----------------------------
// Aceita separadores espaço, tabulação (Excel), '-' ou ':' entre nome
// e nota. Sempre captura o ÚLTIMO bloco numérico válido no FIM da
// linha, aceitando vírgula ou ponto como decimal. Linha sem número
// válido é ERRO de parsing — nunca vira 0,00.
const LINE_RE = /^(.*?)[\s\-:]+(\d{1,3}(?:[.,]\d{1,2})?)\s*$/;

export function parseGradeList(text) {
  const entries = [];
  const errors = [];
  const lines = String(text || '').split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const m = LINE_RE.exec(line);
    if (!m || !m[1].trim()) {
      errors.push({ line: i + 1, text: line, reason: 'linha sem "Nome Nota" reconhecível (número válido ausente no fim)' });
      return;
    }
    const grade = Number(m[2].replace(',', '.'));
    if (!Number.isFinite(grade) || grade < 0) {
      errors.push({ line: i + 1, text: line, reason: 'nota inválida' });
      return;
    }
    entries.push({ name: m[1].trim().replace(/[\s\-:]+$/, ''), grade });
  });
  return { entries, errors };
}

// --- Matcher seguro --------------------------------------------------
// Busca por nome parcial: MATCH só com EXATAMENTE 1 aluno compatível
// (exato primeiro; senão, substring). >= 2 compatíveis => AMBIGUOUS;
// nenhum => MISSING. Campos AMBIGUOUS/MISSING ficam em branco e vão
// para o relatório de pendências.
export function findStudentGrade(name, students) {
  const target = normalizeName(name);
  if (!target) return { status: 'MISSING', matches: [] };
  const exact = students.filter(s => normalizeName(s.name) === target);
  if (exact.length === 1) return { status: 'MATCH', student: exact[0], matches: exact };
  if (exact.length > 1) return { status: 'AMBIGUOUS', matches: exact };
  // Busca parcial por TOKENS completos: "ana" não pode casar com "Mariana Silva".
  // Token de UMA letra (abreviação do meio, ex.: "Gabriela O. G.") casa pela inicial.
  const targetTokens = target.split(' ');
  const partial = students.filter(s => {
    const studentTokens = normalizeName(s.name).split(' ');
    return targetTokens.every(t => t.length === 1
      ? studentTokens.some(st => st[0] === t)
      : studentTokens.includes(t));
  });
  if (partial.length === 1) return { status: 'MATCH', student: partial[0], matches: partial };
  return { status: partial.length > 1 ? 'AMBIGUOUS' : 'MISSING', matches: partial };
}

// --- Teto dinâmico ("Inserir nota de 0 a X") ------------------------
export function extractMaxGrade(headerText) {
  const t = String(headerText || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // Piso pode ter decimal: "INSERIR NOTA DE 0,00 A 10,00" => 10.
  const m = /0(?:[.,]\d{1,2})?\s*a\s*(\d{1,3}(?:[.,]\d{1,2})?)/.exec(t);
  if (!m) return null;
  const v = Number(m[1].replace(',', '.'));
  return Number.isFinite(v) && v >= 0 ? v : null;
}

// --- Formatador brasileiro ------------------------------------------
// Retorna "X,XX" (vírgula, 2 casas) ou null quando o valor está fora
// de [0, maxAllowed] — o chamador BLOQUEIA o salvamento nesse caso.
export function formatGradeBR(value, maxAllowed) {
  const v = Number(String(value ?? '').replace(',', '.'));
  if (!Number.isFinite(v)) return null;
  // Teto ausente (null/'') NUNCA vira 0: bloqueia até o modal ser lido.
  if (maxAllowed == null || maxAllowed === '' || !Number.isFinite(Number(maxAllowed))) return null;
  if (v < 0 || v > Number(maxAllowed)) return null;
  return v.toFixed(2).replace('.', ',');
}

// --- Gerador aleatório para Lições de Consolidação ------------------
// Uso PROIBIDO em Teste Oral/Teste Escrito (ver lib/guard.js).
export function randomLessonGrade(min = 7, max = 10) {
  if (!(max >= min) || min < 0) throw new Error('faixa de notas inválida');
  const v = min + Math.random() * (max - min);
  // Humanizada: múltiplos exatos de 0,5 (7,0 / 7,5 / 8,0 ...), nunca 9,18.
  const passo = Math.round(v * 2) / 2;
  return formatGradeBR(passo, max);
}

// --- Store isolado por código de turma -------------------------------
// Todo estado da aplicação é indexado pelo código único da turma
// (ex: 'MAST1-0069'). Dados de uma turma nunca vazam para outra.
export function createClassStore() {
  const classes = new Map();
  const bucket = (code) => {
    // Isolamento estrito: código normalizado e nunca vazio.
    const key = String(code || '').trim().toUpperCase();
    if (!key) throw new Error('código de turma ausente: nenhuma operação sem turma válida');
    if (!classes.has(key)) classes.set(key, { lists: new Map(), grades: new Map() });
    return classes.get(key);
  };
  return {
    setList(code, evaluationKey, entries) { bucket(code).lists.set(evaluationKey, entries); },
    getList(code, evaluationKey) { return bucket(code).lists.get(evaluationKey) ?? null; },
    setGrade(code, studentId, evaluationKey, grade) {
      const b = bucket(code);
      if (!b.grades.has(studentId)) b.grades.set(studentId, new Map());
      b.grades.get(studentId).set(evaluationKey, grade);
    },
    getGrade(code, studentId, evaluationKey) {
      return bucket(code).grades.get(studentId)?.get(evaluationKey) ?? null;
    },
    classCodes() { return [...classes.keys()]; },
  };
}
