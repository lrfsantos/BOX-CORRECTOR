// ============================================================
// box-corrector — AUTOMAÇÃO REAL DO PORTAL (Rodada 2B-1)
//
// Adapter do Painel Local: varre turmas (#/Turma) e lê a grade de
// avaliações (#/Turma/Details/<id>, painéis #avaliacao5..#avaliacao1).
//
// DRY_RUN = true (padrão inegociável): NENHUM clique em Salvar/
// Gravar/Confirmar/Publicar. O lançamento de notas (modal "NOTAS
// DAS AVALIAÇÕES") só é implementado na Sub-etapa 2B-2.
//
// Travas (contrato):
//  - Lições Web: painel nunca aberto (assertNotWebLessons) E linha
//    com input[name="temWebLesson"]:checked pulada (isWebLessonRow).
//  - BLOCKED_CLASSES: turmas jamais acessadas (assertClassAllowed).
//  - Prova somativa Pendente: procura botão Lançar; sem ele, vai
//    para o relatório de pendências sem quebrar.
// ============================================================
import CFG from './config.js';
import { normalizeName } from './notas.js';
import {
  assertNotWebLessons, assertClassAllowed, isWebLessonRow,
} from './guard.js';

// Inegociável: só um DRY_RUN=false EXPLícito no ambiente desliga —
// e mesmo assim a escrita continua bloqueada até a 2B-2.
export const DRY_RUN = String(process.env.DRY_RUN ?? 'true') === 'true';

// Painéis do accordion-avaliacao na ordem real do portal.
export const PANEIS = [
  { id: 'avaliacao5', label: 'Avaliação Contínua' },
  { id: 'avaliacao4', label: 'Lições de Consolidação' },
  { id: 'avaliacao3', label: 'Lições Web' }, // BLOQUEADO — nunca aberto
  { id: 'avaliacao2', label: 'Teste Oral' },
  { id: 'avaliacao1', label: 'Teste Escrito' },
];

// --- Helpers puros (100% testados sem DOM) ---------------------------
// Classificação de UMA linha da grade de avaliações.
export function classifyEvalRow(row) {
  if (isWebLessonRow(row.temWebLesson)) return { kind: 'weblesson' };
  const sit = normalizeName(row.situacao);
  if (sit.includes('realizado')) return { kind: 'realizado' };
  if (sit.includes('pendente')) {
    return { kind: row.hasLancar ? 'lancar' : 'sem-acao' };
  }
  return { kind: 'outro' };
}

// --- Adapter Playwright ----------------------------------------------
export async function createCnabox({ page }) {
  const cache = new Map(); // code -> detailsHref (da última varredura)

  // Escolha de escola (Account/TrocaEscola) + fechar "Detalhes da Versão".
  async function garantirPortal() {
    if (page.url().includes('#/Turma')) return;
    await page.goto(CFG.PORTAL_URL + '/#/Turma', { waitUntil: 'domcontentloaded' });
  }

  async function escolherEscola() {
    if (!page.locator('#formEscola').count()) return;
    const escola = page.locator('#EscolaId option:not([value=""])').first();
    const nomeEscola = (await escola.textContent() || '').trim();
    await page.locator('#EscolaId').selectOption({ index: 0 });
    if (nomeEscola) {
      await page.locator('#UnidadeNegocioId')
        .selectOption({ label: nomeEscola })
        .catch(() => {}); // sem correspondência => deixa "Consultar Todas"
    }
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: CFG.NAV_TIMEOUT }).catch(() => {}),
      page.locator('#btnTrocaEscola').click(),
    ]);
    // Modal "Detalhes da Versão": fecha se aparecer.
    await page.locator('#modalDetalhesVersao button, .modal:visible button:has-text("Fechar")')
      .first().click({ timeout: 3000 }).catch(() => {});
  }

  const adapter = {
    async scan() {
      await garantirPortal();
      await escolherEscola();
      await page.waitForSelector('#GridIndexTurmas tbody tr', { timeout: CFG.NAV_TIMEOUT });
      const rows = await page.$$eval('#GridIndexTurmas tbody tr', trs => trs.map(tr => ({
        code: (tr.querySelector('td')?.innerText || '').trim(),
        // Nome/observação da turma vive na célula oculta td.hide.
        name: ([...tr.querySelectorAll('td.hide')].map(td => td.innerText.trim()).find(Boolean)) || '',
        detailsHref: tr.querySelector('a[href*="#/Turma/Details/"]')?.getAttribute('href') || null,
      })));
      const classes = [];
      for (const t of rows) {
        if (!t.code || !t.detailsHref) continue;
        assertClassAllowed(t.code); // BLOQUEIO imediato em turma proibida
        cache.set(t.code, t.detailsHref);
        classes.push({ code: t.code, name: t.name });
      }
      return classes;
    },

    async execute(code, cfg, report) {
      assertClassAllowed(code);
      const detailsHref = cache.get(code);
      if (!detailsHref) throw new Error(`[${code}] turma fora da última varredura; escaneie antes de executar.`);
      await page.goto(CFG.PORTAL_URL + '/' + detailsHref.replace(/^\//, ''), { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#accordion-avaliacao', { timeout: CFG.NAV_TIMEOUT });

      for (const painel of PANEIS) {
        // Trava 1: painel "Lições Web" jamais é aberto.
        assertNotWebLessons(painel.label);
        if (painel.id === 'avaliacao3') continue;

        // Abre o painel (accordion exclusivo: um por vez).
        const aberto = await page.$eval(`#${painel.id}`, el => el.classList.contains('in'));
        if (!aberto) {
          await page.locator(`a[href="#${painel.id}"]`).click();
          await page.waitForTimeout(1500);
        }

        const rows = await page.$$eval(`#${painel.id} tbody tr`, trs => trs.map(tr => ({
          descricao: (tr.querySelector('td')?.innerText || '').trim(),
          situacao: (tr.querySelector('.label')?.innerText || '').trim(),
          temWebLesson: !!tr.querySelector('input[name="temWebLesson"]:checked'),
          hasLancar: !!([...tr.querySelectorAll('a, button')]
            .find(b => /^\s*lan[çc]ar\s*$/i.test(b.innerText) && b.offsetParent !== null)
            || [...tr.querySelectorAll('.modal-avaliacao')][0]),
        })));

        for (const row of rows) {
          if (!row.descricao || row.descricao === 'Descrição') continue; // thead
          // Trava 2: linha Lições Web (temWebLesson:checked) — intocada.
          if (classifyEvalRow(row).kind === 'weblesson') continue;
          const { kind } = classifyEvalRow(row);
          if (kind === 'realizado') { report.skipped++; continue; }
          if (kind === 'lancar') {
            // DRY_RUN: identificado mas NÃO aberto/salvo (2B-2).
            report.pending.push({
              evaluation: row.descricao, student: '—',
              reason: DRY_RUN
                ? 'DRY_RUN=true: Lançar identificado; gravação fica para a Sub-etapa 2B-2'
                : 'escrita não implementada (Sub-etapa 2B-2)',
            });
            continue;
          }
          if (kind === 'sem-acao') {
            report.pending.push({
              evaluation: row.descricao, student: '—',
              reason: 'Botão Lançar indisponível para este perfil ou avaliação ainda não liberada',
            });
            continue;
          }
          report.manual++; // situação desconhecida => nunca automático
        }
      }
      return report;
    },
  };

  return adapter;
}
