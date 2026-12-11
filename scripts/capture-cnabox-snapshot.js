// ============================================================
// Capturador ÚNICO de snapshot do CNA Box — MODO PASSIVO.
// Preparado, NÃO executar sem autorização do professor em horário comercial.
//
// Fluxo: o script abre a página de login e NÃO toca em nada. O professor
// faz login, escolhe a unidade, fecha o popup "DETALHES DA VERSÃO" e navega
// manualmente até a grade de turmas (#/Turma). Só então digita "capturar"
// no terminal (ou pressiona Enter). A leitura é rápida: grade + no máximo
// 1 modal por tipo de turma (Adulto/Teen), sempre Cancelar/Fechar.
// Nomes reais -> ALUNO 01..15; e-mails, CPFs, tokens e credenciais removidos.
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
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
  console.log('Janela aberta. Faça login, escolha a unidade, feche o popup de versão');
  console.log('e navegue manualmente até a grade de turmas. Depois digite "capturar".');
  const rl = readline.createInterface({ input, output });
  const resposta = (await rl.question('> ')).trim().toLowerCase();
  rl.close();
  if (resposta !== 'capturar') {
    console.log('Captura cancelada pelo operador.');
  } else {
    // 1) Modal já preparado pelo professor: ler ANTES de qualquer navegação.
    const modalAberto = page.locator('#modal-avaliacao:visible, #modal-publicar:visible, .modal.in:visible:has-text("NOTAS DAS AVALIAÇÕES")').first();
    if (await modalAberto.count()) {
      fs.writeFileSync(path.join(destino, 'modal-preparado.html'),
        anonimizar(await modalAberto.evaluate(el => el.outerHTML)));
      console.log('Modal já aberto capturado.');
    }
    fs.writeFileSync(path.join(destino, 'pagina-atual.html'), anonimizar(await page.content()));
    const temGrade = await page.locator('#GridIndexTurmas tbody tr').count();
    if (!temGrade) {
      console.log('Grade não encontrada: capturei a página atual; nada mais foi navegado.');
    } else {
      const links = await page.$$eval('#GridIndexTurmas tbody tr a[href*="Turma/Details"]',
        as => as.map(a => ({ href: a.getAttribute('href'), texto: (a.closest('tr')?.innerText || '') })));
      const desejados = String(process.env.CAPTURAR_CODES || '')
        .split(',').map(s => s.trim()).filter(Boolean);
      const alvos = (desejados.length
        ? links.filter(l => desejados.some(c => l.texto.toUpperCase().includes(c.toUpperCase())))
        : links.filter(l => !/conecta/i.test(l.texto)).slice(0, 2)).slice(0, 2);
      for (let i = 0; i < alvos.length; i++) {
        const alvo = alvos[i];
        if (/conecta/i.test(alvo.texto)) continue; // trava absoluta CONECTA
        if (await modalAberto.count()) {
          const fechar = modalAberto.locator('button:has-text("Cancelar"), button:has-text("Fechar")').first();
          if (await fechar.count()) await fechar.evaluate(el => el.click());
          await page.waitForTimeout(200);
        }
        await page.goto('https://www.cnabox.com.br/' + alvo.href.replace(/^\//, ''),
          { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(400);
        fs.writeFileSync(path.join(destino, `turma-${i + 1}.html`), anonimizar(await page.content()));
        const acao = page.locator('#accordion-avaliacao button.lancar-btn[data-eval], #accordion-avaliacao a[href="#modal-publicar"]').first();
        if (await acao.count()) {
          await acao.evaluate(el => el.click());
          await page.waitForTimeout(500);
          const modal = page.locator('#modal-avaliacao:visible, #modal-publicar:visible, .modal:visible').first();
          if (await modal.count()) {
            fs.writeFileSync(path.join(destino, `modal-${i + 1}.html`),
              anonimizar(await modal.evaluate(el => el.outerHTML)));
          }
          const fechar = page.locator('#modal-avaliacao button:has-text("Cancelar"), #modal-publicar button:has-text("Fechar"), .modal:visible button:has-text("Fechar")').first();
          if (await fechar.count()) await fechar.evaluate(el => el.click());
          await page.waitForTimeout(300);
        }
      }
      console.log(`Snapshots sanitizados em ${destino} (${alvos.length} turma(s)).`);
    }
  }
} finally {
  await browser.close();
}
