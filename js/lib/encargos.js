// ── Juros, IOF, encargos, tarifas e anuidade ─────────────────────────────────
// Esta é a parte do Raio-X que mais choca o cliente, porque é dinheiro que saiu
// sem comprar nada. Cada grupo é separado para o relatório poder nomear.

import { normalizarTexto } from './valores.js';

export const GRUPOS = [
  {
    id: 'juros',
    rotulo: 'Juros',
    explicacao: 'Cobrado quando a fatura não é paga inteira ou a conta fica negativa.',
    termos: ['JUROS', 'ROTATIVO', 'CREDITO ROTATIVO', 'CHEQUE ESPECIAL', 'LIS ', 'LIMITE ADICIONAL', 'FINANCIAMENTO DE FATURA', 'PARCELAMENTO DE FATURA', 'SAQUE PARCELADO'],
  },
  {
    id: 'multa',
    rotulo: 'Multa e mora',
    explicacao: 'Penalidade por pagar depois do vencimento.',
    termos: ['MULTA', 'MORA', 'ATRASO', 'ENCARGO DE ATRASO', 'ENCARGOS DE ATRASO', 'PAGAMENTO EM ATRASO'],
  },
  {
    id: 'iof',
    rotulo: 'IOF',
    explicacao: 'Imposto sobre operações financeiras — aparece em compra internacional, saque e crédito.',
    termos: ['IOF'],
  },
  {
    id: 'tarifa',
    rotulo: 'Tarifas',
    explicacao: 'Cobranças de serviço do banco.',
    termos: ['TARIFA', 'PACOTE DE SERVICOS', 'PACOTE SERVICOS', 'CESTA DE SERVICOS', 'TAXA DE ADMINISTRACAO', 'TAXA DE MANUTENCAO', 'TAXA DE EMISSAO', 'TARIFA DE SAQUE', 'TAXA DE SAQUE', 'TED ENVIADA TARIFA', 'MANUTENCAO DE CONTA'],
  },
  {
    id: 'anuidade',
    rotulo: 'Anuidade',
    explicacao: 'O que você paga só por ter o cartão. Muitos bancos isentam se você pedir.',
    termos: ['ANUIDADE', 'MENSALIDADE CARTAO', 'TAXA DE CARTAO'],
  },
  {
    id: 'seguro-embutido',
    rotulo: 'Seguros e assistências embutidos',
    explicacao: 'Produtos que entram na fatura sem você perceber. Dá para cancelar.',
    termos: ['SEGURO PROTECAO', 'SEGURO CARTAO', 'SEGURO PERDA E ROUBO', 'PROTECAO PREMIADA', 'TITULO DE CAPITALIZACAO', 'ASSISTENCIA 24', 'CLUBE DE VANTAGENS', 'SEGURO CONTA PAGA'],
  },
];

/** Identifica a qual grupo de encargo uma descrição pertence (ou null). */
export function classificarEncargo(descricao) {
  const texto = normalizarTexto(descricao);
  if (!texto) return null;
  let melhor = null;
  for (const g of GRUPOS) {
    for (const termo of g.termos) {
      const t = normalizarTexto(termo);
      if (!t || !texto.includes(t)) continue;
      // Termo mais longo vence: "ENCARGO DE ATRASO" antes de "ATRASO".
      if (!melhor || t.length > melhor.termo.length) melhor = { grupo: g, termo: t };
    }
  }
  return melhor ? { grupo: melhor.grupo.id, rotulo: melhor.grupo.rotulo, termo: melhor.termo } : null;
}

/**
 * Soma tudo que é encargo, agrupado. Só considera SAÍDAS: um estorno de juros
 * (valor positivo) não deve virar "você pagou juros".
 */
export function detectarEncargos(transacoes) {
  const porGrupo = new Map();
  const itens = [];

  for (const t of transacoes) {
    if (t.valor >= 0) continue;
    const c = classificarEncargo(t.descricao);
    if (!c) continue;
    const valor = Math.abs(t.valor);
    itens.push({ descricao: t.descricao, data: t.data, valor: arred(valor), grupo: c.grupo, rotulo: c.rotulo });

    const def = GRUPOS.find(g => g.id === c.grupo);
    const atual = porGrupo.get(c.grupo) || {
      grupo: c.grupo, rotulo: def.rotulo, explicacao: def.explicacao, total: 0, quantidade: 0,
    };
    atual.total += valor;
    atual.quantidade += 1;
    porGrupo.set(c.grupo, atual);
  }

  const grupos = [...porGrupo.values()]
    .map(g => ({ ...g, total: arred(g.total) }))
    .sort((a, b) => b.total - a.total);

  const total = arred(grupos.reduce((s, g) => s + g.total, 0));

  return {
    itens: itens.sort((a, b) => b.valor - a.valor),
    grupos,
    total,
    quantidade: itens.length,
    // Projeção anual se o padrão se mantiver — o número que faz a ficha cair.
    projecaoAnual: arred(total * 12),
  };
}

const arred = n => Math.round(n * 100) / 100;
