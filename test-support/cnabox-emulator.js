// ============================================================
// Emulador local fiel do CNA Box (auditoria 11/12)
// Reaproveita o mock inteligente com elenco de 15 alunos,
// dois Felipe, duas Maria, notas prévias, popup DETALHES DA VERSÃO
// reabrindo, <a href="#modal-publicar"> e turmas Teen/CONECTA.
// Nada sai da máquina. Nunca tocado o portal real aqui.
// ============================================================
import { createMockServer, startMock } from './mock-cnabox.js';

export const EMULADOR_ALUNOS = [
  'Felipe Augusto de Rezende Misseno',
  'Felipe Santos Massaro',
  'Maria Luisa Geraldo',
  'Maria Helena Costa',
  'Gabriel Henrique Machado',
  'Gabriela de Oliveira Giglio',
  'Lorena Ferreira Domenciano',
  'Luana Geraldo',
  'Luis Felipe Souza',
  'Marcelo Duzzi Santonio',
  'Maysa Faustino Astolfo',
  'Ana Clara Ribeiro',
  'Bruno Teixeira Lima',
  'Carla Nogueira Dias',
  'Diego Almeida Prado',
];

export const EMULADOR_TURMAS = [
  { code: 'LAS-EMULADOR-15', name: 'Las Vegas 15', id: 700001, estagioId: 66, status: 'Em andamento', alunos: 15, sala: 'Sala 6', novas: false },
  { code: 'A1-1-0006', name: 'Georgia (Fly/CJ1)', id: 704752, estagioId: 6, status: 'Em andamento', alunos: 15, sala: 'Sala 6', fly: true },
  { code: 'TEEN-EMULADOR-01', name: 'Teens Up', id: 700002, estagioId: 67, status: 'Em andamento', alunos: 15, sala: 'Sala 02V', novas: true },
  { code: 'A1-2-0240', name: 'Bloqueada', id: 999991, estagioId: 1, status: 'Ativo', alunos: 4, sala: 'Sala 6' },
  { code: 'CONECTA-EMULADOR-01', name: 'Online/Feedback', id: 700003, estagioId: 4, status: 'Ativo', alunos: 10, sala: 'CONECTA 01' },
];

export function createEmulator() {
  return createMockServer({ alunos: EMULADOR_ALUNOS, turmas: EMULADOR_TURMAS });
}

export function startEmulator(opts = {}) {
  return startMock({ ...opts, alunos: EMULADOR_ALUNOS, turmas: EMULADOR_TURMAS });
}
