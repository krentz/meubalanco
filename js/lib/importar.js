// ── Importar extrato/fatura para o Meu Balanço ───────────────────────────────
// Usa o MESMO leitor do Raio-X (js/lib/extrato.js), então os dois caminhos
// nunca divergem na forma de interpretar um arquivo.
//
// O que este módulo resolve:
//   1. transforma transações em lançamentos no formato do app;
//   2. joga cada lançamento no mês certo (chave mb_YYYY_M);
//   3. detecta duplicado, para reimportar o mesmo arquivo não dobrar tudo;
//   4. projeta as parcelas que ainda vão vencer nos meses seguintes.
//
// Puro: recebe dados, devolve dados. Quem grava é a interface.

import { lerExtrato } from './extrato.js';
import { categorizarTransacoes } from './categorias.js';
import { extrairParcela, descricaoSemParcela } from './parcelas.js';
import { chaveMes } from './migracao.js';
import { normalizarTexto } from './valores.js';

/** Converte uma transação lida do banco num lançamento do app. */
function paraLancamento(t) {
  const descricao = (t.descricao || '').trim() || 'Lançamento importado';
  return {
    tipo: t.valor < 0 ? 's' : 'e',
    // O app guarda valor sempre positivo; o sinal vive no `tipo`.
    valor: Math.round(Math.abs(t.valor) * 100) / 100,
    descricao,
    // `categoria` espelha a descrição no app original; aqui ela recebe a
    // categoria detectada, que é mais útil, sem quebrar nada que a leia.
    categoria: t.categoria || descricao,
    fonte: 'importacao',
    ...(t.id ? { fonte_id: String(t.id) } : {}),
    fonte_data: t.data,
  };
}

/** Assinatura usada para achar duplicado quando não há id do banco. */
const assinatura = (l) =>
  [l.tipo, Math.round(Math.abs(l.valor) * 100), normalizarTexto(l.descricao)].join('|');

/**
 * Monta a prévia da importação.
 *
 * @param {string} texto         conteúdo do arquivo
 * @param {object} opcoes
 *   - dadosExistentes: { 'mb_2026_2': [...], ... } — o que já está no app
 *   - regrasUsuario: regras de categorização do cliente
 *   - mapa / inverterSinal: repassados ao leitor
 *   - projetarParcelas: boolean (padrão true)
 *   - transacoes: usa estas em vez de ler o texto (vindo do Raio-X)
 */
export function prepararImportacao(texto, opcoes = {}) {
  const {
    dadosExistentes = {}, regrasUsuario = [], projetarParcelas = true, transacoes = null,
  } = opcoes;

  let brutas, leitura = null;
  if (transacoes) {
    brutas = transacoes;
  } else {
    leitura = lerExtrato(texto, opcoes);
    if (!leitura.ok) {
      return {
        ok: false,
        precisaMapeamento: !!leitura.precisaMapeamento,
        mensagem: leitura.mensagem,
        leitura,
        meses: [], totalNovos: 0, totalDuplicados: 0, parcelasFuturas: [],
      };
    }
    brutas = leitura.transacoes;
  }

  const classificadas = categorizarTransacoes(brutas, regrasUsuario);

  // Índice do que já existe, por id do banco e por assinatura, mês a mês.
  const idsExistentes = new Set();
  const assinaturasExistentes = new Map(); // chaveMes -> Set(assinatura)
  for (const [chave, lista] of Object.entries(dadosExistentes)) {
    const set = new Set();
    for (const l of (lista || [])) {
      if (l && l.fonte_id) idsExistentes.add(String(l.fonte_id));
      if (l) set.add(assinatura(l));
    }
    assinaturasExistentes.set(chave, set);
  }

  const porMes = new Map();
  const novasAssinaturas = new Map(); // evita duplicar dentro do próprio arquivo

  const registrar = (chave, ano, mes) => {
    if (!porMes.has(chave)) {
      porMes.set(chave, { chave, ano, mes, novos: [], duplicados: [] });
      novasAssinaturas.set(chave, new Set());
    }
    return porMes.get(chave);
  };

  for (const t of classificadas) {
    if (!t.data) continue;
    const [ano, mes] = t.data.split('-').map(Number);
    const chave = chaveMes(ano, mes - 1);
    const grupo = registrar(chave, ano, mes - 1);
    const lanc = paraLancamento(t);

    const porId = lanc.fonte_id && idsExistentes.has(String(lanc.fonte_id));
    const assin = assinatura(lanc);
    const jaNoApp = (assinaturasExistentes.get(chave) || new Set()).has(assin);
    const jaNesteArquivo = novasAssinaturas.get(chave).has(assin);

    if (porId || jaNoApp || jaNesteArquivo) {
      grupo.duplicados.push({
        ...lanc,
        motivoDuplicado: porId ? 'mesmo-id-do-banco'
          : jaNoApp ? 'ja-existe-no-app' : 'repetido-no-arquivo',
      });
    } else {
      grupo.novos.push(lanc);
      novasAssinaturas.get(chave).add(assin);
    }
  }

  const parcelasFuturas = projetarParcelas
    ? projetarParcelasFuturas(classificadas, { dadosExistentes, assinaturasExistentes })
    : [];

  // Junta as parcelas futuras nos meses correspondentes.
  for (const p of parcelasFuturas) {
    const grupo = registrar(p.chave, p.ano, p.mes);
    grupo.novos.push(p.lancamento);
  }

  const meses = [...porMes.values()].sort((a, b) =>
    a.ano - b.ano || a.mes - b.mes);

  return {
    ok: true,
    precisaMapeamento: false,
    banco: leitura ? leitura.banco : (opcoes.banco || null),
    documento: leitura ? leitura.documento : null,
    meses,
    totalNovos: meses.reduce((s, m) => s + m.novos.length, 0),
    totalDuplicados: meses.reduce((s, m) => s + m.duplicados.length, 0),
    parcelasFuturas,
    totalLidas: classificadas.length,
  };
}

/**
 * Projeta as parcelas que ainda vão vencer. Para "Sofá 3/10" em março, cria
 * lançamentos de abril a outubro. É o que faz a pessoa ver o compromisso futuro
 * em vez de descobrir mês a mês.
 */
export function projetarParcelasFuturas(transacoes, { assinaturasExistentes = new Map() } = {}) {
  // Agrupa por compra e guarda só a parcela mais recente de cada uma.
  const porCompra = new Map();
  for (const t of transacoes) {
    if (t.valor >= 0 || !t.data) continue;
    const p = extrairParcela(t.descricao);
    if (!p) continue;
    const base = descricaoSemParcela(t.descricao) || t.descricao;
    const chave = normalizarTexto(base) + '|' + p.total;
    const atual = porCompra.get(chave);
    if (!atual || p.atual > atual.parcela.atual) {
      porCompra.set(chave, { transacao: t, parcela: p, base });
    }
  }

  const futuras = [];
  for (const { transacao, parcela, base } of porCompra.values()) {
    const [ano, mes] = transacao.data.split('-').map(Number);
    const restantes = parcela.total - parcela.atual;
    for (let i = 1; i <= restantes; i++) {
      const d = new Date(ano, mes - 1 + i, 1);
      const a = d.getFullYear(), m = d.getMonth();
      const chave = chaveMes(a, m);
      const numero = parcela.atual + i;

      const lancamento = {
        tipo: 's',
        valor: Math.round(Math.abs(transacao.valor) * 100) / 100,
        descricao: `${base} ${numero}/${parcela.total}`,
        categoria: transacao.categoria || base,
        fonte: 'importacao-parcela',
        fonte_data: `${a}-${String(m + 1).padStart(2, '0')}-01`,
        parcela_num: numero,
        parcela_total: parcela.total,
      };

      // Se aquele mês já tem essa parcela, não duplica.
      const set = assinaturasExistentes.get(chave);
      if (set && set.has(assinatura(lancamento))) continue;

      futuras.push({ chave, ano: a, mes: m, numero, lancamento });
    }
  }

  return futuras.sort((x, y) => x.ano - y.ano || x.mes - y.mes);
}

/**
 * Aplica a importação: devolve, para cada mês, o array final de lançamentos.
 * Não grava nada — a interface decide como persistir.
 *
 * @param {object} preparado  saída de prepararImportacao
 * @param {object} dadosExistentes
 * @param {Array<string>} mesesSelecionados  se omitido, importa todos
 */
export function aplicarImportacao(preparado, dadosExistentes = {}, mesesSelecionados = null) {
  const resultado = {};
  let adicionados = 0;

  for (const mes of preparado.meses) {
    if (mesesSelecionados && !mesesSelecionados.includes(mes.chave)) continue;
    if (!mes.novos.length) continue;
    const atual = Array.isArray(dadosExistentes[mes.chave]) ? dadosExistentes[mes.chave] : [];
    resultado[mes.chave] = [...atual, ...mes.novos];
    adicionados += mes.novos.length;
  }

  return { porMes: resultado, adicionados, mesesAfetados: Object.keys(resultado) };
}

/** Resumo em linguagem de gente, para a tela de confirmação. */
export function resumirImportacao(preparado) {
  if (!preparado.ok) return preparado.mensagem || 'Não foi possível ler o arquivo.';
  const partes = [];
  partes.push(`${preparado.totalNovos} ${preparado.totalNovos === 1 ? 'lançamento novo' : 'lançamentos novos'}`);
  if (preparado.totalDuplicados) {
    partes.push(`${preparado.totalDuplicados} já ${preparado.totalDuplicados === 1 ? 'existia' : 'existiam'} (serão ignorados)`);
  }
  if (preparado.parcelasFuturas.length) {
    partes.push(`${preparado.parcelasFuturas.length} ${preparado.parcelasFuturas.length === 1 ? 'parcela futura' : 'parcelas futuras'} projetadas`);
  }
  const meses = preparado.meses.filter(m => m.novos.length).length;
  return partes.join(', ') + `, em ${meses} ${meses === 1 ? 'mês' : 'meses'}.`;
}
