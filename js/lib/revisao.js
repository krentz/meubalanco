// ── Revisão mensal do Raio-X (produto avulso) ───────────────────────────────
// Núcleo puro: transforma o relatório do Raio-X num resumo do mês, guarda o
// histórico e compara um mês com o anterior. Nada aqui toca o DOM, o
// localStorage ou o app — é usado só pela página do Raio-X avulso
// (js/revisao-ui.js) e testado em tests/unit/revisao.test.js.
//
// O que fica guardado é só o RESUMO (totais, nomes das cobranças que se
// repetem, cortes marcados). A fatura em si nunca é guardada.

import { normalizarTexto } from './valores.js';
import { chaveEstabelecimento } from './assinaturas.js';

export const VERSAO = 1;
export const MAX_MESES = 24;

const arred = (n) => Math.round((+n || 0) * 100) / 100;
const chaveDe = (s) => normalizarTexto(String(s || '')).replace(/\s+/g, ' ').trim();

export function estadoVazio() {
  return { versao: VERSAO, historico: [], tetos: {} };
}

/** Rótulo "novembro de 2026" para "2026-11". */
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export function rotuloMes(mes) {
  const m = /^(\d{4})-(\d{2})$/.exec(mes || '');
  return m ? `${MESES[+m[2] - 1]} de ${m[1]}` : '';
}

/**
 * Resumo de um relatório do Raio-X, em valores POR MÊS (a primeira análise
 * costuma ter 2 ou 3 meses; as seguintes, um só — por mês fica comparável).
 * O mês de referência é o último mês coberto pelo arquivo.
 */
export function resumoDoMes(relatorio) {
  if (!relatorio || !relatorio.ok) return null;
  const { resumo, assinaturas, parcelas, encargos, categorias, economia } = relatorio;
  const meses = (resumo && resumo.meses) || [];
  if (!meses.length) return null;
  const q = Math.max(1, resumo.qtdMeses || meses.length);

  return {
    mes: meses[meses.length - 1],
    mesesNoArquivo: meses.length,
    banco: resumo.banco || null,
    assinaturasMensal: arred(assinaturas.totalMensal),
    encargosMensal: arred(encargos.total / q),
    parcelasMensal: arred(parcelas.totalMensal),
    parcelasFaltaPagar: arred(parcelas.faltaPagarTotal),
    gastoMensal: arred(resumo.mediaMensalSaidas),
    economiaAnual: arred(economia.anual),
    recorrentes: assinaturas.itens.map(i => ({
      nome: i.estabelecimento, chave: i.chave || chaveDe(i.estabelecimento), valorMensal: arred(i.valorMensal),
    })),
    encargos: encargos.grupos.map(g => ({ grupo: g.grupo, nome: g.rotulo, mensal: arred(g.total / q) })),
    categorias: categorias.map(c => ({ categoria: c.categoria, mensal: arred(c.total / q) })),
    cortes: [],
  };
}

/** Coloca o resumo no histórico. O mesmo mês de novo substitui, mantendo os cortes marcados. */
export function registrar(estado, resumo, agora = Date.now()) {
  const base = normalizarEstado(estado);
  if (!resumo) return base;
  const existente = base.historico.find(h => h.mes === resumo.mes);
  const novo = { ...resumo, cortes: existente ? existente.cortes : (resumo.cortes || []), salvoEm: agora };
  const historico = [...base.historico.filter(h => h.mes !== resumo.mes), novo]
    .sort((a, b) => a.mes.localeCompare(b.mes))
    .slice(-MAX_MESES);
  return { ...base, historico };
}

/** Guarda os nomes dos cortes marcados no mês. */
export function marcarCortes(estado, mes, nomes, agora = Date.now()) {
  const base = normalizarEstado(estado);
  return {
    ...base,
    historico: base.historico.map(h => h.mes === mes
      ? { ...h, cortes: [...new Set((nomes || []).filter(Boolean))], salvoEm: agora } : h),
  };
}

export function anteriorA(estado, mes) {
  const lista = normalizarEstado(estado).historico.filter(h => h.mes < mes);
  return lista.length ? lista[lista.length - 1] : null;
}

/**
 * Compara o mês atual com o anterior.
 * - variações por mês (negativo = caiu, que é o bom);
 * - cortes marcados no mês anterior: sumiram da fatura ou ainda cobrados;
 * - cobranças recorrentes que não existiam no mês anterior.
 */
export function comparar(atual, anterior, { transacoes = null } = {}) {
  if (!atual || !anterior) return null;
  // Com os lançamentos da fatura nova em mãos, um corte é conferido direto
  // neles: com um mês só, o detector de assinaturas pode não reconhecer a
  // cobrança como recorrente, e o corte pareceria feito sem ter sido.
  const gastoPorChave = new Map();
  if (Array.isArray(transacoes)) {
    for (const t of transacoes) {
      if (!(t.valor < 0) || String(t.data || '').slice(0, 7) !== atual.mes) continue;
      const k = chaveEstabelecimento(t.descricao);
      gastoPorChave.set(k, arred((gastoPorChave.get(k) || 0) + Math.abs(t.valor)));
    }
  }
  const delta = (campo) => arred((atual[campo] || 0) - (anterior[campo] || 0));

  const recorrentesAtuais = new Map(atual.recorrentes.map(r => [r.chave, r]));
  const encargosAtuais = new Map(atual.encargos.map(e => [chaveDe(e.nome), e]));
  const anteriorPorNome = new Map([
    ...anterior.recorrentes.map(r => [chaveDe(r.nome), { chave: r.chave, valor: r.valorMensal, tipo: 'recorrente' }]),
    ...anterior.encargos.map(e => [chaveDe(e.nome), { chave: chaveDe(e.nome), valor: e.mensal, tipo: 'encargo' }]),
  ]);

  const cortesSumiram = [];
  const cortesAinda = [];
  for (const nome of anterior.cortes || []) {
    const info = anteriorPorNome.get(chaveDe(nome)) || { chave: chaveDe(nome), valor: 0, tipo: 'recorrente' };
    let aindaAqui = info.tipo === 'encargo'
      ? encargosAtuais.get(chaveDe(nome))
      : (recorrentesAtuais.get(info.chave) || recorrentesAtuais.get(chaveDe(nome)));
    if (!aindaAqui && info.tipo !== 'encargo' && gastoPorChave.has(info.chave)) {
      aindaAqui = { valorMensal: gastoPorChave.get(info.chave) };
    }
    if (aindaAqui) {
      cortesAinda.push({ nome, valorMensal: arred(aindaAqui.valorMensal ?? aindaAqui.mensal) });
    } else {
      cortesSumiram.push({ nome, valorMensal: arred(info.valor) });
    }
  }

  const chavesAnteriores = new Set(anterior.recorrentes.map(r => r.chave));
  const novas = atual.recorrentes.filter(r => !chavesAnteriores.has(r.chave));

  return {
    mesAnterior: anterior.mes,
    assinaturas: delta('assinaturasMensal'),
    encargos: delta('encargosMensal'),
    parcelasFaltaPagar: delta('parcelasFaltaPagar'),
    gasto: delta('gastoMensal'),
    cortesSumiram,
    cortesAinda,
    economizadoComCortes: arred(cortesSumiram.reduce((s, c) => s + c.valorMensal, 0)),
    novas,
  };
}

/** Linhas da evolução, do mais antigo para o mais recente. */
export function evolucao(estado) {
  return normalizarEstado(estado).historico.map(h => ({
    mes: h.mes,
    assinaturasMensal: h.assinaturasMensal,
    encargosMensal: h.encargosMensal,
    parcelasFaltaPagar: h.parcelasFaltaPagar,
    gastoMensal: h.gastoMensal,
    cortes: (h.cortes || []).length,
  }));
}

/** Teto por categoria: quanto gastou no mês contra o limite que a pessoa definiu. */
export function avaliarTetos(categorias, tetos) {
  const t = tetos || {};
  return (categorias || [])
    .filter(c => t[c.categoria] > 0)
    .map(c => ({
      categoria: c.categoria,
      gasto: c.mensal,
      teto: +t[c.categoria],
      diferenca: arred(c.mensal - t[c.categoria]),
      estourou: c.mensal > t[c.categoria],
    }));
}

export function definirTeto(estado, categoria, valor) {
  const base = normalizarEstado(estado);
  const tetos = { ...base.tetos };
  const v = arred(valor);
  if (v > 0) tetos[categoria] = v; else delete tetos[categoria];
  return { ...base, tetos };
}

// ── Arquivo de cópia (o "salvar meu histórico") ─────────────────────────────

const ASSINATURA = 'meubalanco-raiox-mensal';

export function exportar(estado, agora = Date.now()) {
  return JSON.stringify({ tipo: ASSINATURA, ...normalizarEstado(estado), exportadoEm: agora });
}

/** Lê o arquivo de cópia. Devolve { ok, estado } ou { ok: false, mensagem }. */
export function importar(texto) {
  let dados;
  try { dados = JSON.parse(texto); } catch (e) {
    return { ok: false, mensagem: 'Este arquivo não é uma cópia do histórico do Raio-X.' };
  }
  if (!dados || dados.tipo !== ASSINATURA || !Array.isArray(dados.historico)) {
    return { ok: false, mensagem: 'Este arquivo não é uma cópia do histórico do Raio-X.' };
  }
  return { ok: true, estado: normalizarEstado(dados) };
}

/** Junta dois históricos; no mesmo mês fica o salvo por último. Tetos: os de `b` por cima. */
export function mesclar(a, b) {
  const x = normalizarEstado(a), y = normalizarEstado(b);
  const porMes = new Map();
  for (const h of [...x.historico, ...y.historico]) {
    const atual = porMes.get(h.mes);
    if (!atual || (h.salvoEm || 0) >= (atual.salvoEm || 0)) porMes.set(h.mes, h);
  }
  return {
    versao: VERSAO,
    historico: [...porMes.values()].sort((p, q) => p.mes.localeCompare(q.mes)).slice(-MAX_MESES),
    tetos: { ...x.tetos, ...y.tetos },
  };
}

/** Aceita qualquer coisa e devolve um estado válido (dado velho, corrompido ou vazio). */
export function normalizarEstado(e) {
  if (!e || typeof e !== 'object') return estadoVazio();
  const historico = Array.isArray(e.historico)
    ? e.historico.filter(h => h && /^\d{4}-\d{2}$/.test(h.mes) && Array.isArray(h.recorrentes))
      .map(h => ({ encargos: [], categorias: [], cortes: [], ...h }))
    : [];
  const tetos = e.tetos && typeof e.tetos === 'object' ? e.tetos : {};
  return { versao: VERSAO, historico, tetos };
}
