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

  // --- Cartões por turma (estado isolado por data-class-code) ---------
  const tpl = $('#tpl-cartao-turma');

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

    const previewLista = (wrap) => {
      const ta = wrap.querySelector('textarea[name="lista"]');
      const prev = wrap.querySelector('.preview-lista');
      let reqId = 0;
      ta.dataset.valid = 'false'; // só envia com validação verde
      ta.addEventListener('input', async () => {
        const id = ++reqId; // resposta antiga não sobrescreve digitação nova
        const max = wrap.dataset.eval === 'Teste Oral Mid' ? '10' : '20';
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
  $('#btn-scan').addEventListener('click', async () => {
    setStatus('Escaneando turmas…');
    $('#btn-scan').disabled = true;
    const r = await api('api/scan', {});
    $('#btn-scan').disabled = false;
    if (!r.ok) return setStatus('Erro: ' + r.error, 'erro');
    const ul = $('#lista-turmas');
    ul.innerHTML = '';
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
        $('#config-turmas').hidden = !ul.querySelector('input:checked');
        $('#btn-run').disabled = !ul.querySelector('input:checked');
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
      ul.append(li);
      container.append(card);
    }
    $('#turmas').hidden = false;
    $('#config-turmas').hidden = false;
    setStatus(`${r.classes.length} turma(s) escaneada(s).`, 'ok');
  });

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
    }
    setStatus('Executando…');
    $('#btn-run').disabled = true;
    const r = await api('api/run', { classes: payload });
    $('#btn-run').disabled = false;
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
