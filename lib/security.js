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
  // Rótulos estruturais de avaliações/provas (snapshot real 11/12) NUNCA são
  // nomes de pessoas: protegidos antes da máscara e restaurados depois.
  const FRASES = 'Oral Test|Written Test|Oral Production|Written Production|' +
    'Digital Content|Web Lessons?|Continuous Performance|Consolidation Activities|' +
    'Teste Oral|Teste Escrito|Avaliação Contínua|Lições de Consolidação';
  const guardas = [];
  const protetor = new RegExp(`(?:${FRASES})`, 'g');
  out = out.replace(protetor, m => {
    guardas.push(m);
    return `\u0000${guardas.length - 1}\u0000`;
  });
  out = out.replace(
    /\b([A-ZÀ-Þ][a-zà-ÿ]+(?:\s+(?:de|da|do|dos|das|e)?\s*[A-ZÀ-Þ][a-zà-ÿ]+)+)\b/g,
    '[ALUNO ANONIMIZADO]',
  );
  out = out.replace(/\u0000(\d+)\u0000/g, (_, k) => guardas[Number(k)]);
  return out;
}

// Nome abreviado para relatórios (privacidade): primeiro nome + iniciais.
// Ex.: "Gabriela de Oliveira Giglio" => "Gabriela O. G.".
export function abreviarNome(name) {
  const partes = String(name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '[ALUNO]';
  const preps = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);
  const sobres = partes.slice(1).filter(p => !preps.has(p.toLowerCase()));
  if (!sobres.length) return partes[0];
  const ini = p => p[0].toUpperCase() + '.';
  if (sobres.length === 2 && !preps.has((partes[1] || '').toLowerCase())) {
    return `${partes[0]} ${partes[1]} ${ini(sobres[sobres.length - 1])}`;
  }
  return `${partes[0]} ${sobres.slice(0, 3).map(ini).join(' ')}`;
}
