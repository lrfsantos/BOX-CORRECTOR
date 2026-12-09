// ============================================================
// box-corrector — COLETOR DE DOM REAL (Rodada 1, entrega 3)
//
//   node inspect.js
//
// Abre o cnabox.com.br em modo VISÍVEL (headless: false), aguarda o
// login manual do professor e pausa 2 vezes via ENTER no terminal:
//
//   Pausa 1: na lista de TURMAS -> captura o HTML limpo.
//   Pausa 2: dentro de uma turma, com pelo menos DOIS accordions
//            expandidos (ex.: "Lições de Consolidação" e "Teste
//            Escrito") e um modal verde de "Lançar" ABERTO ->
//            captura accordions, colunas Situação/Peso, botão
//            Lançar e o modal com o texto "Inserir nota de 0 a X".
//
// Salva tudo em tmp/cnabox-snapshot.json (HTML sem <script>/<svg>).
// NENHUM clique de salvamento é dado aqui; este script é somente
// leitura do DOM.
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import CFG from './lib/config.js';
import { launch } from './lib/browser.js';
import { newSessionFile, saveState, cleanup } from './lib/session.js';

const waitEnter = async (rl, message) => {
  console.log('\n>>> ' + message);
  await rl.question('Aperte ENTER para continuar...');
};

// HTML limpo: sem <script>, <svg>, <style>, <noscript>, <iframe>.
async function captureCleanHTML(page, selector = 'body') {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const clone = el.cloneNode(true);
    clone.querySelectorAll('script, svg, style, noscript, iframe, link').forEach(n => n.remove());
    return {
      url: location.href,
      title: document.title,
      html: clone.outerHTML,
    };
  }, selector);
}

async function main() {
  newSessionFile();
  const rl = readline.createInterface({ input, output });
  console.log('box-corrector — coletor de DOM real (cnabox.com.br)');
  console.log('Navegador em modo visível. Nada será salvo ou clicado por este script.');

  const { browser, context, page, kind } = await launch({ headless: false });
  console.log('Navegador: ' + kind);

  try {
    await page.goto(CFG.PORTAL_URL, { waitUntil: 'domcontentloaded' });
    await waitEnter(rl, 'FAÇA O LOGIN manualmente no portal e navegue até a LISTA DE TURMAS.');

    const classes = await captureCleanHTML(page);

    await waitEnter(
      rl,
      'ENTRE em uma turma, EXPANDA pelo menos DOIS accordions ' +
      '(ex.: "Lições de Consolidação" e "Teste Escrito") e ABRA um modal verde de "Lançar".'
    );

    const assessments = await captureCleanHTML(page);
    // Procura o modal aberto por elementos com papel de diálogo na página.
    const modal = await captureCleanHTML(page, '[role="dialog"], .modal, .modal-dialog, [class*="modal" i]');

    const snapshot = {
      capturedAt: new Date().toISOString(),
      portalUrl: CFG.PORTAL_URL,
      browser: kind,
      stages: { classes, assessments, modal },
    };

    fs.mkdirSync(path.dirname(CFG.SNAPSHOT_FILE), { recursive: true });
    fs.writeFileSync(CFG.SNAPSHOT_FILE, JSON.stringify(snapshot, null, 2), 'utf8');
    console.log('\nSnapshot salvo em: ' + CFG.SNAPSHOT_FILE);
    console.log('Tamanhos (HTML limpo): classes=' + (classes?.html?.length ?? 0) +
      ' avaliacoes=' + (assessments?.html?.length ?? 0) +
      ' modal=' + (modal?.html?.length ?? 0));

    await saveState(context);
  } finally {
    rl.close();
    cleanup();
    await browser.close().catch(() => {});
  }
}

main().catch(err => { console.error('ERRO:', err.message); process.exitCode = 1; });
