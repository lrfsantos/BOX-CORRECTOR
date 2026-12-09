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
