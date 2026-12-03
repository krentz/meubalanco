// ── Dialetos de extrato e fatura por banco ────────────────────────────────────
// Cada dialeto sabe reconhecer o próprio arquivo (`detectar`) e dizer qual
// coluna é data, descrição e valor. Quando nenhum reconhece, a interface cai no
// mapeamento manual de colunas — ver `mapearManual`.
//
// Convenção de sinal: internamente, SAÍDA é valor negativo e ENTRADA positivo.
// Fatura de cartão é o caso chato: a despesa vem positiva (é um valor devido),
// então dialetos de fatura marcam `inverterSinal: true`.

import { parseCSVObjetos, detectarDelimitador, removerBOM } from './parse-csv.js';
import { parseValor, parseData, dataISO, normalizarTexto } from './valores.js';

const temColunas = (cabecalho, nomes) => {
  const norm = cabecalho.map(c => normalizarTexto(c));
  return nomes.every(n => norm.some(c => c === normalizarTexto(n)));
};
const acharColuna = (cabecalho, nomes) => {
  const norm = cabecalho.map(c => normalizarTexto(c));
  for (const n of nomes) {
    const alvo = normalizarTexto(n);
    const i = norm.indexOf(alvo);
    if (i >= 0) return cabecalho[i];
  }
  for (const n of nomes) { // segunda passada: contém
    const alvo = normalizarTexto(n);
    const i = norm.findIndex(c => c.includes(alvo));
    if (i >= 0) return cabecalho[i];
  }
  return null;
};

export const DIALETOS = [
  {
    id: 'nubank-cartao',
    banco: 'Nubank',
    documento: 'fatura',
    rotulo: 'Nubank — fatura do cartão (CSV)',
    inverterSinal: true,
    detectar: ({ cabecalho }) => temColunas(cabecalho, ['date', 'title', 'amount']),
    colunas: (cabecalho) => ({
      data: acharColuna(cabecalho, ['date']),
      descricao: acharColuna(cabecalho, ['title']),
      valor: acharColuna(cabecalho, ['amount']),
    }),
  },
  {
    id: 'nubank-conta',
    banco: 'Nubank',
    documento: 'extrato',
    rotulo: 'Nubank — extrato da conta (CSV)',
    detectar: ({ cabecalho }) =>
      temColunas(cabecalho, ['Data', 'Valor']) &&
      cabecalho.some(c => /identificador/i.test(c)),
    colunas: (cabecalho) => ({
      data: acharColuna(cabecalho, ['Data']),
      descricao: acharColuna(cabecalho, ['Descrição', 'Descricao']),
      valor: acharColuna(cabecalho, ['Valor']),
      id: acharColuna(cabecalho, ['Identificador']),
    }),
  },
  {
    id: 'inter-extrato',
    banco: 'Inter',
    documento: 'extrato',
    rotulo: 'Banco Inter — extrato (CSV)',
    detectar: ({ cabecalho, textoBruto }) =>
      (temColunas(cabecalho, ['Valor']) &&
       cabecalho.some(c => /lan[çc]amento|hist[óo]rico|descri/i.test(c)) &&
       cabecalho.some(c => /saldo/i.test(c))) ||
      /banco\s+inter/i.test(textoBruto.slice(0, 600)),
    colunas: (cabecalho) => ({
      data: acharColuna(cabecalho, ['Data Lançamento', 'Data Lancamento', 'Data']),
      descricao: acharColuna(cabecalho, ['Descrição', 'Descricao', 'Histórico', 'Historico', 'Lançamento']),
      valor: acharColuna(cabecalho, ['Valor']),
    }),
  },
  {
    id: 'itau-extrato',
    banco: 'Itaú',
    documento: 'extrato',
    rotulo: 'Itaú — extrato (CSV sem cabeçalho)',
    semCabecalho: true,
    // O Itaú exporta sem cabeçalho: data;lançamento;valor, ponto e vírgula e
    // decimal por vírgula. Detectamos pelo FORMATO das linhas, não por nomes.
    detectar: ({ matriz, cabecalho }) => {
      if (temColunas(cabecalho, ['Data']) || temColunas(cabecalho, ['date'])) return false;
      // Exatamente 3 colunas, e o valor tem de estar NA COLUNA 2 — a mesma que
      // colunasPorIndice vai ler. Olhar a última coluna dava falso positivo em
      // arquivos de 4 colunas de outros bancos (ex.: ...;valor;numero_doc).
      const amostra = matriz.slice(0, 8).filter(l => l.filter(c => c !== '').length === 3);
      if (amostra.length < 2) return false;
      const parecem = amostra.filter(l =>
        /^\d{2}\/\d{2}\/\d{4}$/.test((l[0] || '').trim()) &&
        parseValor(l[2]) != null &&
        !/^\d+$/.test((l[2] || '').trim()));
      return parecem.length >= Math.max(2, Math.ceil(amostra.length * 0.6));
    },
    colunasPorIndice: { data: 0, descricao: 1, valor: 2 },
  },
];

/**
 * Tenta reconhecer o arquivo. Devolve sempre um objeto com `dialeto` (pode ser
 * null) e o material necessário para o mapeamento manual.
 */
export function detectarDialeto(textoBruto) {
  const texto = removerBOM(String(textoBruto ?? ''));
  const delimitador = detectarDelimitador(texto);
  const { cabecalho, linhas, matriz, linhaCabecalho } = parseCSVObjetos(texto, { delimitador });
  const contexto = { cabecalho, linhas, matriz, textoBruto: texto, delimitador };

  for (const d of DIALETOS) {
    try { if (d.detectar(contexto)) return { dialeto: d, ...contexto, linhaCabecalho }; }
    catch (e) { /* um dialeto com defeito não pode derrubar a detecção */ }
  }
  return { dialeto: null, ...contexto, linhaCabecalho };
}

/**
 * Lê um CSV de banco. Se `mapa` for passado ({data, descricao, valor} com nomes
 * de coluna OU índices), usa o mapeamento manual e ignora a auto-detecção.
 */
export function lerCSVBanco(textoBruto, { mapa = null, inverterSinal = null, anoPadrao = null } = {}) {
  const det = detectarDialeto(textoBruto);
  const { cabecalho, matriz, delimitador } = det;
  const dialeto = mapa ? null : det.dialeto;

  if (!dialeto && !mapa) {
    // Antes de oferecer o mapeamento manual, confere se o arquivo tem CARA de
    // tabela. Sem isso, qualquer texto solto caía na tela de "escolha as
    // colunas", que é confusa para quem só errou o arquivo.
    const linhasDeDados = matriz.slice(det.linhaCabecalho + 1);
    const pareceTabela = cabecalho.length >= 2 && linhasDeDados.length >= 2 &&
      linhasDeDados.some(l => l.some(c => parseData(c) != null)) &&
      linhasDeDados.some(l => l.some(c => parseValor(c) != null));

    if (!pareceTabela) {
      return {
        ok: false,
        motivo: 'ilegivel',
        mensagem: 'Este arquivo não parece um extrato nem uma fatura. Exporte de novo no seu banco, em CSV ou OFX, e tente outra vez.',
        cabecalho, amostra: linhasDeDados.slice(0, 8), delimitador,
        transacoes: [],
      };
    }

    return {
      ok: false,
      motivo: 'desconhecido',
      mensagem: 'Não reconhecemos o formato deste arquivo. Escolha manualmente qual coluna é a data, a descrição e o valor.',
      cabecalho, amostra: linhasDeDados.slice(0, 8), delimitador,
      transacoes: [],
    };
  }

  const porIndice = mapa
    ? Object.fromEntries(Object.entries(mapa).map(([k, v]) => [k, typeof v === 'number' ? v : cabecalho.indexOf(v)]))
    : dialeto.colunasPorIndice
      ? dialeto.colunasPorIndice
      : Object.fromEntries(Object.entries(dialeto.colunas(cabecalho))
          .map(([k, nome]) => [k, nome == null ? -1 : cabecalho.indexOf(nome)]));

  if (porIndice.data == null || porIndice.data < 0 || porIndice.valor == null || porIndice.valor < 0) {
    return {
      ok: false, motivo: 'colunas',
      mensagem: 'Faltou identificar a coluna de data ou de valor.',
      cabecalho, amostra: matriz.slice(det.linhaCabecalho + 1, det.linhaCabecalho + 9),
      delimitador, transacoes: [],
    };
  }

  // Sem cabeçalho (Itaú) o corpo começa na linha 0; com cabeçalho, depois dele.
  const inicio = (dialeto && dialeto.semCabecalho) ? 0 : (det.linhaCabecalho + 1);
  const corpo = matriz.slice(inicio);

  const inverter = inverterSinal != null ? inverterSinal : !!(dialeto && dialeto.inverterSinal);

  const transacoes = [];
  const ignoradas = [];
  for (const linha of corpo) {
    const data = parseData(linha[porIndice.data], { anoPadrao });
    let valor = parseValor(linha[porIndice.valor]);
    const descricao = (porIndice.descricao >= 0 ? linha[porIndice.descricao] : '') || '';

    if (!data || valor == null) { ignoradas.push(linha); continue; }
    // Linha de saldo/total não é transação.
    if (/^\s*(saldo|total)\b/i.test(descricao)) { ignoradas.push(linha); continue; }
    if (valor === 0) { ignoradas.push(linha); continue; }

    if (inverter) valor = -valor;

    transacoes.push({
      data: dataISO(data),
      descricao: String(descricao).trim(),
      valor,
      tipo: valor < 0 ? 's' : 'e',
      id: porIndice.id != null && porIndice.id >= 0 ? (linha[porIndice.id] || null) : null,
    });
  }

  return {
    ok: transacoes.length > 0,
    motivo: transacoes.length ? null : 'vazio',
    mensagem: transacoes.length ? null : 'Não encontramos nenhum lançamento válido neste arquivo.',
    dialeto: dialeto ? dialeto.id : 'manual',
    banco: dialeto ? dialeto.banco : null,
    documento: dialeto ? dialeto.documento : null,
    delimitador, cabecalho,
    amostra: corpo.slice(0, 8),
    ignoradas: ignoradas.length,
    transacoes,
  };
}

/** Sugestão de mapeamento para a tela manual: adivinha pelos nomes das colunas. */
export function mapearManual(cabecalho) {
  return {
    data: acharColuna(cabecalho, ['data', 'date', 'data lançamento', 'data da compra']),
    descricao: acharColuna(cabecalho, ['descrição', 'descricao', 'title', 'histórico', 'historico', 'lançamento', 'estabelecimento']),
    valor: acharColuna(cabecalho, ['valor', 'amount', 'value', 'valor (r$)']),
  };
}

export const BANCOS_SUPORTADOS = [...new Set(DIALETOS.map(d => d.banco))];
