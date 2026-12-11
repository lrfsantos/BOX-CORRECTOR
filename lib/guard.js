// ============================================================
// box-corrector — NÚCLEO PURO: guardas (hard guards)
// Bloqueios explícitos exigidos pelo contrato (SPEC.md).
// ============================================================
import { normalizeName } from './notas.js';

// --- Bloqueio de "Lições Web" ---------------------------------------
// O accordion "Lições Web" é sincronizado externamente e NUNCA pode
// ser aberto, clicado ou alterado pelo robô.
export function isWebLessonsLabel(label) {
  return normalizeName(label).includes('licoes web');
}

export function assertNotWebLessons(label) {
  if (isWebLessonsLabel(label)) {
    throw new Error(`BLOQUEIO: accordion/avaliação "${label}" (Lições Web) é intocada por contrato.`);
  }
  return true;
}

// --- Turmas bloqueadas (contrato da Rodada 2B) -----------------------
// Nunca acessadas pelo robô, mesmo que apareçam na varredura.
export const BLOCKED_CLASSES = ['A1-2-0240', 'MAST1-0372', 'MAST2-0381'];

export function assertClassAllowed(code) {
  const key = String(code || '').trim().toUpperCase();
  if (BLOCKED_CLASSES.some(b => b.toUpperCase() === key)) {
    throw new Error(`BLOQUEIO: turma "${code}" está na BLOCKED_CLASSES e jamais é acessada.`);
  }
  return true;
}

// Versão silenciosa para filtros (a varredura nunca aborta por blacklist).
export function isBlockedClass(code) {
  const key = String(code || '').trim().toUpperCase();
  return BLOCKED_CLASSES.some(b => b.toUpperCase() === key);
}

// Turmas ONLINE (CONECTA) jamais são acessadas — casa-insensível, pela linha
// inteira da grade (código, nome ou sala). Salas virtuais presenciais (02V)
// e salas físicas (Sala 3, Sala 6) continuam permitidas.
export function isBlockedRowText(text) {
  return /conecta/i.test(String(text || ''));
}

// --- Trava dupla de Lições Web (DOM) ---------------------------------
// Linha do portal com <input type="checkbox" name="temWebLesson" checked>
// é Lições Web mesmo que o rótulo não contenha "Lições Web".
export function isWebLessonRow(hasTemWebLessonChecked) {
  return hasTemWebLessonChecked === true;
}

// --- Validação de nota contra o teto dinâmico -----------------------
// Retorna { ok, reason }. ok=false => BLOQUEAR o salvamento daquela
// avaliação e registrar erro.
export function validateGradeValue(value, maxAllowed) {
  const v = Number(String(value ?? '').replace(',', '.'));
  if (!Number.isFinite(v)) return { ok: false, reason: 'valor não numérico' };
  if (v < 0) return { ok: false, reason: `nota ${v} abaixo do mínimo 0` };
  // Teto ausente (null/'') NUNCA vira 0: bloqueia até o modal ser lido.
  if (maxAllowed == null || maxAllowed === '' || !Number.isFinite(Number(maxAllowed)))
    return { ok: false, reason: 'teto dinâmico não extraído do modal' };
  if (v > Number(maxAllowed)) return { ok: false, reason: `nota ${v} acima do teto ${maxAllowed}` };
  return { ok: true };
}

// --- Avaliações somativas: JAMAIS recebem nota aleatória ------------
const SUMMATIVE_PREFIXES = ['teste oral', 'teste escrito', 'prova'];

export function isSummativeEvaluation(label) {
  const n = normalizeName(label);
  return SUMMATIVE_PREFIXES.some(p => n.includes(p));
}

export function assertNotRandomFill(label) {
  if (isSummativeEvaluation(label)) {
    throw new Error(`BLOQUEIO: "${label}" é avaliação somativa; só Preenchimento Manual ou Colar Lista.`);
  }
  return true;
}
