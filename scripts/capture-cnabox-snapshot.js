// ============================================================
// Capturador ÚNICO de snapshot do CNA Box — MODO PASSIVO (auditado).
// Abre a página de login e NÃO toca em nada até o sinal tmp/capturar.sinal.
// Com SNAPSHOT_AUTHORIZADO=1 e CAPTURAR_IDS=id1,id2,id3, captura:
//   - a página atual (#/Turma) integral;
//   - #/Turma/Details/<id> para cada ID informado;
// ZERO cliques em modais/botões. page.content() integral, anonimizado.
// Grava em tmp/cnabox-snapshot/<timestamp>/. Edge fecha ao concluir.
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

const ids = String(process.env.CAPTURAR_IDS || '')
  .split(',').map(s => s.trim()).filter(s => /^\d+$/.test(s));

const anonimizar = (html) => {
  let out = sanitizeLog(html); // e-mails, credenciais e nomes próprios
  let n = 0;
  out = out.replace(/(<div class="row">)[\s\S]*?(?=<\/div>)/g, () => {
    n += 1;
    return `${1}ALUNO ${String(n).padStart(2, '0')}`;
  });
  out = out.replace(/\[ALUNO ANONIMIZADO\]/g, 'PROFESSOR_TESTE');
  out = out.replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[CPF]');
  out = out.replace(/\b\(?\d{2}\)?[\s.-]?\d{4,5}[\s.-]?\d{4}\b/g, '[TELEFONE]');
  out = out.replace(/\b(?:RA|Matr[ií]cula)\s*:?\s*\d{4,}/gi, '[MATRICULA]');
  out = out.replace(/(?:token|signature|AWSAccessKeyId|X-Amz-Signature|sid)=[A-Za-z0-9%/+=_-]+/gi,
    '$1=[TOKEN]');
  return out;
};

const esperarSpa = async () => {
  await page.waitForFunction(() => {
    const h = document.querySelector('#content h1.ajax-loading-animation, h1.ajax-loading-animation');
    return !h || h.offsetParent === null;
  }, null, { timeout: 20000 }).catch(() => {});
};

const { browser, page } = await launch({ headless: false, fresh: true });
try {
  await page.goto('https://www.cnabox.com.br/', { waitUntil: 'domcontentloaded' });
  console.log('Janela aberta. Faça login, escolha a unidade, feche o popup e vá até #/Turma.');
  console.log('Quando estiver pronto, digite "capturar" no chat com o agente.');
  const sinal = path.join(CFG.ROOT, 'tmp', 'capturar.sinal');
  for (let i = 0; i < 1800 && !fs.existsSync(sinal); i++) {
    await new Promise(r => setTimeout(r, 1000));
  }
  if (!fs.existsSync(sinal)) {
    console.log('Sem sinal de captura; nada foi gravado.');
  } else {
    fs.unlinkSync(sinal);
    await esperarSpa();
    fs.writeFileSync(path.join(destino, 'pagina-atual.html'), anonimizar(await page.content()));
    console.log('Página atual capturada.');
    for (const id of ids) {
      await page.goto(`https://www.cnabox.com.br/#/Turma/Details/${id}`,
        { waitUntil: 'domcontentloaded' });
      await esperarSpa();
      await page.waitForTimeout(500);
      fs.writeFileSync(path.join(destino, `turma-${id}.html`), anonimizar(await page.content()));
      console.log(`Turma ${id} capturada.`);
    }
    console.log(`Snapshots sanitizados em ${destino} (1 página + ${ids.length} turmas).`);
  }
} finally {
  await browser.close();
}
