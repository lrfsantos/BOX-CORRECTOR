// ============================================================
// box-corrector — SESSÃO TEMPORÁRIA POR EXECUÇÃO
//
// O contexto do navegador é novo em cada execução. Login -> coleta
// -> aplicação usam o MESMO contexto via um arquivo ÚNICO em %TEMP%,
// criado no início da execução e REMOVIDO no encerramento.
// ============================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PREFIX = 'box-corrector-sessao-';

export { PREFIX };

const currentPath = () => process.env.BOX_SESSAO_TEMP || null;

export function newSessionFile() {
  const p = path.join(os.tmpdir(), `${PREFIX}${process.pid}.json`);
  try { fs.writeFileSync(p, '{}', 'utf8'); } catch { /* segue sem arquivo */ }
  process.env.BOX_SESSAO_TEMP = p;
  return p;
}

export function readState() {
  const p = currentPath();
  if (!p || !fs.existsSync(p)) return undefined;
  try {
    const s = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
    return s && Array.isArray(s.cookies) && s.cookies.length ? s : undefined;
  } catch { return undefined; }
}

export async function saveState(context) {
  const p = currentPath();
  if (!p) throw new Error('sessão temporária não inicializada');
  await context.storageState({ path: p });
  return p;
}

export function cleanup() {
  const p = currentPath();
  if (p) { try { fs.unlinkSync(p); } catch { /* já removido */ } }
}

function pidVivo(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

// Remove somente arquivos que o próprio programa criou e cuja execução
// já terminou. Nunca toca em perfis de Edge/Chrome ou pastas genéricas.
export function cleanupStale() {
  let dir = [];
  try { dir = fs.readdirSync(os.tmpdir()); } catch { return 0; }
  let n = 0;
  for (const f of dir) {
    if (!f.startsWith(PREFIX) || !f.endsWith('.json')) continue;
    const pid = Number(f.slice(PREFIX.length, -5));
    if (pid === process.pid) continue;
    if (!Number.isFinite(pid) || !pidVivo(pid)) {
      try { fs.unlinkSync(path.join(os.tmpdir(), f)); n++; } catch { /* em uso */ }
    }
  }
  return n;
}
