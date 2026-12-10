# AUDITORIA.md — box-corrector

Registro das rodadas de auditoria conduzidas pela IA Auditora
(conversa: https://gemini.google.com/app/eabb9e2011d965e1).

---

## Rodada 1 — Estrutura, núcleo puro, coletor e testes
**Data:** 2026-12-09 · **Branch:** main · **Commits:** `f61c60b`

Escopo contratado (ver SPEC.md §5): sem seletores reais do cnabox e
sem cliques de salvamento nesta rodada.

### Entregas
1. Estrutura inicial: `package.json` (ESM), `.gitignore`, `.env.example`,
   `.github/workflows/tests.yml`, `SPEC.md`, módulos `lib/config.js`,
   `lib/browser.js` (canal `msedge`), `lib/session.js` (sessão temporária
   em %TEMP%) e `lib/startup.js` (servidor local 127.0.0.1 + token).
2. Núcleo puro: `lib/notas.js` (parser `Nome Nota` com erro para linha
   inválida, `normalizeName`, `findStudentGrade` com `MATCH`/`MISSING`/
   `AMBIGUOUS`, `extractMaxGrade`, `formatGradeBR`,
   `randomLessonGrade`, `createClassStore`) e `lib/guard.js`
   (`assertNotWebLessons`, `validateGradeValue`, `assertNotRandomFill`).
3. Coletor `inspect.js`: modo visível, 2 pausas via ENTER (lista de
   turmas; accordions expandidos + modal Lançar), grava
   `tmp/cnabox-snapshot.json` (HTML limpo, sem script/svg).
4. Testes: `tests/notas.test.js`, `tests/guard.test.js`.

### Auditoria pendente
- Aguardando revisão da IA Auditora e execução do `node inspect.js`
  pelo professor para capturar os seletores reais antes da Rodada 2.

---

## Rodada 2B-1 — Navegação real + DRY_RUN (commit `70602f8`)
**Data:** 2026-12-09 · **Branch:** main · **Testes:** 49/49 verdes

Escopo validado pela IA Auditora: escolha de escola/unidade, varredura
de `#GridIndexTurmas`, abertura dos painéis e leitura de `Situação`.
`DRY_RUN=true` por padrão: nenhum clique em Salvar/Publicar.

### Auditoria pendente
- Filtro silencioso de `BLOCKED_CLASSES` em `scan()` (mantendo
  `assertClassAllowed` fatal em `execute()`).
- Clone mock local + preenchimento do modal na Sub-etapa 2B-2.

---

## Rodada 2B-2 — Preenchimento do modal + clone mock local
**Data:** 2026-12-10 · **Testes:** 51/51 verdes (`npm test`, inclui 2 e2e)

### Entregas
1. `scan()` filtra `BLOCKED_CLASSES` sem abortar; `execute()` mantém a
   barreira fatal (`assertClassAllowed`).
2. `test-support/mock-cnabox.js`: servidor local 127.0.0.1 (SPA por hash)
   com dados fictícios, 5 painéis, tetos 0–5/0–10/0–20, toggle
   `AVALIAÇÃO REALIZADA`, `Lições Web` bloqueada e API de conferência
   (`/api/mock/consultar`, `/api/mock/reset`).
3. `lib/cnabox.js`: preenche o modal `NOTAS DAS AVALIAÇÕES`, extrai o teto
   dinâmico, marca o toggle SIM só para alunos com nota, usa lista colada
   parseada nas provas e respeita `DRY_RUN` (salva/cancela) e `publish`
   (opt-in). Corrigidos nesta rodada: import de `validateGradeValue` em
   `guard.js`, parsing da lista colada, escopo de `painelKind`, leitura de
   `DRY_RUN` por adapter e ordem da trava de `Lições Web` (o `continue`
   agora vem ANTES de `assertNotWebLessons`, que antes abortava `execute()`).
   No mock: byte NUL no CSS, SPA por hash, mapeamento dos painéis
   (`avaliacao5` = Avaliação Contínua) e normalização de `//#` na URL.
4. `tests/e2e-mock.test.js`: fluxo completo em DRY_RUN=true e false
   contra o mock, sem nenhuma imagem/screenshot.

### Auditoria pendente
- Revisão da IA Auditora e liberação da primeira execução real na turma
  `MAST1-0069`.

> Nota: a pasta local não contém `.git`; commits/push precisam ser feitos
> no repositório `lrfsantos/box-corrector`.
