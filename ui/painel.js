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

  // --- Cartões por turma (estado isolado por data-class-code) ---------
  const tpl = $('#tpl-cartao-turma');

  function montarCartao(cls) {
    const node = tpl.content.cloneNode(true);
    const card = node.querySelector('.cartao-turma');
    card.dataset.classCode = cls.code;
    card.querySelector('.titulo-turma').textContent =
      cls.code + (cls.name ? ' — ' + cls.name : '');

    const previewLista = (wrap) => {
      const ta = wrap.querySelector('textarea[name="lista"]');
      const prev = wrap.querySelector('.preview-lista');
      ta.addEventListener('input', async () => {
        const code = wrap.closest('.cartao-turma').dataset.classCode;
        // Teto da prova: 10 para Oral Mid, 20 para as demais somativas.
        const max = wrap.dataset.eval === 'Teste Oral Mid' ? '10' : '20';
        const r = await api('api/preview-list', { text: ta.value, max });
        if (!r.ok) { prev.textContent = r.error; prev.classList.add('erro'); return; }
        const nOk = r.entries.filter(e => e.grade).length;
        const nErr = r.entries.filter(e => e.error).length + r.errors.length;
        prev.textContent = `${nOk} linha(s) reconhecida(s)` +
          (nErr ? ` — ${nErr} com problema (não serão preenchidas)` : '');
        prev.classList.toggle('erro', nErr > 0);
        ta.dataset.valid = String(nErr === 0);
      });
    };

    card.querySelectorAll('.somativa').forEach(wrap => {
      const sel = wrap.querySelector('select[name="modo"]');
      const ta = wrap.querySelector('textarea[name="lista"]');
      sel.addEventListener('change', () => { ta.hidden = sel.value !== 'list'; });
      previewLista(wrap);
    });

    return node;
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
      cb.addEventListener('change', () => {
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
      ul.append(li);
      container.append(montarCartao(cls));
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
      const card = document.querySelector(`[data-class-code="${code}"]`);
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
