// ── Entrada única de leitura ──────────────────────────────────────────────────
// Recebe o texto do arquivo e devolve transações normalizadas, escolhendo
// sozinho entre OFX e CSV. É isto que o Raio-X e a importação do app usam —
// um leitor só, para os dois caminhos nunca divergirem.

import { parseOFX, pareceOFX } from './parse-ofx.js';
import { lerCSVBanco, detectarDialeto, mapearManual } from './bancos.js';

/**
 * @param {string} texto    conteúdo do arquivo
 * @param {object} opcoes   { nomeArquivo, mapa, inverterSinal, anoPadrao }
 * @returns {{ok, transacoes, formato, banco, documento, precisaMapeamento, cabecalho, amostra, mensagem}}
 */
export function lerExtrato(texto, opcoes = {}) {
  const src = String(texto ?? '');

  if (!src.trim()) {
    return vazio('O arquivo está vazio.');
  }

  if (pareceOFX(src)) {
    const r = parseOFX(src);
    if (!r.ok) return vazio(r.erro || 'Não conseguimos ler este OFX.');
    if (!r.transacoes.length) return vazio('Este OFX não tem nenhum lançamento.');
    return {
      ok: true,
      formato: r.formato,
      banco: nomeBancoOFX(r.banco),
      documento: 'extrato',
      precisaMapeamento: false,
      transacoes: ordenar(r.transacoes),
      total: r.transacoes.length,
      ignoradas: 0,
      mensagem: null,
    };
  }

  const r = lerCSVBanco(src, opcoes);
  if (!r.ok && r.motivo === 'ilegivel') {
    // Não é caso de mapeamento manual: a pessoa escolheu o arquivo errado.
    return { ...vazio(r.mensagem), formato: 'csv', cabecalho: r.cabecalho, amostra: r.amostra };
  }
  if (!r.ok && r.motivo === 'desconhecido') {
    return {
      ok: false,
      formato: 'csv',
      precisaMapeamento: true,
      cabecalho: r.cabecalho,
      amostra: r.amostra,
      delimitador: r.delimitador,
      sugestao: mapearManual(r.cabecalho),
      transacoes: [],
      mensagem: r.mensagem,
    };
  }
  if (!r.ok) return { ...vazio(r.mensagem || 'Não encontramos lançamentos.'), cabecalho: r.cabecalho, amostra: r.amostra, precisaMapeamento: r.motivo === 'colunas' };

  return {
    ok: true,
    formato: 'csv',
    dialeto: r.dialeto,
    banco: r.banco,
    documento: r.documento,
    precisaMapeamento: false,
    transacoes: ordenar(r.transacoes),
    total: r.transacoes.length,
    ignoradas: r.ignoradas,
    cabecalho: r.cabecalho,
    mensagem: null,
  };
}

const vazio = (mensagem) => ({
  ok: false, transacoes: [], precisaMapeamento: false, mensagem, total: 0,
});

const ordenar = (ts) => [...ts].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));

/** Traduz o BANKID/ORG do OFX num nome de banco, quando dá. */
function nomeBancoOFX(bruto) {
  if (!bruto) return null;
  const s = String(bruto).toLowerCase();
  if (s.includes('inter') || s === '077') return 'Inter';
  if (s.includes('ita') || s === '341') return 'Itaú';
  if (s.includes('nu') || s === '260') return 'Nubank';
  if (s.includes('bradesco') || s === '237') return 'Bradesco';
  if (s.includes('santander') || s === '033') return 'Santander';
  if (s.includes('brasil') || s === '001') return 'Banco do Brasil';
  if (s.includes('caixa') || s === '104') return 'Caixa';
  if (s.includes('c6') || s === '336') return 'C6';
  return bruto;
}

export { detectarDialeto, mapearManual };

/** Meses distintos presentes no arquivo — define o que o Raio-X consegue afirmar. */
export function mesesCobertos(transacoes) {
  const set = new Set(transacoes.map(t => t.data.slice(0, 7)));
  return [...set].sort();
}
