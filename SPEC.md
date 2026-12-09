# SPEC.md — Contrato técnico do `box-corrector`

Definido pela IA Auditora (Gemini). Fonte: conversa de auditoria
(https://gemini.google.com/app/eabb9e2011d965e1).

Ferramenta local em Node.js + Playwright + interface web local para
automatizar o lançamento de notas formativas no portal
`https://www.cnabox.com.br`, sob supervisão da IA Auditora.

## 1. Repositórios
- **Alvo (onde commitar):** `https://github.com/lrfsantos/box-corrector`
- **Irmão (referência de arquitetura):** `https://github.com/lrfsantos/kptalessons`
  (`lib/`, `ui/`, `tests/`, `AUDITORIA.md`, `.github/workflows/tests.yml`).
  Mesma organização modular, padrão ESM (`"type": "module"`), CSP estrita
  na UI (sem `<script>` inline) e suíte de testes com `node --test`.
  Não incluir `src-tauri/` neste momento.

## 2. Princípios éticos e escopo (zero IA externa)
Sem APIs externas de IA. Toda a lógica é determinística:

1. **Automação permitida apenas em atividades formativas:**
   - **Avaliação Contínua (`Mid`/`Final`):** se `Situação` = `Pendente`,
     abrir o lançamento, confirmar o teto `0 a 5` e preencher `5,00`
     para todos os alunos da turma.
   - **Lições de Consolidação (`Unidade 1` a `Unidade 8`):** para cada
     unidade com `Situação` = `Pendente`, confirmar o teto `0 a 10` e
     gerar notas aleatórias na faixa configurada (padrão `7,00`–`10,00`).
2. **Proibição absoluta de notas aleatórias em provas:**
   - **Teste Oral** (`Midterm` peso 10 / `Final` peso 20) e **Teste
     Escrito** (`Midterm` peso 20 / `Final` peso 20) jamais recebem
     notas aleatórias. Para cada turma o professor escolhe no painel
     entre **Preenchimento Manual** (robô ignora) ou **Colar Lista**
     (`Nome Nota`) em caixa exclusiva daquela avaliação.
3. **Bloqueio de `Lições Web`:** o accordion é sincronizado
   externamente e **nunca** deve ser aberto, clicado ou alterado.

## 3. Regras invioláveis de segurança (hard guards)
1. **Isolamento estrito por código de turma** (ex: `MAST1-0069`):
   estado e formulários do painel indexados pelo código único; dados
   de uma turma nunca vazam para outra.
2. **Idempotência pela coluna `Situação`:** ler o status antes de
   clicar no botão verde `Lançar`. Se `Realizado`, pular. Atuar só em
   `Pendente`.
3. **Validação dinâmica do teto:** ler obrigatoriamente o texto
   `Inserir nota de 0 a X` do modal. Nota `< 0` ou `> X` bloqueia o
   salvamento daquela avaliação e registra erro.
4. **Formatação brasileira:** toda nota usa **vírgula** com duas
   casas (`20,00`, `15,50`, `5,00`, `0,00`). Nunca ponto decimal.
5. **Matching seguro e relatório de pendências:** normalizar acentos,
   espaços e caixa ao cruzar nomes. Match parcial ambíguo (ex: dois
   "Lucas") ou aluno matriculado ausente da lista => campo vazio,
   salvar os demais e registrar
   `[Turma] -> [Avaliação] -> [Aluno sem nota]`.
6. **Publicação opt-in:** o botão `Publicar` fica **desmarcado por
   padrão** e só é clicado ao final da turma com checkbox explícito.

## 4. Ajustes da auditoria (pré-aprovação da Rodada 1)
1. **Edge nativo** em `lib/browser.js`/`inspect.js`: canal
   `channel: 'msedge'` (ou executável local), sem download de Chromium.
2. **Parser/matcher blindados:** capturar sempre o último bloco
   numérico válido no fim da linha (vírgula ou ponto; separadores
   espaço/tabulação/`-`/`:`). Linha sem número válido = erro de
   parsing, nunca `0,00`. `findStudentGrade`: busca parcial só retorna
   `MATCH` com exatamente 1 aluno compatível; `>= 2` => `AMBIGUOUS`.
3. **`inspect.js`:** instruir o professor, na Pausa 2, a expandir
   pelo menos dois accordions (ex.: Lições de Consolidação e Teste
   Escrito) e abrir um modal verde de `Lançar` antes do ENTER, para
   capturar em uma rodada accordions, colunas Situação/Peso, botão
   Lançar e o modal `Inserir nota de 0 a X`.

## 5. Escopo da Rodada 1
**Não inventar seletores CSS/XPath do cnabox.com.br e não escrever
ainda os cliques finais de salvamento.** Entregas:

1. Estrutura inicial: `package.json`, `.gitignore` (`tmp/`, `.env`),
   `.env.example`, `.github/workflows/tests.yml`, este `SPEC.md`,
   `AUDITORIA.md`, e módulos `lib/config.js`, `lib/browser.js`,
   `lib/session.js`, `lib/startup.js` adaptados ao cnabox.com.br.
2. Núcleo puro `lib/notas.js` + `lib/guard.js`: parser, matcher
   (`MATCH`/`MISSING`/`AMBIGUOUS`), `extractMaxGrade`,
   `formatGradeBR`, gerador aleatório para Lições de Consolidação,
   `createClassStore` e guarda de `Lições Web`.
3. Coletor de DOM real `inspect.js` => `tmp/cnabox-snapshot.json`.
4. Suíte de testes `tests/notas.test.js` + `tests/guard.test.js`
   (formatação com vírgula, limites 0–5/0–10/0–20, acentos, homônimos,
   isolamento entre turmas, bloqueio de `Lições Web`), `npm test`
   100% verde e `git push`.
