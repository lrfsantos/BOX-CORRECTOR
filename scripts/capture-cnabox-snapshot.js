// ============================================================
// Capturador ÚNICO de snapshot do CNA Box — PREPARADO, NÃO EXECUTAR.
// Só roda com SNAPSHOT_AUTHORIZADO=1 e autorização explícita do professor
// numa única sessão limpa, somente leitura (sem Salvar/Publicar).
// Salva HTML/DOM sanitizado em tmp/cnabox-snapshot/<timestamp>/.
// Nomes reais são anonimizados (ALUNO 01 ... ALUNO 15) e e-mails,
// CPFs, tokens e credenciais são removidos antes de gravar.
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import CFG from '../lib/config.js';
import { launch } from '../lib/browser.js';
import { sanitizeLog } from '../lib/security.js';

if (process.env.SNAPSHOT_AUTHORIZADO !== '1') {
  console.log('Captura DESATIVADA: defina SNAPSHOT_AUTHORIZADO=1 com autorização do professor.');
  process.exit(0);
}

const destino = path.join(CFG.ROOT, 'tmp', 'cnabox-snapshot',
  new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(destino, { recursive: true });

const anonimizar = (html) => {
  let out = sanitizeLog(html);
  let n = 0;
  // Rótulos de alunos no modal (div.row) viram ALUNO NN.
  out = out.replace(/(<div class="row">)[\s\S]*?(?=<\/div>)/g, () => {
    n += 1;
    return `${1}ALUNO ${String(n).padStart(2, '0')}`;
  });
  out = out.replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[CPF]');
  out = out.replace(/[A-Za-z0-9_-]{24,}/g, '[TOKEN]');
  return out;
};

const { browser, page } = await launch({ headless: false, fresh: true });
try {
  await page.goto('https://www.cnabox.com.br/', { waitUntil: 'domcontentloaded' });
  console.log('Faça login manual na janela aberta; a captura começa após a grade de turmas.');
  await page.waitForSelector('#GridIndexTurmas tbody tr', { timeout: 10 * 60 * 1000 });
  fs.writeFileSync(path.join(destino, 'turmas.html'),
    anonimizar(await page.content()));
  const links = await page.$$eval('#GridIndexTurmas tbody tr a[href*="Turma/Details"]',
    as => as.map(a => a.getAttribute('href')));
  for (let i = 0; i < links.length; i++) {
    await page.goto('https://www.cnabox.com.br/' + links[i].replace(/^\//, ''),
      { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    fs.writeFileSync(path.join(destino, `turma-${i + 1}.html`), anonimizar(await page.content()));
  }
  console.log(`Snapshots sanitizados em ${destino} (${links.length} turmas).`);
} finally {
  await browser.close();
}
