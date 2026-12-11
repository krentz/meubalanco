// ── Fatura de cartão em PDF ──────────────────────────────────────────────────
// Recebe as LINHAS de texto do PDF (ver pdf-linhas.js) e devolve as transações
// no mesmo formato do leitor de CSV/OFX, para o Raio-X seguir igual.
//
// Leitor genérico: quase toda fatura lista o lançamento numa linha que começa
// com a data e termina com o valor:
//   "14/10/26  MERCADOLIVRE*MERCADOLIVRE  1.263,71  0,00"     (XP: R$ e US$)
//   "22/10/26  LOJA X - Parcela 1/2  578,93"
//   "08 OUT  Uber *Trip  25,90"                               (data por extenso)
// O resto da fatura (resumo, boleto, encargos, propaganda) não tem esse
// formato e fica de fora. Puro: sem pdf.js, sem DOM, sem rede.

import { parseValor, parseData, dataISO } from './valores.js';

const MESES = 'JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ';
const NUM = String.raw`\d{1,3}(?:\.\d{3})*,\d{2}`;

// Data no começo da linha: dd/mm, dd/mm/aa, dd/mm/aaaa ou "08 OUT" / "08 out 2026".
const RE_INICIO = new RegExp(
  String.raw`^(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{1,2}\s*(?:${MESES})[A-ZÇ]*\.?(?:\s+\d{4})?)\s+(.+)$`, 'i');

// Fim da linha: o valor em reais (com sinal e "R$" opcionais) e, se houver,
// uma segunda coluna de valor (US$ na XP), que é ignorada.
// "+ R$ 205,93" (Inter) marca crédito, como o "-" de outros bancos.
const RE_FIM = new RegExp(
  String.raw`^(.*?)\s+((?:[-+]\s?)?(?:R\$\s*)?(?:[-+]\s?)?${NUM}-?)(?:\s+(?:US\$\s*)?(?:-\s?)?${NUM})?\s*$`, 'i');

// Lançamentos que entram como crédito mesmo vindo com valor positivo:
// pagamento da fatura (Nubank lista "Pagamento em 20 JUL  567,39") e estorno.
// "Pagamento de boleto" com o cartão é despesa, por isso fica de fora.
const CREDITO = /^(pagamento(?!\s+de\s+boletos?)\b|pgto\s+(?:fatura|recebido)|estorno\b|cr[eé]dito\s+de\b|reembolso\b)/i;

const NAO_E_LANCAMENTO = /^(sub)?total\b|^saldo\b|^valor (total|m[ií]nimo)|^pagamento (total|m[ií]nimo)|^limite\b/i;

/**
 * @param {string[]} linhas
 * @param {{anoPadrao?:number}} opcoes  ano para datas sem ano quando a fatura não diz a data de fechamento
 * @returns {{ok:boolean, formato:'pdf', banco:string|null, documento:'fatura',
 *            transacoes:Array, total:number, ignoradas:number, referencia:string|null,
 *            mensagem:string|null, precisaMapeamento:false}}
 */
export function lerFaturaPDF(linhas, { anoPadrao = null } = {}) {
  const lista = (linhas || []).map(l => String(l ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const textoTodo = lista.join('\n');
  const banco = detectarBanco(textoTodo);
  const ref = dataDeReferencia(textoTodo);

  const transacoes = [];
  let ignoradas = 0;

  for (const linha of lista) {
    const ini = RE_INICIO.exec(linha);
    if (!ini) continue;
    const fim = RE_FIM.exec(ini[2]);
    if (!fim) { ignoradas++; continue; }

    const descricao = limparDescricao(fim[1]);
    if (!pareceDescricao(descricao) || NAO_E_LANCAMENTO.test(descricao)) { ignoradas++; continue; }

    let bruto = parseValor(fim[2].replace('+', ''));
    if (bruto == null || bruto === 0) { ignoradas++; continue; }
    if (fim[2].includes('+') || CREDITO.test(descricao)) bruto = -Math.abs(bruto);

    const data = resolverData(ini[1], ref, anoPadrao);
    if (!data) { ignoradas++; continue; }

    // Fatura: despesa vem positiva. Internamente, saída é negativa.
    const valor = -bruto;
    transacoes.push({
      data: data.iso,
      descricao,
      valor,
      tipo: valor < 0 ? 's' : 'e',
      id: null,
      ...(data.compra ? { dataCompra: data.compra } : {}),
    });
  }

  transacoes.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));

  return {
    ok: transacoes.length > 0,
    formato: 'pdf',
    banco,
    documento: 'fatura',
    precisaMapeamento: false,
    transacoes,
    total: transacoes.length,
    ignoradas,
    referencia: ref ? dataISO(ref) : null,
    mensagem: transacoes.length ? null
      : 'Não encontramos lançamentos neste PDF. Se ele for de um banco diferente, tente baixar a fatura em CSV ou OFX.',
  };
}

// ── Peças ────────────────────────────────────────────────────────────────────

function limparDescricao(s) {
  return String(s)
    .replace(/\s+(R\$|US\$|BRL)\s*$/i, '')   // "IOF Transacoes Exterior R$" → sem o R$ solto
    .replace(/\s+/g, ' ')
    .trim();
}

/** Descrição de verdade tem palavra: "R$ 17.158,47" ou "9022590995 DM" não. */
function pareceDescricao(s) {
  const letras = String(s).replace(/R\$|US\$/gi, '').replace(/[^A-Za-zÀ-ÿ]/g, '');
  return letras.length >= 2;
}

/**
 * Data que "ancora" a fatura: fechamento, ou o vencimento menos uma semana.
 * Em muitos PDFs o rótulo fica numa linha e a data na de baixo (cards lado a
 * lado), por isso a busca olha o texto corrido logo depois do rótulo.
 */
export function dataDeReferencia(texto) {
  const depoisDe = (re) => {
    const m = re.exec(texto);
    if (!m) return null;
    const trecho = texto.slice(m.index + m[0].length, m.index + m[0].length + 160);
    // dd/mm/aaaa ou por extenso ("21 AGO 2023", Nubank)
    const d = new RegExp(String.raw`(\d{2}\/\d{2}\/\d{4}|\d{1,2}\s+(?:${MESES})[A-ZÇ]*\.?\s+\d{4})`, 'i').exec(trecho);
    return d ? parseData(d[1]) : null;
  };
  // Só rótulos que apontam para o fechamento DESTA fatura ("Próximo
  // fechamento" e "até o fechamento da fatura" ficam de fora).
  const fechamento = depoisDe(/fatura\s+fechada\s+em|data\s+(?:de|do)\s+fechamento|fechamento\s+em/i);
  if (fechamento) return fechamento;
  const venc = depoisDe(/vencimento/i);
  if (venc) {
    const d = new Date(Date.UTC(venc.ano, venc.mes, venc.dia - 8));
    return { ano: d.getUTCFullYear(), mes: d.getUTCMonth(), dia: d.getUTCDate() };
  }
  return null;
}

/**
 * Converte a data da linha. Sem ano, usa o da fatura (e o anterior quando a
 * data cairia depois do fechamento — compra de dezembro na fatura de janeiro).
 * Compra muito anterior ao fechamento (parcela 7/10 de uma compra de maio)
 * passa a contar na data da fatura, que é quando a parcela é cobrada; a data
 * original fica em `compra`.
 */
function resolverData(bruto, ref, anoPadrao) {
  const s = String(bruto).trim();
  let d = parseData(s, { anoPadrao: ref ? ref.ano : (anoPadrao || undefined) });
  if (!d) return null;

  const temAno = /\d{1,2}\/\d{1,2}\/\d{2,4}/.test(s) || /\s\d{4}$/.test(s);
  if (ref && !temAno) {
    const dt = Date.UTC(d.ano, d.mes, d.dia);
    const limite = Date.UTC(ref.ano, ref.mes, ref.dia + 10);
    if (dt > limite) d = { ...d, ano: d.ano - 1 };
  }
  if (!ref) return { iso: dataISO(d) };

  const dias = (Date.UTC(ref.ano, ref.mes, ref.dia) - Date.UTC(d.ano, d.mes, d.dia)) / 86400000;
  if (dias > 45) return { iso: dataISO(ref), compra: dataISO(d) };
  return { iso: dataISO(d) };
}

const BANCOS = [
  [/banco\s+xp|cart[aã]o\s+xp|xp\s+visa|xp\s+investimentos/i, 'XP'],
  [/nu\s+pagamentos|nubank/i, 'Nubank'],
  [/banco\s+inter\b|inter\s*&\s*co/i, 'Inter'],
  [/ita[uú]\s*unibanco|itaucard|ita[uú]\s+cart/i, 'Itaú'],
  [/bradesco|bradescard/i, 'Bradesco'],
  [/banco\s+c6|c6\s+bank|c6\s+carbon/i, 'C6'],
  [/ourocard|banco\s+do\s+brasil/i, 'Banco do Brasil'],
  [/caixa\s+econ[oô]mica/i, 'Caixa'],
  [/santander/i, 'Santander'],
];

/** Só para exibir. A ordem importa: a XP cobra por boleto do Santander. */
export function detectarBanco(texto) {
  for (const [re, nome] of BANCOS) if (re.test(texto)) return nome;
  return null;
}
