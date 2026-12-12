// box-corrector — Painel Local (sem JavaScript inline; CSP estrita)
(() => {
  const $ = (sel) => document.querySelector(sel);
  const statusEl = $('#status');

  const setStatus = (msg, kind = '') => {
    statusEl.textContent = msg;
    statusEl.className = kind;
  };

  const api = async (path, body) => {
    const res = await fetch(path, body ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    } : undefined);
    return res.json();
  };

  // Barra de título: indicador do modo (SIMULAÇÃO SEGURA vs EXECUÇÃO REAL).
  (async () => {
    try {
      const st = await api('api/state');
      const modo = $('#modo-simulacao');
      modo.textContent = st.dryRun
        ? 'SIMULAÇÃO SEGURA — DRY_RUN=true'
        : 'EXECUÇÃO REAL — DRY_RUN=false';
      modo.classList.add(st.dryRun ? 'modo-seguro' : 'modo-real');
    } catch { /* modo fica em branco se /api/state falhar */ }
  })();

  // --- Fluxo guiado (auditoria 11/12) ---------------------------------
  const plano = () => document.querySelector('input[name="plano"]:checked')?.value || 'licoes';
  const comProva = () => plano() !== 'licoes';
  let gradeNomes = [];
  const classesCache = new Map(); // código -> turma com avaliações reais do scan

  function setStatusLinha(tr, texto) {
    const badge = tr.querySelector('.badge');
    badge.textContent = texto;
    badge.className = 'badge status-' + texto.toLowerCase().replace(/\s+/g, '-');
  }

  function verificarGrade() {
    const aviso = $('#grade-aviso');
    if (!comProva()) { aviso.textContent = ''; return true; }
    const linhas = [...$('#grade-lista').querySelectorAll('tr[data-nome]')];
    if (!linhas.length) {
      aviso.textContent = 'Cole a lista ou vincule os alunos para liberar a execução.';
      return false;
    }
    for (const tr of linhas) {
      const nota = tr.querySelector('input.nota').value.trim();
      const faltou = tr.querySelector('input.faltou').checked;
      const status = tr.querySelector('.badge').textContent;
      const valor = Number(nota.replace(',', '.'));
      if (status !== 'OK' || (!faltou && (!nota || !(valor >= 0 && valor <= 20)))) {
        aviso.textContent = 'Tudo verde ou não começa: resolva AMBÍGUO/PENDENTE, notas acima do teto e alunos sem nota ou sem "Faltou".';
        return false;
      }
    }
    aviso.textContent = `${linhas.length} aluno(s) pronto(s).`;
    return true;
  }

  function atualizarRun() {
    const haTurma = !!$('#lista-turmas').querySelector('input:checked');
    $('#btn-run').disabled = !haTurma || !verificarGrade();
  }

  function garantirLinha(nome) {
    const lista = $('#grade-lista');
    let tabela = lista.querySelector('.grade-tabela');
    if (!tabela) {
      tabela = document.createElement('table');
      tabela.className = 'grade-tabela';
      lista.append(tabela);
    }
    let tr = [...tabela.querySelectorAll('tr[data-nome]')].find(l => l.dataset.nome === nome);
    if (tr) return tr;
    if (!gradeNomes.includes(nome)) gradeNomes.push(nome);
    tr = document.createElement('tr');
    tr.dataset.nome = nome;
    const tdNome = document.createElement('td'); tdNome.textContent = nome;
    const tdNota = document.createElement('td');
    const inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'nota'; inp.size = 6;
    tdNota.append(inp);
    const tdFaltou = document.createElement('td');
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.className = 'faltou';
    const lbl = document.createElement('label'); lbl.append(cb, document.createTextNode(' Faltou'));
    tdFaltou.append(lbl);
    const tdStatus = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = 'badge status-pendente'; badge.textContent = 'PENDENTE';
    tdStatus.append(badge);
    const tdVinc = document.createElement('td');
    const sel = document.createElement('select');
    sel.className = 'vincular'; sel.hidden = true;
    const vazio = document.createElement('option'); vazio.value = ''; vazio.textContent = 'Vincular a:';
    sel.append(vazio);
    for (const n of gradeNomes) {
      const op = document.createElement('option'); op.value = n; op.textContent = n; sel.append(op);
    }
    sel.addEventListener('change', () => {
      if (!sel.value) return;
      // Se o aluno já tem linha, reaproveita-a (não duplica) e transporta a nota.
      const existente = [...tabela.querySelectorAll('tr[data-nome]')]
        .find(l => l !== tr && l.dataset.nome === sel.value);
      if (existente) {
        const nota = tr.querySelector('input.nota').value.trim();
        if (nota) {
          existente.querySelector('input.nota').value = nota;
          setStatusLinha(existente, 'OK');
        }
        tr.remove();
      } else {
        tr.dataset.nome = sel.value;
        tdNome.textContent = sel.value;
        setStatusLinha(tr, 'OK');
      }
      atualizarRun();
    });
    tdVinc.append(sel);
    inp.addEventListener('input', () => {
      setStatusLinha(tr, inp.value.trim() ? 'OK' : 'PENDENTE');
      atualizarRun();
    });
    cb.addEventListener('change', () => {
      inp.disabled = cb.checked;
      setStatusLinha(tr, cb.checked ? 'OK' : (inp.value.trim() ? 'OK' : 'PENDENTE'));
      atualizarRun();
    });
    tr.append(tdNome, tdNota, tdFaltou, tdStatus, tdVinc);
    tabela.append(tr);
    return tr;
  }

  function montarGrade(classes) {
    const lista = $('#grade-lista');
    lista.textContent = '';
    gradeNomes = [...new Set(classes.flatMap(c => (c.students || [])))];
    for (const nome of gradeNomes) garantirLinha(nome);
    $('#grade-oficial').hidden = !comProva();
    atualizarRun();
  }

  for (const radio of document.querySelectorAll('input[name="plano"]')) {
    radio.addEventListener('change', () => {
      $('#grade-oficial').hidden = !comProva();
      atualizarRun();
    });
  }

  $('#grade-colar').addEventListener('input', async () => {
    if (!comProva()) return;
    const texto = $('#grade-colar').value;
    const r = await api('api/preview-list', { text: texto, max: '20', students: gradeNomes });
    if (!r.ok) return;
    for (const e of r.entries) {
      // MATCH vincula ao aluno OFICIAL da turma (não cria linha duplicada).
      const tr = garantirLinha(e.matched || e.name);
      const sel = tr.querySelector('select.vincular');
      if (e.status === 'MATCH' && e.grade) {
        tr.querySelector('input.nota').value = e.grade;
        setStatusLinha(tr, 'OK');
      } else {
        setStatusLinha(tr, e.status === 'ACIMA DO TETO' ? 'ACIMA DO TETO' : e.status);
        sel.hidden = false;
      }
    }
    atualizarRun();
  });

  // --- Cartões por turma (estado isolado por data-class-code) ---------
  const tpl = $('#tpl-cartao-turma');

  function sincronizarGuiado() {
    const ul = $('#lista-turmas');
    const selecionadas = [...ul.querySelectorAll('input:checked')].map(cb => cb.dataset.code);
    const cards = selecionadas.map(code => [...document.querySelectorAll('.cartao-turma')]
      .find(e => e.dataset.classCode === code)).filter(Boolean);
    const comProva = selecionadas.some(code => (classesCache.get(code)?.avaliacoes || [])
      .some(a => /pendente/i.test(a.situacao) && /oral|escrit|written|teste/i.test(a.descricao)));
    const soPublicar = cards.some(c =>
      c.querySelector('input[name="modo-execucao"][value="publicar"]')?.checked);
    $('#config-turmas').hidden = !selecionadas.length;
    $('#guiado').hidden = !selecionadas.length || !comProva || soPublicar;
    $('#step-2').className = selecionadas.length ? 'concluido' : 'ativo';
    $('#step-3').className = $('#guiado').hidden ? '' : 'ativo';
    document.querySelectorAll('.cartao-turma').forEach(c =>
      c.classList.toggle('selecionada', selecionadas.includes(c.dataset.classCode)));
    atualizarRun();
  }

  // Modo "Apenas Publicar": esconde TODOS os controles de lançamento.
  function aplicarControles(card) {
    const soPublicar = card.querySelector('input[name="modo-execucao"][value="publicar"]')?.checked;
    for (const [sel, flag] of [['.acao-continua', 'temContinua'], ['.acao-licoes', 'temLicoes'], ['.somativas', 'temSomativas']]) {
      const el = card.querySelector(sel);
      if (el) el.hidden = !!soPublicar || card.dataset[flag] !== '1';
    }
  }

  function montarCartao(cls, checked) {
    const node = tpl.content.cloneNode(true);
    const card = node.querySelector('.cartao-turma');
    card.dataset.classCode = cls.code;
    card.dataset.students = JSON.stringify(cls.students ?? []);
    card.hidden = !checked; // cartão só aparece com a turma marcada
    card.querySelector('.titulo-turma').textContent =
      cls.code + (cls.name ? ' — ' + cls.name : '');
    if (cls.situacao) {
      const badge = document.createElement('span');
      badge.className = 'badge situacao-turma';
      badge.textContent = cls.situacao;
      card.querySelector('.titulo-turma').append(badge);
    }

    // Etapa 1/3: pendências REAIS lidas no scan, antes de qualquer formulário.
    const avs = cls.avaliacoes || [];
    if (avs.length) {
      const det = document.createElement('ul');
      det.className = 'avaliacao-lista';
      for (const a of avs) {
        const item = document.createElement('li');
        const txt = document.createElement('span');
        txt.textContent = a.descricao + (a.tipo ? ' — ' + a.tipo : '');
        if (a.peso && /escrito|written/i.test(a.descricao)) {
          const wrap = [...card.querySelectorAll('.somativa')]
            .find(w => /escrito/i.test(w.dataset.eval));
          if (wrap) wrap.dataset.max = String(a.peso); // Fly/CJ1: teto real 40
        }
        const badge = document.createElement('span');
        badge.className = 'badge situacao-avaliacao';
        badge.textContent = a.situacao || '—';
        item.append(txt, badge);
        det.append(item);
      }
      card.querySelector('.titulo-turma').after(det);
      const pend = avs.filter(a => /pendente/i.test(a.situacao) && !a.weblesson);
      const prontas = avs.filter(a => /realizado/i.test(a.situacao));
      const sincronizadas = avs.filter(a => /sincronizado/i.test(a.situacao));
      const pilulas = document.createElement('div');
      pilulas.className = 'pilulas';
      for (const [texto, cls] of [
        [`${pend.length} Pendentes`, 'pendentes'],
        [`${prontas.length} Prontas p/ Publicar`, 'publicar'],
        [`${sincronizadas.length} Sincronizadas`, 'sincronizado'],
      ]) {
        const p = document.createElement('span');
        p.className = 'pilula ' + cls;
        p.textContent = texto;
        pilulas.append(p);
      }
      det.after(pilulas);
      const livro = document.createElement('span');
      livro.className = 'badge';
      livro.textContent = avs.some(a => /portfólio|portfolio/i.test(a.tipo))
        ? 'Livro Fly / CJ1'
        : /teen/i.test(cls.name || '') ? 'Teen' : 'Adulto Tradicional';
      card.querySelector('.titulo-turma').after(livro);
      card.querySelector('.modo-publicar').hidden =
        !avs.some(a => /realizado/i.test(a.situacao));
      if (!pend.length) {
        const aviso = document.createElement('p');
        aviso.className = 'aviso';
        aviso.textContent = 'Nenhuma avaliação pendente nesta turma — use "Apenas Publicar Notas Já Lançadas".';
        det.after(aviso);
      }
      const texto = pend.map(a => (a.tipo + ' ' + a.descricao).toLowerCase()).join(' | ');
      card.dataset.temContinua = String(/continu|production|project/.test(texto));
      card.dataset.temLicoes = String(/consolid|liç|lic|portfólio|portfolio/.test(texto));
      card.dataset.temSomativas = String(/oral|escrit|written/.test(texto));
      aplicarControles(card);
      card.querySelectorAll('input[name="modo-execucao"]').forEach(radio =>
        radio.addEventListener('change', () => {
          aplicarControles(card);
          sincronizarGuiado();
        }));
      card.querySelectorAll('.somativa').forEach(wrap => {
        const alvo = wrap.dataset.eval.toLowerCase();
        const oral = alvo.includes('oral');
        const escrito = alvo.includes('escrito') || alvo.includes('written');
        const fase = alvo.includes('mid') ? 'mid' : alvo.includes('final') ? 'final' : '';
        wrap.hidden = !pend.some(a => {
          const d = (a.descricao || '').toLowerCase();
          return ((oral && d.includes('oral')) ||
            (escrito && (d.includes('escrito') || d.includes('written')))) &&
            (!fase || d.includes(fase));
        });
      });
    }

    const previewLista = (wrap) => {
      const ta = wrap.querySelector('textarea[name="lista"]');
      const prev = wrap.querySelector('.preview-lista');
      let reqId = 0;
      ta.dataset.valid = 'false'; // só envia com validação verde
      ta.addEventListener('input', async () => {
        const id = ++reqId; // resposta antiga não sobrescreve digitação nova
        const max = wrap.dataset.max || (wrap.dataset.eval === 'Teste Oral Mid' ? '10' : '20');
        const students = JSON.parse(card.dataset.students);
        const r = await api('api/preview-list', { text: ta.value, max, students });
        if (id !== reqId) return;
        prev.textContent = '';
        if (!r.ok) { prev.textContent = r.error; prev.classList.add('erro'); ta.dataset.valid = 'false'; return; }
        // Tabela por linha: nome | nota | status (MATCH/ACIMA DO TETO/AMBIGUOUS/MISSING/OK).
        const tabela = document.createElement('table');
        tabela.className = 'preview-tabela';
        for (const e of r.entries) {
          const tr = document.createElement('tr');
          const tdN = document.createElement('td');
          tdN.textContent = e.name;
          const tdG = document.createElement('td');
          tdG.textContent = e.grade ?? '—';
          const tdS = document.createElement('td');
          const badge = document.createElement('span');
          badge.className = 'badge status-' + e.status.toLowerCase().replace(/\s+/g, '-');
          badge.textContent = e.status;
          tdS.append(badge);
          tr.append(tdN, tdG, tdS);
          tabela.append(tr);
        }
        for (const erro of r.errors) {
          const tr = document.createElement('tr');
          const td = document.createElement('td');
          td.colSpan = 3;
          td.textContent = erro;
          tr.append(td);
          tabela.append(tr);
        }
        prev.append(tabela);
        // Só nota acima do teto (ou linha ilegível) impede o envio;
        // AMBIGUOUS/MISSING são pulados com segurança na execução.
        const problemas = r.entries.filter(e => e.status === 'ACIMA DO TETO').length + r.errors.length;
        prev.classList.toggle('erro', problemas > 0);
        ta.dataset.valid = String(problemas === 0);
      });
    };

    card.querySelectorAll('.somativa').forEach(wrap => {
      const sel = wrap.querySelector('select[name="modo"]');
      const ta = wrap.querySelector('textarea[name="lista"]');
      sel.addEventListener('change', () => { ta.hidden = sel.value !== 'list'; });
      previewLista(wrap);
    });

    return card; // elemento (não o fragment): o listener do checkbox precisa dele
  }

  function lerConfiguracao(card) {
    const cfg = {
      mode: card.querySelector('input[name="modo-execucao"][value="publicar"]')?.checked ? 'publicar' : 'lancar',
      continuous: card.querySelector('input[name="continuous"]').checked,
      lessons: card.querySelector('input[name="lessons"]').checked,
      lessonMin: card.querySelector('input[name="lessonMin"]').value,
      lessonMax: card.querySelector('input[name="lessonMax"]').value,
      summative: {},
      publish: card.querySelector('input[name="publish"]').checked,
    };
    card.querySelectorAll('.somativa').forEach(wrap => {
      const modo = wrap.querySelector('select[name="modo"]').value;
      const ta = wrap.querySelector('textarea[name="lista"]');
      cfg.summative[wrap.dataset.eval] = modo === 'list' ? { list: ta.value } : 'manual';
    });
    return cfg;
  }

  // --- Fluxos ---------------------------------------------------------
  async function executarScan() {
    setStatus('Escaneando turmas…');
    $('#btn-scan').disabled = true;
    $('#progresso-texto').textContent = '1. Varredura automática do portal…';
    const r = await api('api/scan', {});
    $('#btn-scan').disabled = false;
    if (!r.ok) {
      $('#progresso-texto').textContent = 'Varredura falhou: ' + r.error;
      return setStatus('Erro: ' + r.error, 'erro');
    }
    const ul = $('#lista-turmas');
    ul.innerHTML = '';
    classesCache.clear();
    for (const cls of r.classes) classesCache.set(cls.code, cls);
    const container = $('#cartoes-turmas');
    container.innerHTML = '';
    for (const cls of r.classes) {
      const li = document.createElement('li');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.dataset.code = cls.code;
      const card = montarCartao(cls);
      cb.addEventListener('change', () => {
        // Cartão visível só com a turma marcada (evita preencher o errado).
        card.hidden = !cb.checked;
        sincronizarGuiado();
      });
      // Etapa 2: o card inteiro é clicável (realce Aero quando selecionado).
      card.addEventListener('click', ev => {
        if (ev.target.closest('input, button, select, textarea, label, a')) return;
        cb.click();
      });
      const span = document.createElement('span');
      span.className = 'codigo';
      span.textContent = cls.code;
      li.append(cb, span);
      if (cls.name) {
        const nome = document.createElement('span');
        nome.className = 'nome';
        nome.textContent = cls.name;
        li.append(nome);
      }
      if (cls.situacao) {
        const badge = document.createElement('span');
        badge.className = 'badge situacao-turma';
        badge.textContent = cls.situacao;
        li.append(badge);
      }
      // Etapa 1: cada turma já mostra suas avaliações reais e situações.
      if (cls.avaliacoes?.length) {
        const resumo = document.createElement('ul');
        resumo.className = 'avaliacao-resumo';
        for (const a of cls.avaliacoes) {
          const item = document.createElement('li');
          const nome = document.createElement('span');
          nome.textContent = a.descricao;
          const badge = document.createElement('span');
          badge.className = 'badge situacao-avaliacao';
          badge.textContent = a.situacao || '—';
          item.append(nome, badge);
          resumo.append(item);
        }
        li.append(resumo);
      }
      ul.append(li);
      container.append(card);
    }
    $('#turmas').hidden = false;
    $('#config-turmas').hidden = false;
    montarGrade(r.classes);
    // Etapa 3 (guiado) só aparece DEPOIS que o professor marcar uma turma
    // com prova pendente — ver listener do checkbox acima.
    $('#guiado').hidden = true;
    $('#step-1').className = 'concluido';
    $('#step-2').className = 'ativo';
    $('#progresso-texto').textContent = 'Varredura concluída: ' + r.classes.length + ' turma(s).';
    setStatus(`${r.classes.length} turma(s) escaneada(s).`, 'ok');
  }

  $('#btn-scan').addEventListener('click', executarScan);
  // Scan automático na abertura do painel.
  executarScan();

  $('#btn-run').addEventListener('click', async () => {
    const ul = $('#lista-turmas');
    const selecionadas = [...ul.querySelectorAll('input:checked')].map(cb => cb.dataset.code);
    const payload = {};
    for (const code of selecionadas) {
      // Busca sem interpolação em seletor CSS (código pode ter caracteres especiais).
      const card = [...document.querySelectorAll('.cartao-turma')]
        .find(el => el.dataset.classCode === code);
      // Prova com Colar Lista só envia com validação verde da textarea.
      for (const wrap of card.querySelectorAll('.somativa')) {
        const ta = wrap.querySelector('textarea[name="lista"]');
        if (wrap.querySelector('select[name="modo"]').value === 'list' && ta.dataset.valid !== 'true') {
          setStatus(`Turma ${code}: revise a lista de "${wrap.dataset.eval}" (vazia ou com linhas inválidas).`, 'erro');
          card.hidden = false;
          ta.focus();
          return;
        }
      }
      payload[code] = lerConfiguracao(card);
      // Grade oficial (quando há prova no plano) substitui as listas dos cartões.
      if (comProva()) {
        const linhas = [...$('#grade-lista').querySelectorAll('tr[data-nome]')];
        const lista = linhas
          .filter(tr => !tr.querySelector('input.faltou').checked)
          .map(tr => `${tr.dataset.nome} ${tr.querySelector('input.nota').value.trim()}`)
          .join('\n');
        if (plano() === 'oral' || plano() === 'ambas') {
          payload[code].summative['Oral Test Final'] = { list: lista };
        }
        if (plano() === 'escrito' || plano() === 'ambas') {
          payload[code].summative['Written Test Final'] = { list: lista };
        }
      }
    }
    // No modo "Apenas Publicar" nenhuma nota é conferida/preenchida.
    const soPublicar = selecionadas.length &&
      selecionadas.every(code => payload[code].mode === 'publicar');
    if (!soPublicar && !verificarGrade()) return;
    setStatus('Executando…');
    $('#btn-run').disabled = true;
    const r = await api('api/run', { classes: payload });
    atualizarRun();
    if (!r.ok) return setStatus('Erro: ' + r.error, 'erro');
    $('#relatorio').hidden = false;
    $('#relatorio-texto').textContent = r.report.text;
    setStatus('Concluído.', 'ok');
  });

  $('#btn-copiar').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('#relatorio-texto').textContent);
    setStatus('Relatório copiado.', 'ok');
  });
})();
