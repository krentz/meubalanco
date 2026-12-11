// ── Raio-X da Fatura — montagem do relatório ─────────────────────────────────
// Orquestra os detectores e devolve UM objeto com o relatório inteiro. Puro:
// recebe texto, devolve dados. Nenhuma chamada de rede, nenhum acesso a DOM,
// nenhuma gravação — o arquivo do cliente não sai do aparelho dele.

import { lerExtrato, mesesCobertos } from './extrato.js';
import { categorizarTransacoes, totaisPorCategoria, totaisPorEstabelecimento } from './categorias.js';
import { detectarAssinaturas } from './assinaturas.js';
import { detectarParcelas } from './parcelas.js';
import { detectarEncargos } from './encargos.js';
import { FATORES_ECONOMIA } from '../config.js';

const arred = n => Math.round(n * 100) / 100;

const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const rotuloMes = (iso) => {
  const [a, m] = iso.split('-');
  return `${MESES_PT[+m - 1]} de ${a}`;
};

/**
 * Gera o relatório completo.
 * @param {string} texto    conteúdo do CSV/OFX (ignorado quando vem `opcoes.leitura`)
 * @param {object} opcoes   { mapa, inverterSinal, regrasUsuario, fatores, leitura }
 */
export function gerarRaioX(texto, opcoes = {}) {
  // O PDF chega já lido (pdf.js + fatura-pdf.js); CSV e OFX chegam como texto.
  const leitura = opcoes.leitura || lerExtrato(texto, opcoes);
  if (!leitura.ok) {
    return { ok: false, precisaMapeamento: !!leitura.precisaMapeamento, leitura, mensagem: leitura.mensagem };
  }

  const transacoes = categorizarTransacoes(leitura.transacoes, opcoes.regrasUsuario || []);
  const meses = mesesCobertos(transacoes);

  const assinaturas = detectarAssinaturas(transacoes, { mesesCobertos: meses });
  const parcelas = detectarParcelas(transacoes);
  const encargos = detectarEncargos(transacoes);

  const saidas = transacoes.filter(t => t.valor < 0);
  const entradas = transacoes.filter(t => t.valor > 0);
  const totalSaidas = arred(saidas.reduce((s, t) => s + Math.abs(t.valor), 0));
  const totalEntradas = arred(entradas.reduce((s, t) => s + t.valor, 0));
  const qtdMeses = Math.max(1, meses.length);

  const resumo = {
    banco: leitura.banco || null,
    documento: leitura.documento || null,
    formato: leitura.formato,
    transacoes: transacoes.length,
    ignoradas: leitura.ignoradas || 0,
    meses,
    qtdMeses,
    periodo: meses.length
      ? (meses.length === 1 ? rotuloMes(meses[0]) : `${rotuloMes(meses[0])} a ${rotuloMes(meses[meses.length - 1])}`)
      : null,
    primeiraData: transacoes.length ? transacoes[0].data : null,
    ultimaData: transacoes.length ? transacoes[transacoes.length - 1].data : null,
    totalSaidas,
    totalEntradas,
    mediaMensalSaidas: arred(totalSaidas / qtdMeses),
  };

  const economia = estimarEconomia({ assinaturas, encargos, qtdMeses, fatores: opcoes.fatores });

  const relatorio = {
    ok: true,
    geradoEm: null, // preenchido pela interface; manter puro facilita o teste
    resumo,
    assinaturas,
    parcelas,
    encargos,
    categorias: totaisPorCategoria(saidas),
    estabelecimentos: totaisPorEstabelecimento(saidas, 10),
    economia,
    transacoes,
  };

  relatorio.previa = montarPrevia(relatorio);
  relatorio.card = montarCard(relatorio);
  return relatorio;
}

/**
 * Estimativa de quanto dá para cortar por mês. Conservadora e com as contas
 * abertas: cada componente diz de onde veio e com que fator entrou.
 */
export function estimarEconomia({ assinaturas, encargos, qtdMeses = 1, fatores = FATORES_ECONOMIA }) {
  const f = { ...FATORES_ECONOMIA, ...(fatores || {}) };
  const componentes = [];

  // Encargos são dinheiro jogado fora — entram por mês, não pelo total do arquivo.
  const encargosMensal = arred(encargos.total / Math.max(1, qtdMeses));
  if (encargosMensal > 0) {
    componentes.push({
      id: 'encargos',
      rotulo: 'Juros, multas, IOF e tarifas',
      valorEncontrado: encargosMensal,
      fator: f.encargos,
      valorConsiderado: arred(encargosMensal * f.encargos),
      nota: 'Some zero aqui pagando a fatura integral e em dia. É o corte mais rápido que existe.',
    });
  }

  if (assinaturas.totalMensal > 0) {
    componentes.push({
      id: 'assinaturas',
      rotulo: 'Assinaturas e cobranças recorrentes',
      valorEncontrado: assinaturas.totalMensal,
      fator: f.assinaturas,
      valorConsiderado: arred(assinaturas.totalMensal * f.assinaturas),
      nota: `Encontramos ${assinaturas.quantidade} ${assinaturas.quantidade === 1 ? 'cobrança' : 'cobranças'} recorrentes. ` +
            `A estimativa considera ${Math.round(f.assinaturas * 100)}% delas, porque na prática você mantém algumas.`,
    });
  }

  const mensal = arred(componentes.reduce((s, c) => s + c.valorConsiderado, 0));
  const potencialMaximo = arred(componentes.reduce((s, c) => s + c.valorEncontrado, 0));

  return {
    mensal,
    anual: arred(mensal * 12),
    potencialMaximoMensal: potencialMaximo,
    potencialMaximoAnual: arred(potencialMaximo * 12),
    componentes,
    temAchado: mensal > 0,
  };
}

/**
 * Prévia grátis: SÓ totais. Nenhum nome de estabelecimento, nenhum item.
 * É o que a pessoa vê antes de comprar o Raio-X.
 */
export function montarPrevia(relatorio) {
  const { resumo, assinaturas, parcelas, encargos, economia } = relatorio;
  return {
    periodo: resumo.periodo,
    qtdMeses: resumo.qtdMeses,
    transacoes: resumo.transacoes,
    banco: resumo.banco,
    totalSaidas: resumo.totalSaidas,
    assinaturas: { quantidade: assinaturas.quantidade, totalMensal: assinaturas.totalMensal, totalAnual: assinaturas.totalAnual },
    parcelas: { quantidade: parcelas.quantidade, totalMensal: parcelas.totalMensal, faltaPagarTotal: parcelas.faltaPagarTotal },
    encargos: { quantidade: encargos.quantidade, total: encargos.total, projecaoAnual: encargos.projecaoAnual },
    economia: { mensal: economia.mensal, anual: economia.anual },
    // Quantos itens o relatório completo destrava, para a pessoa saber o que ganha.
    itensNoRelatorioCompleto:
      assinaturas.quantidade + parcelas.quantidade + encargos.quantidade + relatorio.categorias.length,
  };
}

/**
 * Card de compartilhamento. Regra dura: NADA que identifique a pessoa ou onde
 * ela compra. Sem nome de estabelecimento, sem data exata, sem nome de banco,
 * sem número de conta. Só os valores agregados.
 */
export function montarCard(relatorio) {
  const { assinaturas, encargos, economia, resumo } = relatorio;
  const linhas = [];
  if (assinaturas.totalMensal > 0) {
    linhas.push({
      rotulo: assinaturas.quantidade === 1 ? '1 assinatura' : `${assinaturas.quantidade} assinaturas`,
      valor: assinaturas.totalMensal, sufixo: '/mês',
    });
  }
  if (encargos.total > 0) {
    linhas.push({ rotulo: 'Juros e tarifas', valor: encargos.total, sufixo: '' });
  }
  if (relatorio.parcelas.faltaPagarTotal > 0) {
    linhas.push({ rotulo: 'Parcelas a vencer', valor: relatorio.parcelas.faltaPagarTotal, sufixo: '' });
  }

  const card = {
    titulo: 'Meu Raio-X da Fatura',
    destaqueValor: economia.anual,
    destaqueTexto: economia.anual > 0
      ? `Descobri R$ ${fmtBR(economia.anual)} por ano escondidos na minha fatura.`
      : 'Analisei minha fatura e ela está enxuta.',
    linhas,
    rodape: resumo.qtdMeses === 1
      ? 'Análise de 1 mês de fatura'
      : `Análise de ${resumo.qtdMeses} meses de fatura`,
    marca: 'meubalanco.web.app/raio-x',
  };

  // `semDadosSensiveis` era um literal `true` — um comentário fingindo ser
  // asserção. Se alguém acrescentasse um campo ao card amanhã, a flag
  // continuaria dizendo que está tudo limpo. Agora é uma VERIFICAÇÃO de
  // verdade, feita contra as transações do próprio relatório.
  card.semDadosSensiveis = verificarCardAnonimo(card, relatorio);
  return card;
}

/**
 * Confere que o card é anônimo.
 *
 * Verifica a ESTRUTURA, não semelhança de texto. A primeira versão desta função
 * comparava palavra por palavra contra as descrições das transações, e dava
 * falso positivo bobo: "Juros e tarifas" é rótulo fixo nosso, e "JUROS" também
 * aparece na descrição "Juros de rotativo" do extrato — o card era acusado de
 * vazar um dado que ele mesmo não tirou de lá.
 *
 * A invariante de verdade é outra: TODO texto do card tem que sair de um molde
 * conhecido. Se alguém acrescentar um campo ou um rótulo novo — por exemplo o
 * nome de um estabelecimento —, ele não casa com molde nenhum e a verificação
 * falha. É isso que faz esta função valer algo.
 */
const MOLDES_ROTULO = [
  /^\d+ assinaturas?$/,
  /^Juros e tarifas$/,
  /^Parcelas a vencer$/,
];
const MOLDES_DESTAQUE = [
  /^Descobri R\$ [\d.,]+ por ano escondidos na minha fatura\.$/,
  /^Analisei minha fatura e ela está enxuta\.$/,
];
const MOLDE_RODAPE = /^Análise de \d+ (mês|meses) de fatura$/;
const CAMPOS_ESPERADOS = ['titulo', 'destaqueValor', 'destaqueTexto', 'linhas', 'rodape', 'marca', 'semDadosSensiveis'];
const TEM_DATA = /\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}/;

export function verificarCardAnonimo(card, relatorio) {
  if (!card) return false;

  // Nenhum campo fora do conjunto previsto.
  for (const chave of Object.keys(card)) {
    if (!CAMPOS_ESPERADOS.includes(chave)) return false;
  }

  if (card.titulo !== 'Meu Raio-X da Fatura') return false;
  if (card.marca !== 'meubalanco.web.app/raio-x') return false;
  if (!MOLDE_RODAPE.test(String(card.rodape || ''))) return false;
  if (!MOLDES_DESTAQUE.some(m => m.test(String(card.destaqueTexto || '')))) return false;
  if (typeof card.destaqueValor !== 'number') return false;

  if (!Array.isArray(card.linhas)) return false;
  for (const l of card.linhas) {
    if (!l || typeof l.valor !== 'number') return false;
    if (!MOLDES_ROTULO.some(m => m.test(String(l.rotulo || '')))) return false;
    if (!['', '/mês'].includes(String(l.sufixo ?? ''))) return false;
    for (const chave of Object.keys(l)) {
      if (!['rotulo', 'valor', 'sufixo'].includes(chave)) return false;
    }
  }

  // Cinto de segurança: nenhuma data e nenhum nome de banco em texto nenhum.
  const texto = JSON.stringify(card);
  if (TEM_DATA.test(texto)) return false;
  const banco = relatorio && relatorio.resumo && relatorio.resumo.banco;
  if (banco && texto.toUpperCase().includes(String(banco).toUpperCase())) return false;

  return true;
}

export function fmtBR(n) {
  return (Math.round((Number(n) || 0) * 100) / 100)
    .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
