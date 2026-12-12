// ============================================================
// box-corrector — CLONE MOCK DO PORTAL (test-support/mock-cnabox.js)
//
// Sub-etapa 2B-2: servidor HTTP local em 127.0.0.1 que replica o
// fluxo do cnabox.com.br para homologar a escrita sem tocar em
// dados reais. SPA por hash (#/Turma, #/Turma/Details/<id>) como
// o portal, 100% fictícia e anonimizada. Nada sai da máquina.
// ============================================================
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = '127.0.0.1';
const DEFAULT_PORT = 1337;
const ESCOLA = { id: 326, nome: 'CNA Mococa' };

const TURMAS_PADRAO = [
  { code: 'MAST1-0069', name: 'Houston', id: 716166, estagioId: 66, status: 'Em andamento', alunos: 6, sala: 'Sala 6' },
  { code: 'TEEN_UP5-0002', name: 'Teens Up 5', id: 716167, estagioId: 67, status: 'Em andamento', alunos: 6, sala: 'Sala 02V', novas: true },
  { code: 'A1-2-0240', name: 'Turma Bloqueada A', id: 999991, estagioId: 1, status: 'Ativo', alunos: 4, sala: 'Sala 6' },
  { code: 'MAST1-0372', name: 'Turma Bloqueada B', id: 999992, estagioId: 2, status: 'Ativo', alunos: 3, sala: 'Sala 6' },
  { code: 'MAST2-0381', name: 'Turma Bloqueada C', id: 999993, estagioId: 3, status: 'Ativo', alunos: 5, sala: 'Sala 6' },
  { code: 'CONECTA-0999', name: 'Turma Online', id: 999994, estagioId: 4, status: 'Ativo', alunos: 2, sala: 'CONECTA 01' },
];

const ALUNOS_PADRAO = [
  'Aluno Teste 1', 'Aluno Teste 2', 'Aluno Teste 3',
  'Aluno Teste 4', 'Aluno Teste 5', 'Aluno Teste 6',
];
// O emulador local pode trocar o elenco por turma (15 alunos, dois Felipe,
// duas Maria etc.). Cada servidor recebe seus próprios dados ao ser criado.
let ALUNOS = ALUNOS_PADRAO;
let TURMAS = TURMAS_PADRAO;

function css() {
  return `<style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; background: #f0f2f5; color: #333; }
    .page-title { font-size: 1.5rem; color: #1b4f9c; margin-bottom: 1rem; }
    .panel { background: #fff; border-radius: 6px; box-shadow: 0 1px 4px rgba(0,0,0,.12); margin-bottom: 1rem; }
    .panel-heading { background: #2c3e50; color: #fff; padding: .7rem 1rem; border-radius: 6px 6px 0 0; }
    .accordion-toggle { cursor: pointer; color: #fff; text-decoration: none; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: .55rem .75rem; border-bottom: 1px solid #eee; }
    th { background: #ecf0f1; color: #2c3e50; font-size: .85rem; }
    .badge { display: inline-block; padding: .15em .5em; border-radius: 12px; font-size: .78rem; }
    .badge-info { background: #2980b9; color: #fff; }
    .badge-danger { background: #e74c3c; color: #fff; }
    .lancar-btn { background: #27ae60; color: #fff; border: 0; border-radius: 4px; padding: .35rem .75rem; cursor: pointer; }
    .panel-collapse { display: none; }
    .panel-collapse.in { display: block; }
    .modal { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 99; display: none; align-items: center; justify-content: center; }
    .modal-box { background: #fff; border-radius: 8px; padding: 1.25rem; width: 700px; max-width: 95vw; max-height: 85vh; overflow: auto; }
    .grade-input { width: 70px; text-align: center; border: 1px solid #ccc; padding: .25rem .4rem; }
    .lockscreen { max-width: 420px; margin: 60px auto; background: #fff; padding: 2rem; border-radius: 8px; }
    .lockscreen select, .lockscreen button { width: 100%; margin-bottom: .75rem; padding: .5rem; }
    .hide { display: none; }
  </style>`;
}

function navbar() {
  return `<nav style="background:#2c3e50;padding:.6rem 1rem;color:#ecf0f1;">
    <a href="#/Dashboard">🏠 CNA Box</a> | <a href="#/Turma">Turmas</a>
    <span style="float:right;">Professor Teste</span></nav>`;
}

function avaliacaoRow(desc, peso, situacao, actions = '') {
  // Anatomia real (snapshot 2026-12-11): span.label.label-info | label-danger,
  // checkbox temWebLesson hidden na própria célula da descrição.
  const cls = situacao === 'Realizado' || situacao === 'Sincronizado' ? 'label-info' : 'label-danger';
  return `<tr><td>${desc}<input type="checkbox" name="temWebLesson" hidden></td>` +
    `<td>${peso}</td><td><span class="label ${cls}">${situacao}</span></td><td>${actions}</td></tr>`;
}

// Anatomia real: <a class="modal-avaliacao" href="#modal-avaliacao" data-value>Editar</a>
// (mantém data-eval/data-max e .lancar-btn para o motor e o mock continuarem operando).
const lancar = (desc, max) =>
  `<a class="btn btn-xs lancar-btn modal-avaliacao" href="#modal-avaliacao" data-eval="${desc}" data-max="${max}">Editar</a>`;

function loginView() {
  return `${navbar()}<div class="lockscreen"><form id="formEscola">
    <h1>Selecione uma escola</h1>
    <select id="EscolaId"><option value="${ESCOLA.id}">${ESCOLA.nome}</option></select>
    <h2 style="font-size:.95rem;margin-top:1rem;">Unidade de negócio</h2>
    <select id="UnidadeNegocioId">
      <option value="">Consultar Todas</option>
      <option value="97">${ESCOLA.nome}</option>
      <option value="98">CNA Arceburgo</option>
    </select>
    <button type="button" id="btnTrocaEscola" class="lancar-btn">ESCOLHER ESCOLA</button>
  </form></div>`;
}

function dashboardView() {
  return `${navbar()}<div style="padding:1.5rem;"><h1 class="page-title">Dashboard</h1>
  <div class="panel"><table><thead><tr><th>Turma</th><th>Situação</th></tr></thead><tbody>
  ${TURMAS.map(t => `<tr><td><a href="#/Turma/Details/${t.id}">${t.code}</a></td><td>${t.status}</td></tr>`).join('')}
  </tbody></table></div></div>`;
}

function turmasView() {
  return `${navbar()}<div style="padding:1.5rem;"><h1 class="page-title">Pedagógico &gt; Turmas</h1>
  <div class="panel"><table id="GridIndexTurmas"><thead><tr>
    <th>Turma</th><th>Estágio/Módulo</th><th>Professor</th><th>Sala</th><th>Alunos</th><th>Situação</th>
  </tr></thead><tbody>
  ${TURMAS.map(t => `<tr><td>${t.code}</td><td>${t.status}</td><td>Professor Teste</td>` +
    `<td>${t.sala}</td><td>${t.alunos}</td><td><a href="#/Turma/Details/${t.id}">🔍</a></td></tr>`).join('')}
  </tbody></table></div></div>`;
}

function detalhesView(t) {
  const acc = n => `avaliacao${n}`;
  const painel = (n, titulo, linhas) => `<div class="panel"><div class="panel-heading">
    <a class="accordion-toggle" href="#${acc(n)}"><b>${titulo}</b></a></div>
    <div id="${acc(n)}" class="panel-collapse"><table><thead><tr>
      <th>Descrição</th><th>Peso</th><th>Situação</th><th>Ações</th></tr></thead><tbody>${linhas}</tbody>
    </table></div></div>`;

  // Livro Fly / CJ1 (A1-1-0006 Georgia): Portfólio 21 (U1-U6, teto 5),
  // Digital Content Sincronizado (intocado) e Teste Escrito Final de 40.
  if (t.fly) {
    const port = [1, 2, 3, 4, 5, 6].map(u =>
      avaliacaoRow(`Portfolio - Unit ${u} - U${u}`, '5,0', 'Pendente',
        lancar(`Portfolio - Unit ${u} - U${u}`, '5'))).join('');
    const digitais = [1, 2].map(u =>
      avaliacaoRow(`Digital content - Unit ${u} - U${u}`, '5,0', 'Sincronizado')).join('');
    return `${navbar()}<div style="padding:1.5rem;">
      <h1 class="page-title">${t.code} &mdash; ${t.name}</h1>
      <div id="accordion-avaliacao">
        ${painel(21, 'Portfólio', port + digitais)}
        ${painel(1, 'Teste Escrito',
      avaliacaoRow('Teste Escrito Final', '40,0', 'Pendente',
        lancar('Teste Escrito Final', '40')))}
      </div></div>`;
  }

  // Livros novos (TEEN_UP5 etc.): atividades contínuas com tetos próprios.
  const continuaLinhas = t.novas
    ? avaliacaoRow('Written Production - U1', '1,0', 'Pendente', lancar('Written Production - U1', '10')) +
      avaliacaoRow('Oral Production - U1', '1,5', 'Pendente', lancar('Oral Production - U1', '15')) +
      avaliacaoRow('Project - U1', '1,0', 'Pendente', lancar('Project - U1', '10'))
    : avaliacaoRow('Continuous Performance - MID', '5,0', 'Realizado',
      '<a class="btn btn-xs modal-avaliacao-publicar" href="#modal-publicar" data-eval="Continuous Performance - MID">Publicar</a>') +
      avaliacaoRow('Continuous Performance - FINAL', '5,0', 'Realizado') +
      avaliacaoRow('Digital Content - U1', '0,0', 'Sincronizado');

  return `${navbar()}<div style="padding:1.5rem;">
    <h1 class="page-title">${t.code} &mdash; ${t.name}</h1>
    <div id="accordion-avaliacao">
      ${painel(5, 'Avaliação Contínua', continuaLinhas)}
      ${painel(4, 'Lições de Consolidação',
    [1, 2, 3, 4].map(u => avaliacaoRow(`Consolidation Activities - U${u}`, '1,25', 'Realizado')).join('') +
    [5, 6, 7, 8].map(u => avaliacaoRow(`Consolidation Activities - U${u}`, '1,25', 'Pendente',
      lancar(`Consolidation Activities - U${u}`, '10'))).join('') +
    avaliacaoRow('Consolidation Activities - U9', '0,50', 'Pendente',
      lancar('Consolidation Activities - U9', '5')))}
      ${painel(3, 'Lições Web',
    [1, 2].map(u => avaliacaoRow(`Web Lesson - U${u}`, '1,25', 'Realizado',
      '<input type="checkbox" name="temWebLesson" checked disabled> Sincronizado')).join(''))}
      ${painel(2, 'Teste Oral',
    avaliacaoRow('Oral Test - MID', '10,0', 'Realizado') +
    avaliacaoRow('Oral Test - FINAL', '20,0', 'Pendente', lancar('Oral Test - FINAL', '20')))}
      ${painel(1, 'Teste Escrito',
    avaliacaoRow('Written Test - MID', '20,0', 'Realizado') +
    avaliacaoRow('Written Test - FINAL', '20,0', 'Pendente', lancar('Written Test - FINAL', '20')))}
    </div></div>`;
}

// Mesma anatomia SmartAdmin do portal real (validada no DUMP da auditoria).
function alunoRows() {
  return ALUNOS.map(nome => `<div class="row">
    <section class="col col-6"><label class="toggle" data-aluno="${nome}">
      <input type="checkbox" name="Realizada" data-aluno="${nome}">
      <i data-swchon-text="Sim" data-swchoff-text="Não"></i> ${nome}
    </label></section>
    <section class="col col-6"><label class="input"><input type="text" name="Nota"
      class="decimal-no-negative" data-aluno="${nome}" value="0,00" maxlength="6"></label></section>
  </div>`).join('');
}

function shell(views) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
  <title>CNA Box (mock)</title>${css()}</head><body>
  <div id="view"></div>
  <div id="modal-avaliacao" class="modal">
    <div class="modal-box">
      <h2>NOTAS DAS AVALIAÇÕES</h2>
      <div id="modal-eval-label"></div>
      <div>Data da Realização: 09/12/2026</div>
      <div id="max-grade-hint">INSERIR NOTA DE 0,00 A <strong id="modal-max">10,00</strong></div>
      <div><b>Aluno</b> <b>Avaliação realizada</b> <b>Nota</b> <small>(inserir nota de 0,00 a 10,00)</small></div>
      <div id="modal-alunos">${alunoRows()}</div>
      <label><input type="checkbox" id="modal-publicar"> Publicar imediatamente</label>
      <div style="margin-top:1rem;"><button id="modal-cancelar">Cancelar</button>
      <button id="modal-salvar" class="lancar-btn">Salvar</button></div>
    </div>
  </div>
  <div id="detalhes-versao-box" class="modal">
    <div class="modal-box">
      <h3>DETALHES DA VERSÃO</h3>
      <p>Versão 93.1.3 — popup que reaparece após a navegação da SPA.</p>
      <button type="button" class="close" data-dismiss="modal">×</button>
      <button type="button" id="versao-fechar">Fechar</button>
    </div>
  </div>
  <div id="modal-publicar-alunos" class="modal">
    <div class="modal-box">
      <h2>PUBLICAR AVALIAÇÃO</h2>
      <div id="pub-eval-label"></div>
      <table id="pub-alunos"><tbody>
        ${ALUNOS.map((nome, i) => `<tr><td>${nome}</td><td>${i % 3 === 0 ? '0,00' : '8,50'}</td>
          <td><input type="checkbox" class="pub-check" checked></td></tr>`).join('')}
      </tbody></table>
      <div style="margin-top:1rem;"><button id="pub-fechar">Fechar</button>
      <button id="pub-confirmar" class="lancar-btn">Publicar Selecionado(s)</button></div>
    </div>
  </div>
  <script>
  (function () {
    var VIEWS = ${JSON.stringify(views)};
    var modal = document.getElementById('modal-avaliacao');
    var atual = null;
    window._mockAbertas = [];
    window._mockGrades = {};
    function chave() {
      var h = location.hash || '';
      if (h.indexOf('#/Turma/Details/') === 0) return h;
      if (h === '#/Turma' || h === '#/Dashboard') return h;
      return '#/login';
    }
    function render() {
      document.getElementById('view').innerHTML = VIEWS[chave()] || VIEWS['#/Dashboard'];
      // Reproduz o portal real: o popup de versão reabre depois da SPA carregar.
      if ((location.hash === '#/Turma' || location.hash === '#/Dashboard') && !window._mockSemPopupVersao) {
        setTimeout(function () {
          var pv = document.getElementById('detalhes-versao-box');
          if (pv) pv.style.display = 'flex';
        }, 150);
      }
    }
    window.addEventListener('hashchange', render);
    document.addEventListener('click', function (e) {
      var t = e.target;
      var el = t && t.closest ? t : null;
      if (el && el.closest('#btnTrocaEscola')) {
        // Troca a query para forçar navegação documental (o adapter espera isso).
        location.href = '/?r=' + Date.now() + '#/Dashboard';
        return;
      }
      if (t && (t.id === 'versao-fechar' || (t.hasAttribute && t.hasAttribute('data-dismiss')))) {
        var pv = document.getElementById('detalhes-versao-box');
        if (pv) pv.style.display = 'none';
        return;
      }
      var pub = el && el.closest('.modal-avaliacao-publicar');
      if (pub) {
        e.preventDefault();
        document.getElementById('pub-eval-label').textContent = pub.getAttribute('data-eval');
        document.getElementById('modal-publicar-alunos').style.display = 'flex';
        return;
      }
      if (t && t.id === 'pub-fechar') {
        document.getElementById('modal-publicar-alunos').style.display = 'none'; return;
      }
      if (t && t.id === 'pub-confirmar') {
        var pubPayload = {
          eval: document.getElementById('pub-eval-label').textContent,
          alunos: {}
        };
        document.querySelectorAll('#pub-alunos tr').forEach(function (tr) {
          var cb = tr.querySelector('input.pub-check');
          if (!cb) return;
          pubPayload.alunos[tr.querySelector('td').textContent] = {
            publicado: cb.checked,
            nota: tr.querySelectorAll('td')[1].textContent
          };
        });
        window._ultimaPublicacao = pubPayload;
        fetch('/api/mock/publicar', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pubPayload)
        });
        document.getElementById('modal-publicar-alunos').style.display = 'none';
        return;
      }
      var acc = el && el.closest('a.accordion-toggle');
      if (acc) {
        e.preventDefault();
        var alvo = document.querySelector(acc.getAttribute('href'));
        if (alvo) {
          alvo.classList.toggle('in');
          if (alvo.classList.contains('in')) window._mockAbertas.push(alvo.id);
        }
        return;
      }
      var btn = el && el.closest('.lancar-btn[data-eval]');
      if (btn) {
        e.preventDefault(); // âncora real tem href="#modal-avaliacao": não mudar o hash da SPA
        window._mockModalEditarAbertas = (window._mockModalEditarAbertas || 0) + 1;
        atual = btn.getAttribute('data-eval');
        var max = btn.getAttribute('data-max') || '10';
        document.getElementById('modal-eval-label').textContent = atual;
        document.getElementById('modal-max').textContent = Number(max).toFixed(2).replace('.', ',');
        document.querySelectorAll('#modal-alunos input[name="Nota"]').forEach(function (i) { i.value = '0,00'; });
        document.querySelectorAll('#modal-alunos input[name="Realizada"]').forEach(function (i) { i.checked = false; });
        // Simula notas já gravadas no portal (teste de não-sobrescrita).
        if (window._mockNotasExistentes) {
          Object.keys(window._mockNotasExistentes).forEach(function (nome) {
            var inp = document.querySelector('#modal-alunos input[name="Nota"][data-aluno="' + nome + '"]');
            if (inp) inp.value = window._mockNotasExistentes[nome];
          });
        }
        document.getElementById('modal-publicar').checked = false;
        modal.style.display = 'flex';
        return;
      }
      if (t && (t.id === 'modal-cancelar' || t.id === 'modal-close')) {
        modal.style.display = 'none'; atual = null; return;
      }
      if (t && t.id === 'modal-salvar') {
        var alunos = {};
        document.querySelectorAll('#modal-alunos div.row').forEach(function (row) {
          var inp = row.querySelector('input[name="Nota"]');
          if (!inp) return;
          alunos[inp.getAttribute('data-aluno')] = {
            nota: inp.value,
            feito: !!row.querySelector('input[name="Realizada"]').checked
          };
        });
        var payload = {
          eval: atual,
          max: document.getElementById('modal-max').textContent,
          alunos: alunos,
          publicar: document.getElementById('modal-publicar').checked
        };
        window._mockGrades[payload.eval] = payload;
        window._ultimoLancamento = payload;
        fetch('/api/mock/salvar', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        // Lentidão real do portal: o badge só muda 600ms depois do Salvar.
        setTimeout(function () {
          if (window._mockModoFalha) return; // simula salvamento NÃO confirmado
          document.querySelectorAll('.lancar-btn[data-eval]').forEach(function (b) {
            if (b.getAttribute('data-eval') !== payload.eval) return;
            var badge = b.closest('tr').querySelector('.label');
            if (badge) { badge.textContent = 'Realizado'; badge.className = 'label label-info'; }
            b.remove();
          });
        }, 600);
        modal.style.display = 'none'; atual = null;
      }
    });
    render();
  })();
  </script></body></html>`;
}

// Mesma anatomia do /Account/Login real (dump do portal de 10/12/2026).
function accountLoginView() {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
  <title>CNA Box (mock)</title>${css()}</head><body class="animated fadeInDown desktop-detected">
  <div id="main" role="main"><div id="content" class="container"><div class="row">
  <form action="/Account/Login" method="post" id="login-form" class="smart-form client-form" autocomplete="off" novalidate="novalidate">
    <div class="well no-padding">
      <div class="validation-summary-valid erroLogin" data-valmsg-summary="true"><ul><li style="display:none"></li></ul></div>
      <fieldset>
        <section><label class="label"><em>E-mail</em></label>
          <label class="input"><input id="Email" name="Email" required="True" type="email" value=""></label></section>
        <section><label class="label">Senha</label>
          <label class="input"><input id="Password" name="Password" required="True" type="password" value=""></label></section>
      </fieldset>
      <footer><button type="submit" class="btn btn-primary" id="btnLogar">ENTRAR</button></footer>
    </div>
  </form></div></div></div>
  <script>
  (function () {
    document.getElementById('login-form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!document.getElementById('Email').value || !document.getElementById('Password').value) return;
      // Senha recusada (simula reset de 22h com .env desatualizado).
      if (document.getElementById('Password').value === 'senha-recusada') {
        var box = document.querySelector('.validation-summary-valid');
        box.className = 'validation-summary-errors erroLogin';
        box.querySelector('li').style.display = '';
        box.querySelector('li').textContent = 'Usuário ou senha inválidos';
        return;
      }
      location.href = '/?logado=1#/Turma';
    });
  })();
  </script></body></html>`;
}

// Cada instância tem seu próprio memorial de notas (isolamento entre testes).
export function createMockServer(opts = {}) {
  ALUNOS = opts.alunos || ALUNOS_PADRAO;
  TURMAS = opts.turmas || TURMAS_PADRAO;
  const savedGrades = new Map();
  const publicados = new Map();
  const views = {
    '#/login': loginView(),
    '#/Dashboard': dashboardView(),
    '#/Turma': turmasView(),
  };
  for (const t of TURMAS) views[`#/Turma/Details/${t.id}`] = detalhesView(t);
  const html = shell(views);

  return http.createServer((req, res) => {
    // '//' (portalUrl com barra final + '/#/Turma') é inválido como URL relativa.
    const url = new URL(req.url.replace(/^\/{2,}/, '/'), `http://${HOST}`);
    const json = (value, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(value));
    };
    if (url.pathname === '/api/mock/salvar' && req.method === 'POST') {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          savedGrades.set(payload.eval, payload);
          json({ ok: true });
        } catch { json({ ok: false, error: 'JSON inválido' }, 400); }
      });
      return;
    }
    if (url.pathname === '/api/mock/consultar') return json({ ok: true, saved: Object.fromEntries(savedGrades) });
    if (url.pathname === '/api/mock/publicar-consultar') return json({ ok: true, publicado: publicados });
    if (url.pathname === '/api/mock/publicar' && req.method === 'POST') {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          publicados.set(payload.eval, payload);
          json({ ok: true });
        } catch { json({ ok: false, error: 'JSON inválido' }, 400); }
      });
      return;
    }
    if (url.pathname === '/Account/Login') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(accountLoginView());
    }
    if (url.pathname === '/api/mock/reset' && req.method === 'POST') {
      savedGrades.clear();
      return json({ ok: true });
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(html);
  });
}

export function startMock({ port = 0, ...opts } = {}) {
  return new Promise((resolve, reject) => {
    const server = createMockServer(opts);
    server.once('error', reject);
    server.listen(port, HOST, () => resolve({
      url: `http://${HOST}:${server.address().port}/`,
      close: () => new Promise(done => server.close(() => done())),
      server,
    }));
  });
}

// Execução direta: node test-support/mock-cnabox.js
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = Number(process.env.MOCK_PORT || DEFAULT_PORT);
  startMock({ port }).then(({ url }) => {
    console.log(`Mock CNA Box em ${url} (Ctrl+C encerra)`);
  }).catch(err => { console.error(err.message); process.exitCode = 1; });
}
