// ── Migração do formato dos dados ─────────────────────────────────────────────
// Extraído de js/app.js sem mudança de comportamento, para ficar testável.
//
// Formato legado (v1):  { t, d, v, c, rid }
// Formato atual  (v2):  { tipo, descricao, valor, categoria, recorrente_id }
//
// O campo `categoria` continua sendo gravado (espelha a descrição) por
// retrocompatibilidade com dados antigos — ver README.

/** Migra um array de lançamentos de um mês (chave mb_YYYY_M). */
export function migrateData(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.map(item => {
    if (item.tipo !== undefined) return item; // já migrado
    return {
      tipo:      item.t || item.tipo || 'e',
      descricao: item.d || '',
      valor:     parseFloat(item.v) || 0,
      categoria: item.c || '',
      ...(item.rid ? { recorrente_id: item.rid } : {})
    };
  });
}

/** Migra o array de templates de recorrentes (chave mb_recorrentes). */
export function migrateRec(arr) {
  if (!Array.isArray(arr)) return [];
  return arr.map(item => {
    if (item.tipo !== undefined) return item;
    return {
      id:        item.id,
      tipo:      item.t || item.tipo || 'e',
      descricao: item.d || '',
      valor:     parseFloat(item.v) || 0,
      categoria: item.c || '',
      ...(item.inicio_ano !== undefined
        ? { inicio_ano: item.inicio_ano, inicio_mes: item.inicio_mes }
        : {})
    };
  });
}

/** Chave de mês no formato usado pelo app desde a v1. */
export function chaveMes(ano, mes) {
  return `mb_${ano}_${mes}`;
}

/** Interpreta uma chave mb_YYYY_M. Devolve null se não for chave de mês. */
export function parseChaveMes(chave) {
  const m = /^mb_(\d{4})_(\d{1,2})$/.exec(chave || '');
  if (!m) return null;
  const ano = parseInt(m[1], 10);
  const mes = parseInt(m[2], 10);
  if (mes < 0 || mes > 11) return null; // mes é 0-11 (índice de Date)
  return { ano, mes };
}
