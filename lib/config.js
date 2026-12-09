// ============================================================
// box-corrector — configurações centrais
// Caminhos e URLs usados por todos os módulos.
// ============================================================
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DIR, '..');

export default {
  ROOT,
  // Portal CNA Box
  PORTAL_URL: 'https://www.cnabox.com.br',

  // Saída
  SNAPSHOT_FILE: path.join(ROOT, 'tmp', 'cnabox-snapshot.json'),

  // Browser — Edge primeiro (já vem instalado no Windows; contrato da
  // Rodada 1: canal 'msedge', sem download de Chromium separado).
  CHANNEL: 'msedge',
  VIEWPORT: { width: 1440, height: 900 },
  NAV_TIMEOUT: parseInt(process.env.NAV_TIMEOUT || '60000', 10),
  HEADLESS: String(process.env.HEADLESS || 'false').toLowerCase() === 'true',

  // Faixa padrão de notas aleatórias para Lições de Consolidação.
  // Provas (Teste Oral/Teste Escrito) JAMAIS usam estas faixas.
  LESSON_MIN: 7,
  LESSON_MAX: 10,
};
