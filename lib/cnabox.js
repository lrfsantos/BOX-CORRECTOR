// ============================================================
// box-corrector — AUTOMAÇÃO REAL DO PORTAL (Rodadas 2B)
//
// Adapter do Painel Local: varre turmas (#/Turma) e lê a grade de
// avaliações (#/Turma/Details/<id>, painéis #avaliacao5..#avaliacao1).
// Na Sub-etapa 2B-2, abre o modal "NOTAS DAS AVALIAÇÕES" (botão verde
// Lançar) e preenche os inputs de nota conforme a configuração.
//
// DRY_RUN = true (padrão inegociável): preenche os campos, mas NUNCA
// clica Salvar/Gravar/Confirmar/Publicar — clica Cancelar e registra
// simulação. Só DRY_RUN=false (habilitado apenas nos testes contra o
// mock-cnabox.js) clica Salvar; Publicar exige cfg.publish === true.
//
// Travas (contrato):
//  - Lições Web: painel nunca aberto (assertNotWebLessons) E linha
//    com input[name="temWebLesson"]:checked pulada (isWebLessonRow).
//  - BLOCKED_CLASSES: turmas jamais acessadas (assertClassAllowed).
//  - Prova somativa só com modo 'manual' ou { list }; 'manual' nunca
//    abre modal (fica para o professor).
//  - Sem teto extraído do modal => Cancelar sem preencher nada.
// ============================================================
import CFG from './config.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeName, extractMaxGrade, formatGradeBR,
  randomLessonGrade, findStudentGrade, parseGradeList,
} from './notas.js';
import {
  assertNotWebLessons, assertClassAllowed, isBlockedClass, isBlockedRowText,
  isWebLessonRow, isWebLessonsLabel, validateGradeValue,
} from './guard.js';
import { sanitizeLog, abreviarNome } from './security.js';

export const DRY_RUN = String(process.env.DRY_RUN ?? 'true') === 'true';

// Painéis do accordion-avaliacao na ordem real do portal.
export const PANEIS = [
  { id: 'avaliacao5', label: 'Avaliação Contínua' },
  { id: 'avaliacao4', label: 'Lições de Consolidação' },
  { id: 'avaliacao3', label: 'Lições Web' }, // BLOQUEADO — nunca aberto
  { id: 'avaliacao21', label: 'Portfólio (Fly/CJ1)' }, // U1-U6, teto 5,0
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

// Canoniza "Oral Test - FINAL" => "oral final" e "Teste Escrito Mid" => "escrito mid".
export function canonicalEval(s) {
  const n = normalizeName(s);
  const kind = /oral/.test(n) ? 'oral'
    : /escrit|written/.test(n) ? 'escrito'
      : /continu/.test(n) ? 'continua'
        : /consolidation|consolidacao/.test(n) ? 'licoes' : '';
  const fase = /final/.test(n) ? 'final' : /mid/.test(n) ? 'mid' : '';
  return (kind + ' ' + fase).trim();
}

// Encontra o modo (cfg.summative[key]) da avaliação => 'manual' | { list } | null.
export function summativeModeFor(descricao, summative = {}) {
  const alvo = canonicalEval(descricao);
  const keys = Object.keys(summative || {});
  let key = keys.find(k => canonicalEval(k) === alvo);
  if (!key) key = keys.find(k => normalizeName(k) && normalizeName(descricao).includes(normalizeName(k)));
  return key ? summative[key] : null;
}

// Atividades contínuas dos livros novos (TEEN_UP5, Fly, Quest etc.):
// faixa própria por tipo, sempre limitada ao teto dinâmico do modal.
const CONTINUAS_NOVAS = [
  { re: /written\s*production/i, min: 7, max: 10 },   // Produção Escrita
  { re: /oral\s*production/i, min: 10, max: 15 },     // Produção Oral
  { re: /\bproject\b/i, min: 7, max: 10 },            // Projeto
];

// Decide o valor a preencher para um aluno numa avaliação elegível.
// Retorna { ok:true, value } ou { ok:false, reason }.
export function valorParaAluno({ painel, descricao, nome, cfg, maxAllowed, entries }) {
  const nova = CONTINUAS_NOVAS.find(a => a.re.test(descricao || ''));
  if (nova) {
    const teto = maxAllowed ?? nova.max;
    const v = randomLessonGrade(Math.min(nova.min, teto), Math.min(nova.max, teto));
    return v == null ? { ok: false, reason: 'nota de atividade contínua inválida' } : { ok: true, value: v };
  }
  if (painel === 'avaliacao21') { // Portfólio Fly/CJ1: U1-U6, 0,5 em 0,5, teto rígido 5,0
    const teto = Math.min(5, Number(maxAllowed) || 5);
    const v = randomLessonGrade(1, teto); // nunca 0,00 por acidente numa lição
    return v == null ? { ok: false, reason: 'nota de portfólio inválida' } : { ok: true, value: v };
  }
  if (painel === 'avaliacao5') { // Avaliação Contínua => nota fixa 5,00
    const v = formatGradeBR(5, maxAllowed);
    return v == null ? { ok: false, reason: `nota fixa 5,00 fora do teto ${maxAllowed}` } : { ok: true, value: v };
  }
  if (painel === 'avaliacao4') { // Lições de Consolidação => aleatória [min,max], nunca acima do teto
    const teto = maxAllowed ?? 10;
    const v = randomLessonGrade(Math.min(cfg.lessonMin ?? 7, teto), Math.min(cfg.lessonMax ?? 10, teto));
    return v == null ? { ok: false, reason: 'nota aleatória de lições inválida' } : { ok: true, value: v };
  }
  // Prova somativa => só via { list } (entries já resolvidas pelo chamador).
  if (!Array.isArray(entries) || !entries.length) return { ok: false, reason: 'modo manual (professor preenche)' };
  const res = findStudentGrade(nome, entries);
  if (res.status !== 'MATCH') return { ok: false, reason: `aluno sem correspondência (${res.status})` };
  const valid = validateGradeValue(res.student.grade, maxAllowed);
  if (!valid.ok) return { ok: false, reason: valid.reason };
  const v = formatGradeBR(res.student.grade, maxAllowed);
  return v == null ? { ok: false, reason: `nota fora de [0, ${maxAllowed}]` } : { ok: true, value: v };
}

// --- Adapter Playwright ----------------------------------------------
export async function createCnabox({ page, portalUrl = CFG.PORTAL_URL, creds = null }) {
  const cache = new Map(); // code -> detailsHref (da última varredura)
  const baseUrl = String(portalUrl).replace(/\/+$/, ''); // evita '//#/Turma'
  // Lido por adapter (não no módulo): permite homologar DRY_RUN=false no mock.
  const dryRun = String(process.env.DRY_RUN ?? 'true') === 'true';
  let modalDumpFeito = false;
  let filtrosDumpFeito = false;

  // Guardas ÚNICAS de gravação: DRY_RUN=true nunca clica em Salvar/Publicar.
  async function salvarModalSeguro(modal) {
    if (dryRun) throw new Error('BLOQUEIO: Salvar proibido em DRY_RUN=true');
    await modal.locator('button:has-text("Salvar")').first().click({ timeout: 15000 });
    await modal.waitFor({ state: 'hidden', timeout: 30000 });
  }

  async function publicarModalSeguro(modal, seletor = 'button:has-text("Publicar Selecionado")') {
    if (dryRun) throw new Error('BLOQUEIO: Publicar proibido em DRY_RUN=true');
    await modal.locator(seletor).first().click({ timeout: 8000 });
    await modal.waitFor({ state: 'hidden', timeout: 30000 });
  }

  // Relatório auditável: estado real ANTES/DEPOIS lido do DOM, nomes abreviados.
  function gravarAuditoria(linhas) {
    if (!linhas.length) return;
    try {
      fs.mkdirSync(path.join(CFG.ROOT, 'tmp'), { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.writeFileSync(path.join(CFG.ROOT, 'tmp', `relatorio-auditoria-${stamp}.txt`),
        linhas.join('\n') + '\n');
    } catch { /* relatório nunca bloqueia a execução */ }
  }

  // Login automático em memória (credenciais do .env local, nunca logadas).
  async function loginAutomatico() {
    if (!creds?.user || !creds?.pass) return false;
    const naLogin = page.url().includes('/Account/Login') ||
      !!(await page.locator('#login-form, form[action*="Account/Login"]').count());
    if (!naLogin) return false;
    const user = page.locator('#Email, input[type="email"], input[name*="user" i], input[name*="email" i], input[name*="login" i], #Usuario').first();
    const pass = page.locator('#Password, input[type="password"]').first();
    if (!(await user.count()) || !(await pass.count())) return false;
    await user.fill(creds.user);
    await pass.fill(creds.pass);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: CFG.NAV_TIMEOUT }).catch(() => {}),
      page.locator('#btnLogar, button:has-text("ENTRAR"), input[type="submit"], button:has-text("LOGIN")').first().click({ timeout: 8000 }),
    ]);
    // Se o portal recusou o login, falha com a mensagem dele — nunca segue.
    const erro = (await page.locator('.validation-summary-errors').first().innerText().catch(() => '')).trim();
    const aindaNaLogin = (await page.locator('#Email:visible').count()) > 0;
    if (aindaNaLogin || erro) {
      throw new Error('Login automático não concluiu: ' + (erro || 'formulário de login ainda visível'));
    }
    return true;
  }

  // "Detalhes da Versão" reaparece após a navegação da SPA (home/Turma).
  // Fecha com retry curto e confirma que saiu de display:block.
  async function fecharPopupVersao() {
    const modal = page.locator('#detalhes-versao-box:visible, .modal.in:visible:has-text("Detalhes da Versão"), .modal:visible:has-text("Detalhes da Versão")');
    for (let i = 0; i < 20; i++) {
      if (!(await modal.count())) {
        await page.waitForTimeout(200); // modal pode chegar via AJAX
        if (!(await modal.count())) return;
      }
      const btn = modal.locator('button:has-text("Fechar"), button.close, button[data-dismiss="modal"]').first();
      if (await btn.count()) await btn.click({ timeout: 1200 }).catch(() => {});
      await page.waitForTimeout(200);
      if (!(await modal.count())) return;
    }
  }

  // A SPA mostra "Carregando..." enquanto troca de rota; exigir a grade
  // antes disso causava timeout de 60s.
  async function esperarCarregamento() {
    await page.waitForFunction(() => {
      const h = document.querySelector('#content h1.ajax-loading-animation, h1.ajax-loading-animation');
      return !h || h.offsetParent === null;
    }, null, { timeout: CFG.NAV_TIMEOUT }).catch(() => {});
  }

  // Filtros da tela de turmas: EM ANDAMENTO + Digital School = SIM + Filtrar.
  async function aplicarFiltrosTurmas() {
    if (dryRun && !filtrosDumpFeito) {
      filtrosDumpFeito = true;
      const dump = await page.evaluate(() => {
        const grid = document.querySelector('#GridIndexTurmas');
        const alvo = [...document.querySelectorAll('*')].find(e =>
          e.children.length === 0 && /EXIBIR TURMAS DA DIGITAL SCHOOL/i.test(e.textContent || ''));
        const bloco = alvo?.closest('form') || grid?.closest('.widget')?.parentElement ||
          grid?.parentElement?.parentElement || document.body;
        return bloco.outerHTML;
      }).catch(() => '');
      console.log('[DIAGNOSTICO-FILTROS] ' + sanitizeLog(dump.slice(0, 30000)));
    }
    await page.evaluate(() => {
      const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
      // 1) SITUAÇÃO = EM ANDAMENTO (qualquer <select> com essa opção).
      for (const sel of document.querySelectorAll('select')) {
        const opt = [...sel.options].find(o => norm(o.textContent).includes('EM ANDAMENTO'));
        if (opt) {
          sel.value = opt.value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          break;
        }
      }
      // 2) EXIBIR TURMAS DA DIGITAL SCHOOL? = SIM.
      const folha = [...document.querySelectorAll('label, span, div, p, td')]
        .find(e => e.children.length === 0 && norm(e.textContent).includes('EXIBIR TURMAS DA DIGITAL SCHOOL'));
      if (folha) {
        const area = folha.closest('form') || folha.parentElement?.parentElement || document;
        const radios = [...area.querySelectorAll('input[type=radio], input[type=checkbox]')];
        const sim = radios.find(inp => {
          const lbl = area.querySelector('label[for="' + inp.id + '"]') || inp.closest('label');
          return lbl && /\bSIM\b/.test(norm(lbl.textContent));
        }) || radios[1];
        if (sim) {
          sim.checked = true;
          sim.dispatchEvent(new Event('change', { bubbles: true }));
          sim.dispatchEvent(new Event('click', { bubbles: true }));
        }
      }
      // 3) botão azul Filtrar.
      const btn = [...document.querySelectorAll('button, a, input[type=button], input[type=submit]')]
        .find(e => norm(e.textContent || e.value).includes('FILTRAR'));
      if (btn) btn.click();
    });
    await page.waitForTimeout(500);
  }

  async function escolherEscola() {
    if (!(await page.locator('#formEscola').count())) return;
    const opt = page.locator('#EscolaId option:not([value=""])').first();
    const val = await opt.getAttribute('value');
    const nomeEscola = (await opt.textContent() || '').trim();
    if (val) await page.locator('#EscolaId').selectOption(val);
    if (nomeEscola) {
      await page.locator('#UnidadeNegocioId').selectOption({ label: nomeEscola }).catch(() => {});
    }
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: CFG.NAV_TIMEOUT }).catch(() => {}),
      page.locator('#btnTrocaEscola').click(),
    ]);
    // Modal "Detalhes da Versão": fecha se aparecer (mock/real).
    await page.locator('button.close, .modal:visible button:has-text("Fechar"), button:has-text("X")')
      .first().click({ timeout: 3000 }).catch(() => {});
  }

  function abrirPainel(id) {
    return page.evaluate((pid) => {
      const panel = document.querySelector('#' + pid);
      const link = document.querySelector(`a[href="#${pid}"]`);
      if (link && panel && !panel.classList.contains('in')) {
        link.click();
        return true;
      }
      return false;
    }, id).then(() => page.waitForTimeout(1200));
  }

  function lerLinhas(painelId) {
    return page.$$eval(`#${painelId} tbody tr`, trs => trs.map(tr => ({
      descricao: (tr.querySelector('td')?.innerText || '').trim(),
      situacao: ((tr.querySelector('.label')?.innerText || tr.querySelector('.label')?.textContent || '').trim()),
      peso: Number((tr.querySelectorAll('td')[1]?.innerText || '').replace(',', '.')) || 0,
      temWebLesson: !!tr.querySelector('input[name="temWebLesson"]:checked'),
      hasLancar: !!(
        [...tr.querySelectorAll('a, button')]
          .find(b => /^\s*lan[çc]ar\s*$/i.test(b.innerText) && b.offsetParent !== null) ||
        tr.querySelector('.modal-avaliacao') ||
        tr.querySelector('.lancar-btn')
      ),
    })));
  }

  // Abre o modal da linha Pendente elegível, preenche e fecha.
  async function lancarECorrigir({ painelId, descricao, cfg, report }) {
    const tr = page.locator(`#${painelId} tr:has-text("${descricao}")`).first();
    await tr.hover();
    const lancarBtn = tr.locator('a:has-text("Lançar"), button:has-text("Lançar"), .lancar-btn, .modal-avaliacao').first();
    await lancarBtn.click({ timeout: 8000 });

    const modal = page.locator('#modal-avaliacao:visible, .modal:visible:has-text("NOTAS DAS AVALIAÇÕES")').first();
    await modal.waitFor({ state: 'visible', timeout: 8000 });
    // O conteúdo do modal chega via AJAX: espera o cabeçalho antes de ler o teto.
    await page.waitForFunction(() => /INSERIR NOTA DE/i.test(document.body.innerText), null, { timeout: 8000 }).catch(() => {});
    if (dryRun && !modalDumpFeito) {
      modalDumpFeito = true;
      // Diagnóstico textual (sem nomes reais) para a auditoria dos seletores reais.
      const dump = await modal.evaluate(el => {
        const copia = el.cloneNode(true);
        copia.querySelectorAll('#modal-alunos div.row, #modal-alunos tbody tr')
          .forEach(el => { el.innerHTML = '[ALUNO ANONIMIZADO]'; });
        return copia.outerHTML;
      }).catch(() => '');
      console.log('[DIAGNOSTICO-MODAL] ' + sanitizeLog(dump.slice(0, 8000)));
    }
    const texto = await modal.innerText();
    const maxAllowed = extractMaxGrade(texto);
    if (maxAllowed == null) {
      await modal.locator('button:has-text("Cancelar")').first().click().catch(() => {});
      report.pending.push({ evaluation: descricao, student: '—', reason: 'teto dinâmico não extraído do modal (INSERIR NOTA DE 0,00 A X)' });
      report.skipped++;
      return;
    }

    const painelKind = painelId === 'avaliacao5' ? 'avaliacao5'
      : painelId === 'avaliacao4' ? 'avaliacao4'
        : painelId === 'avaliacao21' ? 'avaliacao21' : 'somativa';
    const modado = painelKind === 'somativa' ? summativeModeFor(descricao, cfg.summative) : null;
    const entries = typeof modado?.list === 'string'
      ? parseGradeList(modado.list).entries
      : (Array.isArray(modado?.list) ? modado.list : []);
    const rows = modal.locator('div.row:has(input[name="Nota"]), tr:has(input[type="text"])');
    const n = await rows.count();

    // Trava anti-lista-errada (auditoria 11/12): se algum nome da lista
    // não corresponde a NENHUM rótulo do modal, a lista não é desta turma
    // => Cancela a prova INTEIRA, sem salvamento parcial.
    if (painelKind === 'somativa' && entries.length) {
      const rotulos = [];
      for (let i = 0; i < n; i++) {
        rotulos.push((await rows.nth(i).locator('label.toggle, td').first().innerText()).trim());
      }
      const semCorresp = entries.filter(e =>
        findStudentGrade(e.name, rotulos.map(r => ({ name: r, grade: e.grade }))).status !== 'MATCH');
      if (semCorresp.length || !rotulos.length) {
        await modal.locator('button:has-text("Cancelar")').first().click().catch(() => {});
        for (const e of semCorresp) {
          report.pending.push({
            evaluation: descricao, student: e.name,
            reason: 'lista não corresponde à turma (nome ausente no modal) — prova inteira não tocada',
          });
        }
        report.skipped++;
        return;
      }
    }

    let preenchidas = 0;
    let jaExistentes = 0;
    let notasGravadas = 0; // notas >0 (novas ou pré-existentes preservadas)
    const antes = {};
    const depois = {};
    for (let i = 0; i < n; i++) {
      const row = rows.nth(i);
      const nome = (await row.locator('label.toggle, td').first().innerText()).trim();
      // Formato real dos rótulos no portal (arquivo local, tmp/ fora do git) —
      // usado para calibrar o casamento de nomes das listas coladas.
      if (painelKind === 'somativa') {
        try {
          fs.mkdirSync(path.join(CFG.ROOT, 'tmp'), { recursive: true });
          fs.appendFileSync(path.join(CFG.ROOT, 'tmp', 'rotulos-modal.txt'),
            `${descricao}\t${nome}\n`);
        } catch { /* diagnóstico nunca bloqueia a execução */ }
      }
      const input = row.locator('input[name="Nota"], input[type="text"]').first();
      // NUNCA sobrescrever nota já existente (>0): preserva campo e toggle.
      const atual = (await input.inputValue()).trim();
      if (Number(atual.replace(',', '.')) > 0) {
        jaExistentes++;
        notasGravadas++;
        const abrev = abreviarNome(nome);
        antes[abrev] = atual;
        depois[abrev] = atual;
        report.pending.push({
          evaluation: descricao, student: abrev,
          reason: `Aluno ${abrev} não foi alterado pois já tinha algo no lugar (nota existente: ${atual}).`,
        });
        continue;
      }
      const { ok, value, reason } = valorParaAluno({ painel: painelKind, descricao, nome, cfg, maxAllowed, entries });
      if (!ok) {
        // Não altera o input; registra pendência.
        report.pending.push({ evaluation: descricao, student: nome, reason });
        continue;
      }
      await input.fill(value);
      const abrev = abreviarNome(nome);
      antes[abrev] = atual || '0,00';
      depois[abrev] = value;
      if (Number(value.replace(',', '.')) > 0) notasGravadas++;
      // Máscara decimal jQuery/SmartAdmin: dispara change e blur após o fill.
      await input.dispatchEvent('change').catch(() => {});
      await input.blur().catch(() => {});
      // Switch AVALIAÇÃO REALIZADA: no real já vem checked; só corrige se desmarcado.
      const toggle = row.locator('input[name="Realizada"], input[type="checkbox"]').first();
      if (await toggle.count() && !(await toggle.isChecked())) {
        await row.locator('label.toggle').first().click({ timeout: 1500 })
          .catch(() => toggle.check({ force: true }).catch(() => {}));
      }
      preenchidas++;
    }

    // Todos os alunos já tinham nota: Cancela sem Salvar (nada a fazer).
    if (n > 0 && jaExistentes === n) {
      await modal.locator('button:has-text("Cancelar")').first().click().catch(() => {});
      report.skipped++;
      return;
    }

    if (dryRun) {
      // Preenche só visualmente e cancela: simulação.
      await modal.locator('button:has-text("Cancelar")').first().click().catch(() => {});
      report.pending.push({
        evaluation: descricao, student: '—',
        reason: `DRY_RUN=true: ${preenchidas} campo(s) preenchido(s) em simulação, salvamento cancelado`,
      });
      return;
    }

    // TRAVA ABSOLUTA: nenhuma nota >0 => Cancelar, nunca Salvar (evita
    // transformar Pendente em Realizado com 0,00 por acidente).
    if (notasGravadas === 0) {
      await modal.locator('button:has-text("Cancelar")').first().click().catch(() => {});
      report.pending.push({
        evaluation: descricao, student: '—',
        reason: 'BLOQUEIO: nenhuma nota > 0 nesta avaliação — Salvar proibido, mantida como Pendente',
      });
      return;
    }

    // DRY_RUN=false: UMA avaliação por vez, sem pressa, com confirmação de gravação.
    if (cfg.publish === true) {
      await modal.locator('#modal-publicar, input[type="checkbox"]:has-text("Publicar")')
        .first().check({ timeout: 3000 }).catch(() => {});
      if (await modal.locator('button:has-text("Publicar")').count()) {
        await publicarModalSeguro(modal, 'button:has-text("Publicar")');
      }
    }
    await salvarModalSeguro(modal);
    await page.waitForTimeout(1500); // o portal pode demorar a registrar a alteração
    const sit = (await page.locator(`#${painelId} tr:has-text("${descricao}") .label`)
      .first().innerText().catch(() => '')) || '';
    if (!/realizado/i.test(sit)) {
      throw new Error(`Salvamento não confirmado: "${descricao}" ainda está como "${sit || 'situação ilegível'}". Lote interrompido.`);
    }
    await page.waitForTimeout(1000); // pausa entre avaliações
    const linhasAud = Object.keys(antes).map(k =>
      `${descricao}\t${k}\tantes:${antes[k]}\tdepois:${depois[k]}\t${sit}`);
    gravarAuditoria(linhasAud);
    report.auditLines = (report.auditLines || []).concat(linhasAud);
    if (painelKind === 'somativa') report.fromList += preenchidas; else report.autoFilled += preenchidas;
  }

  // Fluxo real do botão Publicar numa linha REALIZADO: alunos com nota 0,00
  // são desmarcados antes de "Publicar Selecionado(s)". DRY_RUN=true: só conta.
  async function publicarRealizadas({ painelId, descricao, report }) {
    const tr = page.locator(`#${painelId} tr:has-text("${descricao}")`).first();
    const btn = tr.locator('a[href="#modal-publicar"], button:has-text("Publicar"), a:has-text("Publicar"), [title*="Publicar" i], [aria-label*="Publicar" i], .fa-send').first();
    if (!(await btn.count())) return;
    // Clique via DOM: o link de Publicar é acionado por jQuery, não precisa
    // de clique físico (que falhava em elemento escondido por CSS).
    await btn.evaluate(el => el.click());
    await page.waitForTimeout(500);
    const modal = page.locator('#modal-publicar:visible, .modal:visible:has-text("Publicar")').first();
    await modal.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    if (!(await modal.count())) return;
    const rows = modal.locator('tr:has(input[type="checkbox"]), div.row:has(input[type="checkbox"])');
    const n = await rows.count();
    if (dryRun) {
      // Leitura pura: rótulos reais em arquivo LOCAL (tmp/, fora do Git).
      try {
        fs.mkdirSync(path.join(CFG.ROOT, 'tmp'), { recursive: true });
        for (let k = 0; k < n; k++) {
          const txt = (await rows.nth(k).innerText()).trim().replace(/\s+/g, ' ');
          fs.appendFileSync(path.join(CFG.ROOT, 'tmp', 'rotulos-modal.txt'), `${descricao}\t${txt}\n`);
        }
      } catch { /* diagnóstico nunca bloqueia */ }
    }
    let marcados = 0, desmarcados = 0;
    for (let i = 0; i < n; i++) {
      const row = rows.nth(i);
      const nota = /(\d+,\d{2})/.exec(await row.innerText())?.[1];
      const cb = row.locator('input[type="checkbox"]').first();
      if (!(await cb.count())) continue;
      const zero = nota != null && Number(nota.replace(',', '.')) === 0;
      if (zero && await cb.isChecked()) {
        desmarcados++;
        if (!dryRun) await cb.uncheck({ force: true }).catch(() => {});
      } else if (await cb.isChecked()) {
        marcados++;
      }
    }
    if (dryRun) {
      await modal.locator('button:has-text("Fechar"), .modal .close').first().click().catch(() => {});
      report.pending.push({
        evaluation: descricao, student: '—',
        reason: `DRY_RUN=true Publicar simulado: ${marcados} marcado(s), ${desmarcados} desmarcado(s) por nota 0,00`,
      });
      return;
    }
    await publicarModalSeguro(modal);
    await page.waitForTimeout(1000);
  }

  const adapter = {
    async scan() {
      // No portal real: login -> escola -> #/Turma.
      await loginAutomatico();
      await escolherEscola();
      await fecharPopupVersao();
      await esperarCarregamento();
      await fecharPopupVersao();
      if (await page.getByText(/permissão de acesso por horário/i).count()) {
        throw new Error('BLOQUEIO: portal fora do horário de acesso (Validação de Permissão de Acesso por Horário).');
      }
      if (!page.url().includes('#/Turma')) {
        await page.goto(baseUrl + '/#/Turma', { waitUntil: 'domcontentloaded' });
      }
      await fecharPopupVersao();
      await esperarCarregamento();
      await fecharPopupVersao(); // a SPA pode reabrir o popup ao carregar a Home
      await aplicarFiltrosTurmas();
      await page.waitForSelector('#GridIndexTurmas tbody tr', { timeout: CFG.NAV_TIMEOUT });
      const rows = await page.$$eval('#GridIndexTurmas tbody tr', trs => trs.map(tr => {
        const tds = [...tr.querySelectorAll('td')];
        return {
          code: (tds[0]?.innerText || '').trim(), // td[0] é o código
          name: tds.length >= 2 ? (tds[tds.length - 2].innerText || '').trim() : '',
          situacao: tds.length ? (tds[tds.length - 1].innerText || '').trim() : '',
          detailsHref: tr.querySelector('a[href*="#/Turma/Details/"], a[href*="/Turma/Details/"]')?.getAttribute('href') || null,
          linha: tr.innerText || '',
        };
      }));
      const classes = [];
      for (const t of rows) {
        if (!t.code || !t.detailsHref) continue;
        if (isBlockedClass(t.code)) continue; // filtro silencioso (2B-2)
        if (isBlockedRowText(t.linha)) continue; // turmas CONECTA/online: jamais (auditoria 11/12)
        cache.set(t.code, t.detailsHref);
        classes.push({ code: t.code, name: t.name, situacao: t.situacao });
      }
      return classes;
    },

    // Leitura SOMENTE das avaliações reais de uma turma (diretriz da auditoria
    // de 12/12): abre só accordions, NUNCA modal de nota, Salvar ou Publicar.
    async detalhes(code) {
      const href = cache.get(code);
      if (!href) return { code, avaliacoes: [] };
      await page.goto(baseUrl + '/' + href.replace(/^\//, ''), { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#accordion-avaliacao', { timeout: CFG.NAV_TIMEOUT });
      const avaliacoes = [];
      const ler = async (id, tipo) => {
        if (!(await page.locator('#' + id).count())) return;
        await abrirPainel(id);
        for (const row of await lerLinhas(id)) {
          if (!row.descricao || row.descricao === 'Descrição') continue;
          avaliacoes.push({
            descricao: row.descricao,
            situacao: row.situacao || (row.temWebLesson ? 'Sincronizado' : ''),
            tipo, weblesson: !!row.temWebLesson, peso: row.peso,
          });
        }
      };
      for (const painel of PANEIS) await ler(painel.id, painel.label);
      // Painéis extras (ex.: avaliacao21 de Portfolio/Digital Content).
      const extras = await page.$$eval('#accordion-avaliacao [data-avaliacao]',
        els => [...new Set(els.map(el => el.getAttribute('data-avaliacao')))]);
      for (const n of extras) {
        const id = 'avaliacao' + n;
        if (!PANEIS.some(p => p.id === id)) await ler(id, 'Portfolio / Digital Content');
      }
      return { code, avaliacoes };
    },

    async execute(code, cfg, report) {
      assertClassAllowed(code); // barreira fatal (deve ter sido filtrada no scan)
      const detailsHref = cache.get(code);
      if (!detailsHref) throw new Error(`[${code}] turma fora da última varredura; escaneie antes de executar.`);
      const reparado = detailsHref.replace(/^\//, '');
      const destino = baseUrl + '/' + reparado;
      await page.goto(destino, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#accordion-avaliacao', { timeout: CFG.NAV_TIMEOUT });

      for (const painel of PANEIS) {
        // Lições Web jamais é aberta: pula ANTES da guarda de rótulo.
        if (painel.id === 'avaliacao3' || isWebLessonsLabel(painel.label)) continue;
        assertNotWebLessons(painel.label); // trava 1: rótulo

        await abrirPainel(painel.id);
        const rows = await lerLinhas(painel.id);

        for (const row of rows) {
          if (!row.descricao || row.descricao === 'Descrição') continue;
          // Portfólio 21 pode conter o item de 40 pontos (Teste Escrito Final):
          // prova NUNCA recebe nota aleatória de lição.
          if (painel.id === 'avaliacao21' && row.peso > 5) { report.manual++; continue; }
          const { kind } = classifyEvalRow(row);
          if (kind === 'weblesson') continue; // trava 2: temWebLesson:checked
          if (kind === 'realizado') {
            report.skipped++;
            if (cfg.publish === true) await publicarRealizadas({ painelId: painel.id, descricao: row.descricao, report });
            continue;
          }
          if (kind === 'sem-acao') {
            report.pending.push({
              evaluation: row.descricao, student: '—',
              reason: 'Botão Lançar indisponível para este perfil ou avaliação ainda não liberada',
            });
            continue;
          }
          if (kind !== 'lancar') { report.manual++; continue; }

          // Elegibilidade por painel/config.
          if (painel.id === 'avaliacao5' && cfg.continuous === false) { report.manual++; continue; }
          if (painel.id === 'avaliacao4' && cfg.lessons === false) { report.manual++; continue; }
          if ((painel.id === 'avaliacao2' || painel.id === 'avaliacao1')) {
            const modo = summativeModeFor(row.descricao, cfg.summative);
            if (!modo || modo === 'manual') { report.manual++; continue; } // prova manual => professor
          }

          // Em DRY_RUN o preenchimento acontece só para simulação visual.
          await lancarECorrigir({ painelId: painel.id, descricao: row.descricao, cfg, report });
        }
      }
      return report;
    },
  };

  return adapter;
}
