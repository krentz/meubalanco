// ── Método 30 dias — cálculos ────────────────────────────────────────────────
// Tudo puro e testado: são números que a pessoa vai usar para tomar decisão de
// dinheiro, então errar aqui é pior do que não ter a tela.
//
// Escopo deliberado: orçamento, dívidas, reserva e metas. Nada de recomendação
// de investimento específico — isso exige registro na CVM.

import { PARAMETROS } from '../config.js';
import { parseChaveMes } from './migracao.js';
import { normalizarTexto } from './valores.js';

const arred = n => Math.round(n * 100) / 100;
const arred4 = n => Math.round(n * 10000) / 10000;

// ╔══ Semana 1 — Mapear ═══════════════════════════════════════════════════════

/**
 * Categorias que entram no custo essencial — a lição da semana 3 define como
 * "aluguel, luz, água, comida, transporte, remédio". Encargos ficam porque,
 * enquanto a dívida existe, a parcela também é obrigatória.
 */
export const CATEGORIAS_ESSENCIAIS = ['Moradia', 'Mercado', 'Transporte', 'Saúde', 'Educação', 'Impostos', 'Encargos'];

/** Recorrente nessas categorias é escolha, não sobrevivência (streaming, delivery…). */
const RECORRENTE_NAO_ESSENCIAL = ['Assinaturas', 'Lazer', 'Alimentação', 'Vestuário', 'Transferências', 'Renda'];

/** Se a renda parar hoje, este gasto continua obrigatório? */
export function ehCustoEssencial(l) {
  if (!l || l.tipo !== 's') return false;
  if (CATEGORIAS_ESSENCIAIS.includes(l.categoria)) return true;
  return !!l.recorrente_id && !RECORRENTE_NAO_ESSENCIAL.includes(l.categoria);
}

/** Ordena chaves mb_AAAA_M da mais recente para a mais antiga. */
function ordenarDesc(chaves) {
  return [...chaves].sort((a, b) => {
    const x = parseChaveMes(a), y = parseChaveMes(b);
    return y.ano - x.ano || y.mes - x.mes;
  });
}

/**
 * Os meses que contam para o retrato: só os FECHADOS (anteriores ao mês de
 * `hoje`) e com algum lançamento. O mês corrente ainda está pela metade, e os
 * meses futuros só têm as parcelas que o Importar projeta — usar qualquer um
 * deles dava renda zero e "comprometimento" absurdo.
 *
 * Sem nenhum mês fechado (quem começou a lançar agora), cai para o mês
 * corrente e avisa com `mesAberto: true`. Nunca usa mês futuro.
 */
export function mesesParaRetrato(dadosPorMes = {}, { hoje = new Date(), quantidade = 3 } = {}) {
  const anoHoje = hoje.getFullYear(), mesHoje = hoje.getMonth();
  const comDados = Object.keys(dadosPorMes).filter(k => {
    const p = parseChaveMes(k);
    return p && Array.isArray(dadosPorMes[k]) && dadosPorMes[k].length > 0;
  });
  const fechados = comDados.filter(k => {
    const p = parseChaveMes(k);
    return p.ano < anoHoje || (p.ano === anoHoje && p.mes < mesHoje);
  });
  if (fechados.length) {
    return { chaves: ordenarDesc(fechados).slice(0, quantidade), mesAberto: false };
  }
  const atual = comDados.find(k => {
    const p = parseChaveMes(k);
    return p.ano === anoHoje && p.mes === mesHoje;
  });
  return { chaves: atual ? [atual] : [], mesAberto: !!atual };
}

/**
 * Retrato do mês a partir dos lançamentos do app.
 * `custoFixo` é o custo ESSENCIAL da lição da semana 3: o que a casa precisa
 * para continuar funcionando se a renda parar (ver ehCustoEssencial). O resto
 * é gasto variável.
 */
export function retratoDoMes(lancamentos = []) {
  const entradas = lancamentos.filter(l => l.tipo === 'e');
  const saidas = lancamentos.filter(l => l.tipo === 's');

  const renda = arred(entradas.reduce((s, l) => s + (+l.valor || 0), 0));
  const gasto = arred(saidas.reduce((s, l) => s + (+l.valor || 0), 0));

  const ehFixo = ehCustoEssencial;

  const custoFixo = arred(saidas.filter(ehFixo).reduce((s, l) => s + (+l.valor || 0), 0));
  const custoVariavel = arred(gasto - custoFixo);

  const porCategoria = new Map();
  for (const l of saidas) {
    const cat = l.categoria || l.descricao || 'Outros';
    const atual = porCategoria.get(cat) || { categoria: cat, total: 0, quantidade: 0 };
    atual.total += (+l.valor || 0);
    atual.quantidade += 1;
    porCategoria.set(cat, atual);
  }

  const categorias = [...porCategoria.values()]
    .map(c => ({ ...c, total: arred(c.total), pctDoGasto: gasto ? arred4(c.total / gasto) : 0 }))
    .sort((a, b) => b.total - a.total);

  return {
    renda, gasto, saldo: arred(renda - gasto),
    custoFixo, custoVariavel,
    comprometido: renda ? arred4(gasto / renda) : null,
    metaComprometido: PARAMETROS.metaRendaComprometida,
    dentroDaMeta: renda ? (gasto / renda) <= PARAMETROS.metaRendaComprometida : null,
    categorias,
    maiorCategoria: categorias[0] || null,
    quantidadeLancamentos: lancamentos.length,
  };
}

/**
 * Média dos últimos N meses FECHADOS — mais confiável que um mês solto.
 * Ver mesesParaRetrato para o que conta como mês.
 */
export function mediaMensal(dadosPorMes = {}, quantidadeMeses = 3, { hoje = new Date() } = {}) {
  const { chaves, mesAberto } = mesesParaRetrato(dadosPorMes, { hoje, quantidade: quantidadeMeses });

  if (!chaves.length) {
    return { meses: 0, chaves: [], mesAberto: false, renda: 0, gasto: 0, custoFixo: 0, custoVariavel: 0, retratos: [] };
  }

  const retratos = chaves.map(k => ({ chave: k, ...retratoDoMes(dadosPorMes[k] || []) }));
  const soma = (campo) => retratos.reduce((s, r) => s + r[campo], 0);

  return {
    meses: retratos.length,
    chaves,
    mesAberto,
    renda: arred(soma('renda') / retratos.length),
    gasto: arred(soma('gasto') / retratos.length),
    custoFixo: arred(soma('custoFixo') / retratos.length),
    custoVariavel: arred(soma('custoVariavel') / retratos.length),
    retratos,
  };
}

// ╔══ Semana 2 — Cortar ═══════════════════════════════════════════════════════

/**
 * Soma o que a pessoa marcou como cortado. `cortes` é o que a interface guarda:
 * [{ nome, valorMensal, cortado: bool }]
 */
export function resultadoDosCortes(cortes = []) {
  const validos = cortes.filter(c => c && Number.isFinite(+c.valorMensal) && +c.valorMensal > 0);
  const cortados = validos.filter(c => c.cortado === true);
  const mensal = arred(cortados.reduce((s, c) => s + +c.valorMensal, 0));
  const disponivel = arred(validos.reduce((s, c) => s + +c.valorMensal, 0));
  return {
    mensal,
    anual: arred(mensal * 12),
    quantidade: cortados.length,
    quantidadeAvaliada: validos.length,
    disponivelMensal: disponivel,
    pctAproveitado: disponivel ? arred4(mensal / disponivel) : 0,
    itens: cortados.map(c => ({ nome: c.nome, valorMensal: arred(+c.valorMensal) })),
  };
}

/** O que nunca entra na lista de corte: não dá para "cancelar" o aluguel. */
const NAO_CORTAVEL = ['Moradia', 'Mercado', 'Impostos', 'Transferências', 'Renda'];

/**
 * Candidatos a corte a partir dos lançamentos: juros/multa/tarifa (o corte nº 1
 * da lição), assinaturas, lazer e o que for recorrente fora das contas da casa.
 */
export function candidatosACorte(lancamentos = []) {
  const mapa = new Map();
  for (const l of lancamentos) {
    if (l.tipo !== 's') continue;
    if (NAO_CORTAVEL.includes(l.categoria)) continue;
    const ehCandidato = !!l.recorrente_id ||
      ['Assinaturas', 'Lazer', 'Encargos'].includes(l.categoria);
    if (!ehCandidato) continue;
    const nome = (l.descricao || l.categoria || '').trim();
    if (!nome) continue;
    const chave = normalizarTexto(nome);
    const atual = mapa.get(chave);
    if (!atual || +l.valor > atual.valorMensal) {
      mapa.set(chave, { nome, valorMensal: arred(+l.valor || 0), recorrente: !!l.recorrente_id });
    }
  }
  return [...mapa.values()].sort((a, b) => b.valorMensal - a.valorMensal);
}

// ╔══ Semana 3 — Reserva de emergência ════════════════════════════════════════

/**
 * Meta de reserva em MESES DE CUSTO FIXO — não em múltiplo da renda. É o número
 * que importa: a reserva tem que cobrir o que você precisa pagar se a renda
 * parar, não o seu padrão de vida inteiro.
 */
export function calcularReserva({
  custoFixoMensal = 0,
  reservaAtual = 0,
  aporteMensal = 0,
  mesesMinimo = PARAMETROS.reservaMesesMinimo,
  mesesIdeal = PARAMETROS.reservaMesesIdeal,
} = {}) {
  const custo = Math.max(0, +custoFixoMensal || 0);
  const atual = Math.max(0, +reservaAtual || 0);
  const aporte = Math.max(0, +aporteMensal || 0);

  const metaMinima = arred(custo * mesesMinimo);
  const metaIdeal = arred(custo * mesesIdeal);

  const faltaMinima = arred(Math.max(0, metaMinima - atual));
  const faltaIdeal = arred(Math.max(0, metaIdeal - atual));

  // Sem aporte, não há prazo — devolve null em vez de Infinity, para a
  // interface dizer "defina um aporte" em vez de mostrar "∞ meses".
  const prazo = (falta) => {
    if (falta <= 0) return 0;
    if (aporte <= 0) return null;
    return Math.ceil(falta / aporte);
  };

  return {
    custoFixoMensal: arred(custo),
    reservaAtual: arred(atual),
    aporteMensal: arred(aporte),
    mesesMinimo, mesesIdeal,
    metaMinima, metaIdeal,
    faltaMinima, faltaIdeal,
    mesesParaMinima: prazo(faltaMinima),
    mesesParaIdeal: prazo(faltaIdeal),
    // Quantos meses de custo fixo a reserva de hoje já cobre.
    mesesCobertos: custo > 0 ? arred(atual / custo) : 0,
    pctMinima: metaMinima > 0 ? Math.min(1, arred4(atual / metaMinima)) : (atual > 0 ? 1 : 0),
    pctIdeal: metaIdeal > 0 ? Math.min(1, arred4(atual / metaIdeal)) : (atual > 0 ? 1 : 0),
    atingiuMinima: atual >= metaMinima && metaMinima > 0,
    atingiuIdeal: atual >= metaIdeal && metaIdeal > 0,
  };
}

// ╔══ Semana 4 — Plano de quitação ════════════════════════════════════════════

const MAX_MESES = 600; // trava de segurança: 50 anos
const normalizarDivida = (d, i) => ({
  id: d.id != null ? d.id : 'd' + i,
  nome: (d.nome || `Dívida ${i + 1}`).trim(),
  saldo: Math.max(0, +d.saldo || 0),
  jurosMensal: Math.max(0, +d.jurosMensal || 0),
  parcelaMinima: Math.max(0, +d.parcelaMinima || 0),
});

/**
 * Simula a quitação.
 *
 * Modelo: o orçamento mensal total fica CONSTANTE (soma de todas as parcelas
 * mínimas originais + aporte extra). Quando uma dívida morre, a parcela dela
 * rola para a próxima da fila — é exatamente o efeito "bola de neve".
 *
 * @param {Array} dividas  [{ nome, saldo, jurosMensal, parcelaMinima }]
 *                         jurosMensal é decimal: 0.05 = 5% ao mês.
 * @param {object} opcoes  { metodo: 'bola-de-neve'|'avalanche', aporteExtraMensal }
 */
export function planoQuitacao(dividas = [], { metodo = 'bola-de-neve', aporteExtraMensal = 0 } = {}) {
  const lista = dividas.map(normalizarDivida).filter(d => d.saldo > 0);

  if (!lista.length) {
    return {
      metodo, ordem: [], meses: 0, totalJuros: 0, totalPago: 0,
      orcamentoMensal: arred(Math.max(0, +aporteExtraMensal || 0)),
      cronograma: [], quitaTudo: true, vazio: true,
    };
  }

  // A ordem é a única diferença entre os dois métodos.
  const ordem = [...lista].sort((a, b) =>
    metodo === 'avalanche'
      ? (b.jurosMensal - a.jurosMensal) || (a.saldo - b.saldo)
      : (a.saldo - b.saldo) || (b.jurosMensal - a.jurosMensal)
  );

  const extra = Math.max(0, +aporteExtraMensal || 0);
  const orcamentoMensal = arred(lista.reduce((s, d) => s + d.parcelaMinima, 0) + extra);

  const saldos = new Map(lista.map(d => [d.id, d.saldo]));
  const jurosPagos = new Map(lista.map(d => [d.id, 0]));
  const quitadaEm = new Map();
  const cronograma = [];

  let mes = 0, totalJuros = 0, totalPago = 0;

  while ([...saldos.values()].some(s => s > 0.005) && mes < MAX_MESES) {
    mes += 1;

    // 1. Juros do mês sobre o saldo devedor.
    let jurosDoMes = 0;
    for (const d of lista) {
      const s = saldos.get(d.id);
      if (s <= 0) continue;
      const j = s * d.jurosMensal;
      saldos.set(d.id, s + j);
      jurosPagos.set(d.id, jurosPagos.get(d.id) + j);
      jurosDoMes += j;
    }
    totalJuros += jurosDoMes;

    // 2. Parcelas mínimas das dívidas ainda vivas.
    let disponivel = orcamentoMensal;
    for (const d of lista) {
      const s = saldos.get(d.id);
      if (s <= 0 || disponivel <= 0) continue;
      const pago = Math.min(d.parcelaMinima, s, disponivel);
      saldos.set(d.id, s - pago);
      disponivel -= pago;
    }

    // 3. O que sobrou ataca a fila, na ordem do método.
    for (const d of ordem) {
      if (disponivel <= 0.005) break;
      const s = saldos.get(d.id);
      if (s <= 0) continue;
      const pago = Math.min(disponivel, s);
      saldos.set(d.id, s - pago);
      disponivel -= pago;
    }

    const pagoNoMes = arred(orcamentoMensal - disponivel);
    totalPago += pagoNoMes;

    for (const d of lista) {
      if (saldos.get(d.id) <= 0.005 && !quitadaEm.has(d.id)) quitadaEm.set(d.id, mes);
    }

    cronograma.push({
      mes,
      juros: arred(jurosDoMes),
      pago: pagoNoMes,
      saldoTotal: arred([...saldos.values()].reduce((s, v) => s + Math.max(0, v), 0)),
      quitadas: lista.filter(d => quitadaEm.get(d.id) === mes).map(d => d.nome),
    });

    // Trava de dívida impagável: se o saldo total não caiu nada em 6 meses, o
    // orçamento não cobre os juros e a simulação nunca terminaria. Usamos a
    // TENDÊNCIA do saldo (e não "pago <= juros" de um mês só) para que os dois
    // métodos parem no mesmo ponto — comparar simulações de durações
    // diferentes daria uma economia de juros completamente falsa.
    if (cronograma.length > 6) {
      const agora = cronograma[cronograma.length - 1].saldoTotal;
      const seisMesesAtras = cronograma[cronograma.length - 7].saldoTotal;
      if (agora >= seisMesesAtras - 0.01) break;
    }
  }

  const quitaTudo = [...saldos.values()].every(s => s <= 0.005);

  return {
    metodo,
    orcamentoMensal,
    aporteExtraMensal: arred(extra),
    ordem: ordem.map((d, i) => ({
      posicao: i + 1,
      id: d.id, nome: d.nome,
      saldo: arred(d.saldo),
      jurosMensal: d.jurosMensal,
      jurosAnualAprox: arred4(Math.pow(1 + d.jurosMensal, 12) - 1),
      parcelaMinima: arred(d.parcelaMinima),
      jurosPagos: arred(jurosPagos.get(d.id)),
      quitadaNoMes: quitadaEm.get(d.id) || null,
      // Juros acima do limite tratado como "caríssimo" — prioridade real.
      jurosAlto: d.jurosMensal >= PARAMETROS.jurosAltoMensal,
    })),
    meses: quitaTudo ? mes : null,
    totalJuros: arred(totalJuros),
    totalPago: arred(totalPago),
    saldoRestante: arred([...saldos.values()].reduce((s, v) => s + Math.max(0, v), 0)),
    cronograma,
    quitaTudo,
    // Só avisa quando realmente não fecha: orçamento menor que os juros.
    alerta: quitaTudo ? null
      : 'Com este orçamento mensal a dívida não chega a ser quitada: o valor pago ' +
        'não cobre nem os juros. É preciso aumentar o aporte ou renegociar a taxa.',
  };
}

/** Roda os dois métodos e diz qual sai mais barato e por quanto. */
export function compararMetodos(dividas = [], { aporteExtraMensal = 0 } = {}) {
  const bolaDeNeve = planoQuitacao(dividas, { metodo: 'bola-de-neve', aporteExtraMensal });
  const avalanche = planoQuitacao(dividas, { metodo: 'avalanche', aporteExtraMensal });

  const ambosQuitam = bolaDeNeve.quitaTudo && avalanche.quitaTudo;

  // Se o orçamento não quita a dívida, comparar juros totais não significa
  // nada: cada simulação parou num ponto arbitrário. O conselho passa a ser
  // outro — e é a avalanche, porque segurar a taxa mais alta é a única saída.
  if (!ambosQuitam) {
    return {
      bolaDeNeve, avalanche,
      economiaAvalanche: null,
      mesesDiferenca: null,
      comparavel: false,
      recomendado: 'avalanche',
      explicacao: 'Com este orçamento a dívida não chega a ser quitada: os juros crescem mais ' +
        'rápido do que o pagamento. Antes de escolher método, é preciso aumentar o valor mensal ' +
        'ou renegociar a taxa. Enquanto isso, ataque primeiro a dívida de juro mais alto ' +
        '(avalanche) — é o que freia o crescimento.',
    };
  }

  const economia = arred(bolaDeNeve.totalJuros - avalanche.totalJuros);
  const mesesDiferenca = bolaDeNeve.meses - avalanche.meses;
  // Diferença irrelevante: não vale empurrar o método "ótimo" por R$ 20.
  const relevante = economia > Math.max(50, bolaDeNeve.totalJuros * 0.02);

  return {
    bolaDeNeve, avalanche,
    economiaAvalanche: economia,
    mesesDiferenca,
    comparavel: true,
    recomendado: relevante ? 'avalanche' : 'bola-de-neve',
    explicacao: relevante
      ? `A avalanche economiza R$ ${economia.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ` +
        `em juros${mesesDiferenca > 0 ? ` e termina ${mesesDiferenca} ${mesesDiferenca === 1 ? 'mês' : 'meses'} antes` : ''}, ` +
        `porque ataca primeiro a dívida mais cara. A bola de neve quita a primeira dívida mais ` +
        `rápido e dá sensação de progresso — se manter a motivação é o seu problema, ela pode ` +
        `valer mais do que a diferença.`
      : `Os dois métodos custam praticamente o mesmo aqui (diferença de ` +
        `R$ ${Math.abs(economia).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ` +
        `em juros). Vá pela bola de neve: quitar a primeira dívida mais rápido ajuda a manter o ritmo.`,
  };
}

// ╔══ Progresso ═══════════════════════════════════════════════════════════════

export const SEMANAS = [
  { numero: 1, chave: 'mapear',  nome: 'Mapear',  objetivo: 'Saber exatamente para onde vai o seu dinheiro.' },
  { numero: 2, chave: 'cortar',  nome: 'Cortar',  objetivo: 'Tirar do orçamento o que não devolve nada.' },
  { numero: 3, chave: 'reserva', nome: 'Reserva', objetivo: 'Montar o colchão que te tira do sufoco.' },
  { numero: 4, chave: 'plano',   nome: 'Plano',   objetivo: 'Sair das dívidas com uma ordem definida.' },
];

export function estadoInicial() {
  return { tarefas: {}, semanasConcluidas: [], cortes: [], reserva: {}, dividas: [], iniciadoEm: null };
}

/** Uma semana libera quando TODAS as anteriores foram concluídas. */
export function semanaLiberada(numero, estado = estadoInicial()) {
  if (numero <= 1) return true;
  const concluidas = new Set(estado.semanasConcluidas || []);
  for (let n = 1; n < numero; n++) if (!concluidas.has(n)) return false;
  return true;
}

export function tarefasDaSemana(numero, conteudo) {
  const s = (conteudo || []).find(c => c.numero === numero);
  return s ? s.tarefas : [];
}

/** Semana concluída = todas as tarefas marcadas. */
export function semanaCompleta(numero, estado, conteudo) {
  const tarefas = tarefasDaSemana(numero, conteudo);
  if (!tarefas.length) return false;
  return tarefas.every((_, i) => estado.tarefas && estado.tarefas[`${numero}.${i}`] === true);
}

export function calcularProgresso(estado = estadoInicial(), conteudo = []) {
  const totalTarefas = conteudo.reduce((s, c) => s + c.tarefas.length, 0);
  const feitas = Object.values(estado.tarefas || {}).filter(v => v === true).length;
  const concluidas = (estado.semanasConcluidas || []).filter(n => n >= 1 && n <= SEMANAS.length);

  const semanas = SEMANAS.map(s => ({
    ...s,
    liberada: semanaLiberada(s.numero, estado),
    concluida: concluidas.includes(s.numero),
    completa: semanaCompleta(s.numero, estado, conteudo),
    tarefasFeitas: tarefasDaSemana(s.numero, conteudo)
      .filter((_, i) => estado.tarefas && estado.tarefas[`${s.numero}.${i}`] === true).length,
    tarefasTotal: tarefasDaSemana(s.numero, conteudo).length,
  }));

  const atual = semanas.find(s => s.liberada && !s.concluida) || semanas[semanas.length - 1];

  return {
    totalTarefas,
    tarefasFeitas: Math.min(feitas, totalTarefas),
    semanasConcluidas: concluidas.length,
    pct: totalTarefas ? arred4(Math.min(feitas, totalTarefas) / totalTarefas) : 0,
    pctSemanas: arred4(concluidas.length / SEMANAS.length),
    semanaAtual: atual ? atual.numero : 1,
    semanas,
    finalizado: concluidas.length === SEMANAS.length,
  };
}

/** Marca/desmarca uma tarefa e conclui a semana automaticamente quando fecha. */
export function alternarTarefa(estado, numeroSemana, indice, conteudo) {
  const novo = {
    ...estado,
    tarefas: { ...(estado.tarefas || {}) },
    semanasConcluidas: [...(estado.semanasConcluidas || [])],
  };
  const chave = `${numeroSemana}.${indice}`;
  novo.tarefas[chave] = !novo.tarefas[chave];
  if (!novo.iniciadoEm) novo.iniciadoEm = new Date().toISOString();

  // Concluiu uma vez, fica concluída: desmarcar uma tarefa da semana 1 depois
  // não pode trancar de novo as semanas 2 a 4 que a pessoa já está fazendo.
  const completa = semanaCompleta(numeroSemana, novo, conteudo);
  if (completa && !novo.semanasConcluidas.includes(numeroSemana)) novo.semanasConcluidas.push(numeroSemana);
  novo.semanasConcluidas.sort((a, b) => a - b);

  return novo;
}
