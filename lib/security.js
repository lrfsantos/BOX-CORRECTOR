// ============================================================
// box-corrector — sanitização de logs/dumps técnicos
// Nunca expõe e-mail, senha ou nome de aluno em texto enviado
// à auditoria. Uso: sanitizeLog(texto) antes de console.log.
// ============================================================

export function sanitizeLog(text) {
  let out = String(text ?? '');
  // Credenciais e variáveis de ambiente.
  out = out.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[EMAIL]');
  out = out.replace(/(CNABOX_USER|CNABOX_PASS|senha|password|pass)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTADO]');
  // Nomes próprios (2+ palavras capitalizadas) => aluno anonimizado.
  out = out.replace(
    /\b([A-ZÀ-Þ][a-zà-ÿ]+(?:\s+(?:de|da|do|dos|das|e)?\s*[A-ZÀ-Þ][a-zà-ÿ]+)+)\b/g,
    '[ALUNO ANONIMIZADO]',
  );
  return out;
}
