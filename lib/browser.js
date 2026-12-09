// ============================================================
// box-corrector — inicialização do navegador
//
// Contrato da Rodada 1 (IA Auditora): suporte nativo ao Microsoft
// Edge instalado na máquina (channel: 'msedge'), sem depender de
// download separado de Chromium. Ordem de tentativa: Edge, Chrome,
// Chromium gerenciado pelo Playwright.
// ============================================================
import { chromium } from 'playwright-core';
import CFG from './config.js';
import * as session from './session.js';

// Tenta lançar; devolve null se o canal não existir no sistema.
async function tryLaunch(kind, headless) {
  const opts = {
    headless,
    // Edge maximizado: painel do portal sem corte de tela/rolagem travada.
    args: ['--start-maximized'],
  };
  if (kind === 'msedge' || kind === 'chrome') opts.channel = kind;
  try {
    return await chromium.launch(opts);
  } catch {
    return null; // executável ausente -> tenta o próximo
  }
}

// Lança o navegador com um contexto NOVO. Nenhuma sessão persistente é
// reaproveitada: o único estado possível vem do arquivo temporário criado
// nesta execução (login -> coleta no mesmo contexto lógico).
// Retorna { browser, context, page, usedSavedSession, kind }.
export async function launch(options = {}) {
  let { headless = false, fresh = false } = options;
  const viewport = Object.prototype.hasOwnProperty.call(options, 'viewport')
    ? options.viewport
    : null; // null => usa o tamanho real da janela maximizada
  if (!Object.prototype.hasOwnProperty.call(options, 'headless')) headless = CFG.HEADLESS === true;
  session.cleanupStale();
  const state = fresh ? undefined : session.readState();
  const hasState = Boolean(state);

  const forced = String(process.env.BROWSER || '').trim().toLowerCase();
  const order = forced ? [forced] : [CFG.CHANNEL, 'chrome', 'chromium'];

  let browser = null;
  let kind = null;
  for (const k of order) {
    if (!['msedge', 'chrome', 'chromium'].includes(k)) continue;
    browser = await tryLaunch(k, headless);
    if (browser) { kind = k; break; }
  }
  if (!browser) {
    throw new Error('Nenhum navegador compatível encontrado (tente instalar o Microsoft Edge).');
  }

  const context = await browser.newContext({
    storageState: state, // undefined => contexto totalmente novo (sem cookies)
    viewport,            // null => usa o tamanho real da janela
  });
  const page = await context.newPage();
  page.setDefaultTimeout(CFG.NAV_TIMEOUT);

  return { browser, context, page, usedSavedSession: hasState, kind };
}
