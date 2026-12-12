// ============================================================
// box-corrector — Painel Local (servidor HTTP + API REST)
//
// Mesmo modelo do kptalessons: bind 127.0.0.1, token aleatório por
// execução, CSP estrita (sem inline), Cache-Control no-store.
// Zero dependência de IA externa. O adapter é injetável: na Rodada
// 2B recebe o lib/cnabox.js real; nos testes, um mock.
// ============================================================
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseGradeList, formatGradeBR, findStudentGrade } from './notas.js';
import { assertNotRandomFill, isSummativeEvaluation } from './guard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 2 * 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.setEncoding('utf8');
    req.on('data', chunk => {
      size += Buffer.byteLength(chunk, 'utf8');
      if (size > MAX_BODY) { reject(new Error('corpo acima do limite de 2 MB.')); req.destroy(); return; }
      body += chunk;
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

// Contrato do relatório de pendências:
// [Código da Turma] -> [Avaliação] -> [Nome do Aluno] — [Motivo]
export function formatReport(report) {
  const lines = [];
  for (const cls of report.classes) {
    lines.push(`Turma ${cls.code}${cls.name ? ' (' + cls.name + ')' : ''}`);
    lines.push(`  - Lançadas automaticamente: ${cls.autoFilled}`);
    lines.push(`  - Já Realizado (puladas): ${cls.skipped}`);
    lines.push(`  - Preenchimento Manual (puladas): ${cls.manual}`);
    lines.push(`  - Preenchidas por lista colada: ${cls.fromList}`);
    for (const p of cls.pending) {
      lines.push(`  - [${cls.code}] -> [${p.evaluation}] -> [${p.student}] — ${p.reason}`);
    }
    for (const linha of (cls.auditLines || [])) {
      const [av, aluno, antes, depois, sit] = linha.split('\t');
      lines.push(`  - AUDITORIA: ${cls.code} | ${av} | ${aluno} | ${antes} -> ${depois} | ${sit}`);
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

export function newClassReport(code, name = '') {
  return { code, name, autoFilled: 0, skipped: 0, manual: 0, fromList: 0, pending: [] };
}

// Adapter padrão: a automação real (Playwright) chega na Rodada 2B.
const defaultAdapter = {
  async scan() { throw new Error('Varredura real do portal chega na Rodada 2B (lib/cnabox.js).'); },
  async execute() { throw new Error('Execução real no portal chega na Rodada 2B (lib/cnabox.js).'); },
};

export function createPanel({ adapter = defaultAdapter } = {}) {
  const token = crypto.randomBytes(18).toString('hex');
  const base = '/' + token;

  const state = {
    status: 'idle', // idle | scanning | running | done | error
    error: null,
    dryRun: String(process.env.DRY_RUN ?? 'true') === 'true', // exibido na barra de título
    classes: [],    // [{ code, name, situacao?, students? }]
    selected: {},   // { [code]: { continuous, lessonMin, lessonMax, summative: {}, publish } }
    report: null,   // relatório consolidado da última execução
  };

  function json(res, status, value) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(JSON.stringify(value));
  }

  function sendFile(res, file, type) {
    res.writeHead(200, {
      'Content-Type': type + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self';",
      'Referrer-Policy': 'no-referrer',
    });
    fs.createReadStream(file).pipe(res);
  }

  // Valida a configuração de UMA turma. Provas jamais recebem modo aleatório.
  // Faixa de lições em formato brasileiro ("7,00") é convertida e validada aqui.
  function validateClassConfig(code, cfg) {
    if (!String(code || '').trim()) throw new Error('código de turma ausente');
    // Faixa de lições só importa se a turma usa Lições de Consolidação.
    if (cfg.lessons !== false) {
      const min = Number(String(cfg.lessonMin ?? '').replace(',', '.'));
      const max = Number(String(cfg.lessonMax ?? '').replace(',', '.'));
      if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || min > max || max > 10) {
        throw new Error(`[${code}] faixa de Lições de Consolidação inválida: exige 0 <= min <= max <= 10`);
      }
      cfg.lessonMin = min; // valores numéricos limpos para randomLessonGrade
      cfg.lessonMax = max;
    }
    // Publicar é crítico: só booleano true ativa (nunca truthy acidental).
    cfg.publish = cfg.publish === true;
    for (const [evaluation, mode] of Object.entries(cfg.summative || {})) {
      // null e array são 'object': exigir 'manual' ou { list: 'texto' } real.
      const isListObj = mode !== null && typeof mode === 'object' &&
        !Array.isArray(mode) && typeof mode.list === 'string';
      if (mode !== 'manual' && !isListObj) {
        // Prova somativa com modo automático é BLOQUEIO, não só erro de formato.
        if (isSummativeEvaluation(evaluation)) assertNotRandomFill(evaluation);
        throw new Error(`[${code}] modo inválido para "${evaluation}": só Manual ou Colar Lista`);
      }
    }
  }

  async function handle(req, res) {
    let pathname;
    try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; }
    catch { res.writeHead(400); res.end('Bad request'); return; }
    if (!(pathname === base || pathname.startsWith(base + '/'))) {
      res.writeHead(404); res.end('Not found'); return;
    }

    if (req.method === 'GET' && (pathname === base || pathname === base + '/')) {
      return sendFile(res, path.join(__dirname, '..', 'ui', 'painel.html'), 'text/html');
    }
    if (req.method === 'GET' && pathname === base + '/painel.css') {
      return sendFile(res, path.join(__dirname, '..', 'ui', 'painel.css'), 'text/css');
    }
    if (req.method === 'GET' && pathname === base + '/painel.js') {
      return sendFile(res, path.join(__dirname, '..', 'ui', 'painel.js'), 'text/javascript');
    }

    if (req.method === 'GET' && pathname === base + '/api/state') {
      return json(res, 200, state);
    }

    if (req.method === 'POST' && pathname === base + '/api/scan') {
      // Trava contra duplo clique durante varredura/execução.
      if (state.status === 'scanning' || state.status === 'running') {
        res.writeHead(409, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: 'varredura/execução já em andamento' }));
        return;
      }
      try {
        state.status = 'scanning';
        state.classes = await adapter.scan();
        // Pendências reais por turma, lidas no scan (accordions, sem modais).
        if (typeof adapter.detalhes === 'function') {
          for (const cls of state.classes) {
            try {
              const d = await adapter.detalhes(cls.code);
              cls.avaliacoes = d?.avaliacoes || [];
            } catch { cls.avaliacoes = []; } // best-effort: nunca trava o scan
          }
        }
        for (const cls of state.classes) {
          state.selected[cls.code] ??= {
            continuous: true,
            lessonMin: '7,00',
            lessonMax: '10,00',
            summative: {}, // { 'Teste Oral Mid': 'manual' | { list: 'texto' } }
            publish: false, // Publicar: opt-in, nunca padrão
          };
        }
        state.status = 'idle';
        return json(res, 200, { ok: true, classes: state.classes });
      } catch (e) {
        state.status = 'error'; state.error = e.message;
        return json(res, 500, { ok: false, error: e.message });
      }
    }

    if (req.method === 'POST' && pathname === base + '/api/preview-list') {
      try {
        const { text, max, students } = JSON.parse(await readBody(req));
        const maxAllowed = Number(String(max ?? '').replace(',', '.'));
        if (!Number.isFinite(maxAllowed) || maxAllowed <= 0)
          return json(res, 400, { ok: false, error: 'teto inválido' });
        const { entries, errors } = parseGradeList(text);
        // Prévia por linha: ACIMA DO TETO bloqueia; MATCH/AMBIGUOUS/MISSING
        // são informativos (a execução pula com segurança e registra pendência).
        const roster = Array.isArray(students) ? students : null;
        const formatted = entries.map(e => {
          const grade = formatGradeBR(e.grade, maxAllowed);
          if (grade === null) return { name: e.name, status: 'ACIMA DO TETO' };
          if (!roster) return { name: e.name, grade, status: 'OK', matched: null };
          const res = findStudentGrade(e.name, roster.map(n => ({ name: n, grade: e.grade })));
          return {
            name: e.name, grade, status: res.status,
            matched: res.student?.name ?? null, // nome oficial do aluno, para vincular a linha
          };
        });
        return json(res, 200, { ok: true, entries: formatted, errors });
      } catch (e) {
        return json(res, 400, { ok: false, error: e.message });
      }
    }

    if (req.method === 'POST' && pathname === base + '/api/run') {
      // Trava contra duplo clique: nunca duas automações simultâneas.
      if (state.status === 'running') {
        res.writeHead(409, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, error: 'execução já em andamento' }));
        return;
      }
      try {
        let classes;
        try { ({ classes } = JSON.parse(await readBody(req))); }
        catch { return json(res, 400, { ok: false, error: 'corpo JSON inválido' }); }
        const codes = Object.keys(classes || {});
        if (!codes.length) return json(res, 400, { ok: false, error: 'nenhuma turma selecionada' });
        // Modo INDEPENDENTE "Apenas Publicar": nenhuma nota é aberta/alterada.
        // Normalizado no servidor ANTES da validação (defesa em profundidade).
        const preparadas = {};
        for (const code of codes) {
          const cfg = { ...classes[code] };
          if (cfg.mode === 'publicar') {
            Object.assign(cfg, {
              continuous: false, lessons: false, lessonMin: '7,00', lessonMax: '10,00',
              summative: {}, publish: true,
            });
          }
          preparadas[code] = cfg;
        }
        // Validação (entrada do usuário) => 400, ANTES de mudar o status.
        try {
          for (const code of codes) validateClassConfig(code, preparadas[code]);
        } catch (e) {
          return json(res, 400, { ok: false, error: e.message });
        }
        state.status = 'running';
        const report = { classes: [], finishedAt: new Date().toISOString() };
        for (const code of codes) {
          const cls = newClassReport(code, state.classes.find(c => c.code === code)?.name ?? '');
          const result = await adapter.execute(code, preparadas[code], cls);
          report.classes.push(result ?? cls);
        }
        report.text = formatReport(report);
        state.report = report;
        state.status = 'done';
        return json(res, 200, { ok: true, report });
      } catch (e) {
        state.status = 'error'; state.error = e.message;
        return json(res, 500, { ok: false, error: e.message });
      }
    }

    res.writeHead(404); res.end('Not found');
  }

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      Promise.resolve(handle(req, res)).catch(err => {
        if (!res.headersSent) json(res, 500, { ok: false, error: err.message || 'Erro interno.' });
        else res.destroy();
      });
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      const port = server.address().port;
      resolve({
        url: 'http://127.0.0.1:' + port + base + '/',
        state,
        close: () => new Promise(done => server.close(() => done())),
      });
    });
  });
}
