// ============================================================
// box-corrector — COLETOR DE DOM REAL (Rodada 1, entrega 3)
//
//   node inspect.js
//
// Abre o cnabox.com.br em modo VISÍVEL (headless: false, Edge
// maximizado), aguarda o login manual do professor e pausa via
// ENTER no terminal em TRÊS momentos. Cada ENTER grava
// tmp/cnabox-snapshot.json INCREMENTALMENTE (nada se perde se a
// janela fechar antes do fim):
//
//   Pausa 1: tela pós-login — "Selecione uma escola"/"Unidade de
//            negócio" e o botão "Escolher escola" (inclui o modal
//            "Detalhes da versão", se aparecer).
//   Pausa 2: tela de TURMAS (código à esquerda abaixo do header
//            "Turma" + nome opcional de estado/país).
//   Pausa 3: dentro de uma turma, com pelo menos DOIS accordions
//            expandidos (ex.: "Lições de Consolidação" e "Teste
//            Escrito") e o modal verde de "Lançar" ABERTO
//            ("Inserir nota de 0 a X").
//
// HTML limpo: zero screenshots; sem <script>, <style>, <svg>, <img>.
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

// HTML limpo: sem <script>, <svg>, <style>, <img>, <noscript>, <iframe>.
async function captureCleanHTML(page, selector = 'body') {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const clone = el.cloneNode(true);
    clone.querySelectorAll('script, svg, style, img, noscript, iframe, link').forEach(n => n.remove());
    return { url: location.href, title: document.title, html: clone.outerHTML };
  }, selector);
}

// Login automático OPCIONAL: só se BOX_USER/BOX_PASS estiverem no ambiente.
// Credenciais nunca ficam em arquivo; sem elas, o login é manual.
async function autoLogin(page) {
  const user = process.env.BOX_USER;
  const pass = process.env.BOX_PASS;
  if (!user || !pass) return false;
  try {
    const userInput = page.locator(
      'input[type="email"], input[name*="email" i], input[name*="user" i], input[name*="login" i], input[type="text"]:not([type="password"])',
    ).first();
    const passInput = page.locator('input[type="password"]').first();
    await userInput.fill(user, { timeout: 10000 });
    await passInput.fill(pass, { timeout: 10000 });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {}),
      page.locator(
        'button[type="submit"], input[type="submit"], button:has-text("Entrar"), button:has-text("Acessar"), button:has-text("Log in")',
      ).first().click().catch(async () => { await passInput.press('Enter'); }),
    ]);
    console.log('Login automático realizado (credenciais do ambiente).');
    return true;
  } catch {
    console.log('Login automático falhou — faça o login manualmente na janela.');
    return false;
  }
}

async function main() {
  newSessionFile();
  const rl = readline.createInterface({ input, output });
  console.log('box-corrector — coletor de DOM real (cnabox.com.br)');
  console.log('Navegador em modo visível. Nada será salvo ou clicado por este script.');

  const { browser, context, page, kind } = await launch({ headless: false });
  console.log('Navegador: ' + kind);

  // Diretório e arquivo prontos desde o início; cada ENTER grava o
  // estágio no JSON (salvamento incremental).
  fs.mkdirSync(path.dirname(CFG.SNAPSHOT_FILE), { recursive: true });
  const snapshot = {
    capturedAt: new Date().toISOString(),
    portalUrl: CFG.PORTAL_URL,
    browser: kind,
    stages: {},
  };
  const writeSnapshot = () =>
    fs.writeFileSync(CFG.SNAPSHOT_FILE, JSON.stringify(snapshot, null, 2), 'utf8');

  try {
    await page.goto(CFG.PORTAL_URL, { waitUntil: 'domcontentloaded' });
    await autoLogin(page);

    await waitEnter(rl,
      'CONFIRA: você deve estar na tela pós-login de seleção ' +
      '("Selecione uma escola" / "Unidade de negócio" / botão "Escolher escola"). ' +
      'Se o modal "Detalhes da versão" aparecer, deixe-o aberto. ' +
      '(Se o login automático não rodou, faça o login agora.)');
    snapshot.stages.school = await captureCleanHTML(page);
    writeSnapshot();
    console.log('Estágio "school" gravado em ' + CFG.SNAPSHOT_FILE);

    await waitEnter(rl,
      'Escolha a escola e vá até a LISTA DE TURMAS (código da turma à ' +
      'esquerda abaixo do header "Turma").');
    snapshot.stages.classes = await captureCleanHTML(page);
    writeSnapshot();
    console.log('Estágio "classes" gravado em ' + CFG.SNAPSHOT_FILE);

    await waitEnter(rl,
      'ENTRE em uma turma, EXPANDA pelo menos DOIS accordions ' +
      '(ex.: "Lições de Consolidação" e "Teste Escrito") e ABRA um modal ' +
      'verde de "Lançar" ("Inserir nota de 0 a X").');
    snapshot.stages.assessments = await captureCleanHTML(page);
    // Modal aberto: só contêineres VISÍVEIS (offsetParent !== null); null
    // se não houver, sem nunca quebrar o writeSnapshot() logo abaixo.
    snapshot.stages.modal = await page.evaluate(() => {
      const els = document.querySelectorAll('[role="dialog"], .modal, .modal-dialog, [class*="modal" i]');
      const el = [...els].find(e => e.offsetParent !== null && e.innerHTML.trim());
      if (!el) return null;
      const clone = el.cloneNode(true);
      clone.querySelectorAll('script, svg, style, img, noscript, iframe, link').forEach(n => n.remove());
      return { url: location.href, title: document.title, html: clone.outerHTML };
    });
    writeSnapshot();
    console.log('Estágios "assessments" e "modal" gravados em ' + CFG.SNAPSHOT_FILE);

    console.log('\nSnapshot completo. Tamanhos (HTML limpo): ' +
      Object.entries(snapshot.stages)
        .map(([k, v]) => k + '=' + (v?.html?.length ?? 0)).join(' '));
    await saveState(context);
  } finally {
    rl.close();
    cleanup();
    await browser.close().catch(() => {});
  }
}

main().catch(err => { console.error('ERRO:', err.message); process.exitCode = 1; });
