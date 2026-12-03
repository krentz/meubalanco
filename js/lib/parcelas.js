// ── Detecção de compras parceladas ───────────────────────────────────────────
// Na fatura, parcela aparece como "3/10", "PARC 02/12", "PARCELA 2 DE 6".
// O risco é confundir com data: "02/12" pode ser 2 de dezembro. Por isso o
// padrão só é aceito com palavra-chave de parcela OU no fim da descrição, e
// nunca quando faz parte de uma data completa (02/12/2026).

import { normalizarTexto, parseData } from './valores.js';

const TOTAL_MAXIMO = 72; // acima disso não é parcelamento de cartão, é ruído

/**
 * Extrai a parcela de uma descrição.
 * @returns {{atual:number, total:number, confianca:'alta'|'media', trecho:string}|null}
 */
export function extrairParcela(descricao) {
  const bruto = String(descricao ?? '');
  if (!bruto.trim()) return null;
  // Normalização que PRESERVA a barra: normalizarTexto() a trocaria por espaço
  // e "PARC 02/12" deixaria de casar com a regra de palavra-chave.
  const texto = bruto
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\/ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // "PARCELA 2 DE 6", "PARC 02/12", "PARC 02 12" — com palavra-chave é certeza.
  let m = /\b(?:PARC(?:ELA)?|PARCELADO)\s*(\d{1,2})\s*(?:\/|DE|\s)\s*(\d{1,2})\b/.exec(texto);
  if (m) return montar(+m[1], +m[2], 'alta', m[0]);

  // "2 DE 6" com a palavra PARCELA logo antes de forma solta
  m = /\b(\d{1,2})\s*DE\s*(\d{1,2})\s*(?:PARCELAS?|VEZES|X)\b/.exec(texto);
  if (m) return montar(+m[1], +m[2], 'alta', m[0]);

  // "3/10" no FIM da descrição — onde os bancos colocam.
  // Descarta antes qualquer data completa, para "02/12/2026" não virar parcela.
  const semDatas = bruto.replace(/\b\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/g, ' ');
  m = /(\d{1,2})\s*\/\s*(\d{1,2})\s*\)?\s*$/.exec(semDatas.trim());
  if (m) {
    // Se o trecho inteiro é uma data válida isolada, não é parcela.
    const comoData = parseData(`${m[1]}/${m[2]}`, { anoPadrao: 2000 });
    const temOutroConteudo = semDatas.replace(m[0], '').trim().length >= 3;
    if (temOutroConteudo && !(comoData && +m[2] <= 12 && +m[1] > +m[2])) {
      return montar(+m[1], +m[2], 'media', m[0].trim());
    }
  }

  return null;
}

function montar(atual, total, confianca, trecho) {
  if (!Number.isFinite(atual) || !Number.isFinite(total)) return null;
  if (total < 2 || total > TOTAL_MAXIMO) return null;
  if (atual < 1 || atual > total) return null;
  return { atual, total, confianca, trecho };
}

/** Descrição sem o sufixo de parcela — serve para agrupar a mesma compra. */
export function descricaoSemParcela(descricao) {
  return String(descricao ?? '')
    .replace(/\b(?:PARC(?:ELA)?|PARCELADO)\s*\d{1,2}\s*(?:\/|DE|\s)\s*\d{1,2}\b/gi, '')
    .replace(/\b\d{1,2}\s*DE\s*\d{1,2}\s*(?:PARCELAS?|VEZES|X)\b/gi, '')
    .replace(/\s*[-–]?\s*\(?\s*\d{1,2}\s*\/\s*\d{1,2}\s*\)?\s*$/, '')
    .replace(/\s*\b(?:PARC(?:ELA)?|PARCELADO)\b\s*$/i, '')
    .replace(/\s*[-–,]\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Encontra as compras parceladas de uma lista de transações.
 * Para cada uma devolve quantas parcelas faltam e quanto ainda vai sair do
 * bolso — que é o número que o cliente nunca tem na cabeça.
 */
export function detectarParcelas(transacoes) {
  const itens = [];

  for (const t of transacoes) {
    if (t.valor >= 0) continue; // parcela é gasto
    const p = extrairParcela(t.descricao);
    if (!p) continue;

    const valor = Math.abs(t.valor);
    const restantes = p.total - p.atual;
    itens.push({
      descricao: descricaoSemParcela(t.descricao) || t.descricao,
      descricaoOriginal: t.descricao,
      data: t.data,
      valorParcela: arred(valor),
      parcelaAtual: p.atual,
      totalParcelas: p.total,
      parcelasRestantes: restantes,
      faltaPagar: arred(valor * restantes),
      valorTotalCompra: arred(valor * p.total),
      confianca: p.confianca,
    });
  }

  // Mesma compra pode aparecer em meses diferentes do arquivo; mantém a parcela
  // mais recente de cada compra, que é a que diz quanto ainda falta.
  const porCompra = new Map();
  for (const i of itens) {
    const chave = normalizarTexto(i.descricao) + '|' + i.totalParcelas + '|' + i.valorParcela.toFixed(2);
    const atual = porCompra.get(chave);
    if (!atual || i.parcelaAtual > atual.parcelaAtual) porCompra.set(chave, i);
  }

  const lista = [...porCompra.values()].sort((a, b) => b.faltaPagar - a.faltaPagar);

  return {
    itens: lista,
    quantidade: lista.length,
    totalMensal: arred(lista.reduce((s, i) => s + i.valorParcela, 0)),
    faltaPagarTotal: arred(lista.reduce((s, i) => s + i.faltaPagar, 0)),
    // Quando a última parcela cai, em meses a partir do mês da fatura.
    maiorPrazoMeses: lista.reduce((mx, i) => Math.max(mx, i.parcelasRestantes), 0),
  };
}

const arred = n => Math.round(n * 100) / 100;
