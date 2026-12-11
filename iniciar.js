// ============================================================
// box-corrector — ORQUESTRADOR PRINCIPAL
//
//   npm start   (== node iniciar.js)
//
// Sobe o Painel Local, abre o Edge maximizado com duas abas (portal
// para login manual + painel) e garante encerramento limpo.
// Adapter real do portal: lib/cnabox.js (Rodada 2B).
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import CFG from './lib/config.js';
import { createPanel } from './lib/panel.js';
import { createCnabox } from './lib/cnabox.js';
import { launch } from './lib/browser.js';
import { newSessionFile, saveState, cleanup } from './lib/session.js';

// Credenciais lidas em memória; NUNCA são exibidas nem gravadas em log.
function lerCredenciais() {
  const arquivo = path.join(CFG.ROOT, '.env');
  if (!fs.existsSync(arquivo)) return {};
  const env = {};
  for (const linha of fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(linha);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return { user: env.CNABOX_USER || '', pass: env.CNABOX_PASS || '' };
}

let encerrando = false;

async function shutdown({ panel, browser }) {
  if (encerrando) return;
  encerrando = true;
  console.log('\nEncerrando…');
  try { if (panel) await panel.close(); } catch { /* já fechado */ }
  try { if (browser) await browser.close(); } catch { /* já fechado */ }
  cleanup();
  process.exit(0);
}

async function main() {
  newSessionFile();
  const { browser, context, page, kind } = await launch({ headless: false, viewport: null });
  console.log('Navegador: ' + kind);
  await page.goto(CFG.PORTAL_URL, { waitUntil: 'domcontentloaded' });

  // Adapter real do portal (DRY_RUN=true: só varre e relata, nunca salva).
  const adapter = await createCnabox({ page, creds: lerCredenciais() });
  const panel = await createPanel({ adapter });
  console.log('Painel Local: ' + panel.url);
  console.log('(URL com token de execução — não compartilhe.)');
  if (process.env.DRY_RUN !== 'false') console.log('DRY_RUN=true: o robô preenche em simulação e NÃO salva nada.');

  // Segunda aba: o painel local junto do portal.
  const panelPage = await context.newPage();
  await panelPage.goto(panel.url, { waitUntil: 'domcontentloaded' });

  process.on('SIGINT', () => shutdown({ panel, browser }));
  process.on('SIGTERM', () => shutdown({ panel, browser }));
  console.log('\nFaça o login no portal e use o painel. Ctrl+C para encerrar.');

  await saveState(context);
}

main().catch(err => { console.error('ERRO:', err.message); process.exitCode = 1; });
