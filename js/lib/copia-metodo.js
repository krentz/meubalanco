// ── Cópia em arquivo do progresso do Método 30 dias avulso ──────────────────
// Puro e testado (tests/unit/copia-metodo.test.js). A página do Método
// avulso usa para o "Salvar cópia do meu progresso" e o "Carregar cópia".

import { estadoInicial } from './metodo.js';

const ASSINATURA = 'meubalanco-metodo-30-dias';

export function exportarProgresso(estado, agora = Date.now()) {
  return JSON.stringify({ tipo: ASSINATURA, versao: 1, estado: estado || {}, exportadoEm: agora });
}

/** Lê a cópia. Devolve { ok, estado } ou { ok: false, mensagem }. Carregar substitui o progresso atual. */
export function importarProgresso(texto) {
  let dados;
  try { dados = JSON.parse(texto); } catch (e) { dados = null; }
  if (!dados || dados.tipo !== ASSINATURA || !dados.estado || typeof dados.estado !== 'object' || Array.isArray(dados.estado)) {
    return { ok: false, mensagem: 'Este arquivo não é uma cópia do progresso do Método 30 dias.' };
  }
  const e = dados.estado;
  const base = { ...estadoInicial(), retrato: {} };
  return {
    ok: true,
    estado: {
      ...base,
      ...e,
      tarefas: e.tarefas && typeof e.tarefas === 'object' ? e.tarefas : base.tarefas,
      semanasConcluidas: Array.isArray(e.semanasConcluidas) ? e.semanasConcluidas.filter(n => Number.isInteger(n) && n >= 1 && n <= 4) : [],
      cortes: Array.isArray(e.cortes) ? e.cortes : [],
      dividas: Array.isArray(e.dividas) ? e.dividas : [],
      reserva: e.reserva && typeof e.reserva === 'object' ? e.reserva : {},
      retrato: e.retrato && typeof e.retrato === 'object' ? e.retrato : {},
    },
  };
}
