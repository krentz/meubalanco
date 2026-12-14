// ── Detecção de assinaturas e cobranças recorrentes ──────────────────────────
// Duas estratégias, porque dependem do que o arquivo permite afirmar:
//
//   1. ARQUIVO COM VÁRIOS MESES → evidência de verdade: mesmo estabelecimento,
//      valor parecido, em meses diferentes. Confiança ALTA.
//   2. ARQUIVO COM UM MÊS SÓ → não existe repetição para observar. Caímos no
//      reconhecimento por catálogo (Netflix, Spotify, academia...) e por
//      palavra-chave ("assinatura", "mensalidade", "plano"). Confiança MÉDIA.
//
// A diferença é explicitada no relatório: prometer "detectamos recorrência" com
// um mês de fatura seria mentira.

import { normalizarTexto } from './valores.js';
import { descricaoSemParcela, extrairParcela } from './parcelas.js';
import { classificarEncargo } from './encargos.js';

/** Estabelecimentos que são assinatura por natureza. */
const CATALOGO_ASSINATURAS = [
  'NETFLIX', 'SPOTIFY', 'AMAZON PRIME', 'PRIME VIDEO', 'DISNEY', 'STAR PLUS',
  'HBO', 'GLOBOPLAY', 'PARAMOUNT', 'APPLE COM', 'APPLE TV', 'ITUNES', 'ICLOUD',
  'GOOGLE ONE', 'GOOGLE STORAGE', 'YOUTUBE PREMIUM', 'YOUTUBE MUSIC', 'DEEZER',
  'TIDAL', 'KINDLE', 'AUDIBLE', 'CRUNCHYROLL', 'DROPBOX', 'NOTION', 'CANVA',
  'ADOBE', 'MICROSOFT 365', 'OFFICE 365', 'CHATGPT', 'OPENAI', 'CLAUDE AI',
  'GITHUB', 'LINKEDIN PREMIUM', 'DUOLINGO', 'STRAVA', 'PLAYSTATION PLUS',
  'XBOX GAME PASS', 'NINTENDO SWITCH ONLINE', 'TWITCH', 'PATREON', 'SMART FIT',
  'BLUEFIT', 'SELFIT', 'PANOBIANCO', 'GYMPASS', 'TOTALPASS', 'WELLHUB',
  'UNIMED', 'AMIL', 'HAPVIDA', 'SULAMERICA', 'BRADESCO SAUDE', 'PORTO SEGURO',
  'SEGURO', 'CONSORCIO', 'IFOOD CLUB', 'RAPPI PRIME', 'UBER ONE', 'MERCADO PONTOS',
];

const PALAVRAS_RECORRENCIA = [
  'ASSINATURA', 'MENSALIDADE', 'PLANO MENSAL', 'PLANO ANUAL', 'RECORRENTE',
  'SUBSCRIPTION', 'MEMBERSHIP', 'DEBITO AUTOMATICO', 'MENSAL',
];

/** Agrupa pelo estabelecimento, ignorando sufixo de parcela e números soltos. */
export function chaveEstabelecimento(descricao) {
  let s = normalizarTexto(descricaoSemParcela(descricao));
  s = s
    .replace(/\b(COMPRA|PAGAMENTO|DEBITO|CREDITO|NO DEBITO|NO CREDITO|AUTOMATICO|CARTAO|PIX|TED|DOC|ENVIADO|ENVIADA|RECEBIDO|RECEBIDA|TRANSFERENCIA|PARCELA|PARC)\b/g, ' ')
    .replace(/\b\d{4,}\b/g, ' ')      // ids e números de documento
    .replace(/\s+/g, ' ')
    .trim();
  return s || normalizarTexto(descricao);
}

const noCatalogo = (chave) => CATALOGO_ASSINATURAS.find(c => chave.includes(c)) || null;
const temPalavraRecorrencia = (chave) => PALAVRAS_RECORRENCIA.find(p => chave.includes(p)) || null;

/**
 * Valores "parecidos": tolerância de 10% ou R$ 2,00, o que for maior.
 * Cobre reajuste pequeno e variação de câmbio em assinatura em dólar.
 */
export function valoresParecidos(a, b, { toleranciaPct = 0.10, toleranciaAbs = 2 } = {}) {
  const x = Math.abs(a), z = Math.abs(b);
  const limite = Math.max(toleranciaAbs, Math.max(x, z) * toleranciaPct);
  return Math.abs(x - z) <= limite;
}

/**
 * @param {Array} transacoes  transações normalizadas (saídas com valor negativo)
 * @param {object} opcoes     { mesesCobertos: string[] }
 */
export function detectarAssinaturas(transacoes, { mesesCobertos = [] } = {}) {
  const gastos = transacoes.filter(t => t.valor < 0);
  const multiMes = mesesCobertos.length >= 2;

  // Agrupa por estabelecimento.
  const grupos = new Map();
  for (const t of gastos) {
    // Parcelado não é assinatura: é uma compra única dividida. Fica de fora
    // para não inflar o total "mensal recorrente".
    if (extrairParcela(t.descricao)) continue;
    // Encargo (juros, anuidade, seguro embutido...) já aparece em "Juros e
    // tarifas". Contar de novo aqui duplicava o item na lista de cortes.
    if (classificarEncargo(t.descricao)) continue;
    const chave = chaveEstabelecimento(t.descricao);
    if (!chave) continue;
    if (!grupos.has(chave)) grupos.set(chave, { chave, exemplo: t.descricao, lancamentos: [] });
    grupos.get(chave).lancamentos.push(t);
  }

  const itens = [];

  for (const g of grupos.values()) {
    const meses = [...new Set(g.lancamentos.map(l => l.data.slice(0, 7)))].sort();
    const valores = g.lancamentos.map(l => Math.abs(l.valor));
    const valorTipico = mediana(valores);

    let confianca = null;
    let motivo = '';

    // 1. Evidência observada: apareceu em 2+ meses com valor parecido.
    if (multiMes && meses.length >= 2) {
      const consistentes = valores.filter(v => valoresParecidos(v, valorTipico)).length;
      if (consistentes >= 2) {
        confianca = meses.length >= 3 ? 'alta' : 'media';
        motivo = `cobrado em ${meses.length} ${meses.length === 1 ? 'mês' : 'meses'} com valor parecido`;
      }
    }

    // 2. Reconhecimento por catálogo / palavra-chave.
    if (!confianca) {
      const cat = noCatalogo(g.chave);
      const palavra = temPalavraRecorrencia(g.chave);
      if (cat) {
        confianca = multiMes ? 'media' : 'media';
        motivo = 'serviço de assinatura conhecido';
      } else if (palavra) {
        confianca = 'media';
        motivo = `a descrição diz "${palavra.toLowerCase()}"`;
      }
    }

    if (!confianca) continue;

    itens.push({
      estabelecimento: limpar(g.exemplo),
      chave: g.chave,
      valorMensal: arred(valorTipico),
      valorAnual: arred(valorTipico * 12),
      cobrancas: g.lancamentos.length,
      meses,
      mesesObservados: meses.length,
      confianca,
      motivo,
      ultimaData: meses[meses.length - 1] || null,
    });
  }

  itens.sort((a, b) => b.valorMensal - a.valorMensal);

  const totalMensal = arred(itens.reduce((s, i) => s + i.valorMensal, 0));
  const confirmadas = itens.filter(i => i.confianca === 'alta');

  return {
    itens,
    quantidade: itens.length,
    totalMensal,
    totalAnual: arred(totalMensal * 12),
    // Subconjunto com evidência de repetição de verdade.
    totalMensalConfirmado: arred(confirmadas.reduce((s, i) => s + i.valorMensal, 0)),
    quantidadeConfirmada: confirmadas.length,
    // Diz à interface o que ela PODE afirmar.
    baseDeEvidencia: multiMes ? 'varios-meses' : 'um-mes',
    aviso: multiMes ? null
      : 'O arquivo cobre um mês só, então não é possível observar repetição. ' +
        'As assinaturas abaixo foram identificadas pelo nome do serviço. ' +
        'Envie 2 ou 3 meses para uma leitura mais precisa.',
  };
}

function mediana(ns) {
  if (!ns.length) return 0;
  const s = [...ns].sort((a, b) => a - b);
  const meio = Math.floor(s.length / 2);
  return s.length % 2 ? s[meio] : (s[meio - 1] + s[meio]) / 2;
}

const limpar = s => String(s ?? '').trim();
const arred = n => Math.round(n * 100) / 100;
