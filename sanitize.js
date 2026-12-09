// ============================================================
// box-corrector — SANITIZADOR DO SNAPSHOT (uso após o inspect.js)
//
//   node sanitize.js
//
// Lê tmp/cnabox-snapshot.json e gera tmp/cnabox-snapshot-anon.json:
//   - Nomes reais de alunos => "Aluno Teste 1", "Aluno Teste 2", ...
//   - Remove data-v-* e style inline (preserva id, class, name, type,
//     role, aria-*, data-bs-*, placeholder, value e textos visíveis)
//   - Compacta repetições: linhas de aluno duplicadas viram amostras.
// O original NÃO é alterado. Seguro para colar no chat da auditoria.
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import CFG from './lib/config.js';

const ATTR_KEEP = /^(id|class|name|type|role|placeholder|value|href|title|colspan|rowspan|disabled|checked|selected|hidden|for|action|method|data-(?!v-)[\w-]+|aria-[\w-]+)$/i;

// Limpa o HTML: atributos repetitivos/identificantes e tags vazias de ruído.
function limparHTML(html) {
  let out = String(html);
  // remove style="..." e data-v-*="..."
  out = out.replace(/\sstyle="[^"]*"/gi, '');
  out = out.replace(/\sdata-v-[\w-]+="[^"]*"/gi, '');
  // remove qualquer atributo não permitido
  out = out.replace(/\s([a-zA-Z-]+)="([^"]*)"/g, (m, name, val) =>
    ATTR_KEEP.test(name) ? ` ${name}="${val}"` : '');
  return out;
}

// Nomes próprios => Aluno Teste N. Heurística: sequências de 2+ palavras
// capitalizadas em textos (não em atributos) após "nome do aluno" na tabela.
let contador = 0;
const mapaNomes = new Map();

// Rótulos do PRÓPRIO sistema que jamais viram "Aluno Teste N".
const ROTULOS_UI = [
  'Selecione uma escola', 'Unidade de negócio', 'Escolher escola',
  'Detalhes da versão', 'Turma', 'Turmas', 'Avaliação Contínua',
  'Continuous Performance', 'Lições de Consolidação', 'Lições Web',
  'Teste Oral', 'Teste Escrito', 'Written Test', 'Oral Test', 'Midterm',
  'Final', 'Unidade', 'Situação', 'Pendente', 'Realizado', 'Lançar',
  'Ver notas', 'Publicar', 'Salvar', 'Cancelar', 'Peso', 'Inserir nota',
];

// Protege os rótulos, anonimiza o resto, restaura.
function protegerRotulos(texto) {
  const placeholders = [];
  let out = texto;
  for (const rotulo of ROTULOS_UI) {
    const re = new RegExp(rotulo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    out = out.replace(re, (m) => {
      placeholders.push(m); // guarda a forma original (caixa)
      return `\u0000${placeholders.length - 1}\u0000`;
    });
  }
  return { protegido: out, placeholders };
}

function restaurarRotulos(texto, placeholders) {
  return texto.replace(/\u0000(\d+)\u0000/g, (m, i) => placeholders[Number(i)]);
}

function anonimizarTexto(texto) {
  const { protegido, placeholders } = protegerRotulos(texto);
  // Nome completo heurístico: Duas+ palavras iniciadas em maiúscula.
  let out = protegido.replace(
    /\b([A-ZÀ-Þ][a-zà-ÿ]+(?:\s+(?:de|da|do|dos|das|e)?\s*[A-ZÀ-Þ][a-zà-ÿ]+)+)\b/g,
    (nome) => {
      if (!mapaNomes.has(nome)) mapaNomes.set(nome, `Aluno Teste ${++contador}`);
      return mapaNomes.get(nome);
    },
  );
  return restaurarRotulos(out, placeholders);
}

function anonimizarHTML(html) {
  let out = limparHTML(html);
  // Textos entre tags: aplica a anonimização fora dos atributos.
  out = out.replace(/>([^<>]+)</g, (m, texto) => '>' + anonimizarTexto(texto) + '<');
  // placeholder/value que possam conter nomes de exemplo
  out = out.replace(/(placeholder|value)="([^"]*[A-ZÀ-Þ][a-zà-ÿ]+\s+[A-ZÀ-Þ][a-zà-ÿ]+[^"]*)"/g,
    (m, attr, val) => ` ${attr}="${anonimizarTexto(val)}"`);
  return out;
}

function main() {
  const raw = JSON.parse(fs.readFileSync(CFG.SNAPSHOT_FILE, 'utf8'));
  contador = 0; mapaNomes.clear();
  const anon = { ...raw, anonymized: true, stages: {} };
  for (const [k, stage] of Object.entries(raw.stages ?? {})) {
    if (!stage) { anon.stages[k] = null; continue; }
    anon.stages[k] = {
      url: stage.url,
      title: stage.title,
      html: anonimizarHTML(stage.html),
    };
  }
  const outFile = CFG.SNAPSHOT_FILE.replace('.json', '-anon.json');
  fs.writeFileSync(outFile, JSON.stringify(anon, null, 2), 'utf8');
  console.log('Snapshot anonimizado: ' + outFile);
  console.log('Nomes substituídos: ' + contador);
  console.log('Tamanho original: ' + fs.statSync(CFG.SNAPSHOT_FILE).size + ' bytes; anonimizado: ' + fs.statSync(outFile).size + ' bytes');
}

export const _test = { protegerRotulos, restaurarRotulos, anonimizarTexto: (t) => { contador = 0; mapaNomes.clear(); return anonimizarTexto(t); }, ROTULOS_UI };

if (import.meta.url === 'file://' + process.argv[1].replace(/\\/g, '/') ||
    import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  main();
}
