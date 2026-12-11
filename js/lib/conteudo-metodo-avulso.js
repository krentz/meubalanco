// ── Conteúdo do Método 30 dias — versão avulsa (sem o app) ──────────────────
//
// Mesmo texto do Método que vive dentro do app (conteudo-metodo.js), com os
// trechos que mandavam usar o Importar, o Raio-X ou os lançamentos trocados
// pela calculadora da própria página. Assim uma revisão do texto principal
// vale para as duas versões, e só o que é diferente fica aqui.

import { CONTEUDO as BASE, FECHAMENTO as FECHAMENTO_BASE } from './conteudo-metodo.js';

/** Troca, por semana, parágrafos (pelo índice) e a lista de tarefas. */
const AJUSTES = {
  1: {
    licao: {
      4: '<strong>Atalho que vale a semana:</strong> separe o extrato do banco e a fatura do cartão do último mês fechado e some os gastos por tipo na calculadora abaixo. Não precisa ser ao centavo: errar R$ 20 não muda a conclusão, esquecer o aluguel muda.',
    },
    tarefas: [
      'Separar o extrato e a fatura do último mês fechado',
      'Preencher a renda do mês na calculadora abaixo',
      'Preencher os gastos de cada grupo na calculadora abaixo',
      'Olhar o resultado e anotar qual grupo te surpreendeu',
    ],
  },
  2: {
    licao: {
      6: '<strong>Atalho:</strong> abra a fatura do cartão e o extrato e procure o que se repete todo mês com o mesmo valor. Liste abaixo cada cobrança com o valor mensal — essa é a sua lista de corte.',
    },
  },
  4: {
    licao: {
      4: 'A calculadora abaixo simula os dois com os seus números e mostra a diferença em reais. <strong>Se a diferença for pequena, vá de bola de neve</strong> — a motivação vale mais que alguns reais. Se for grande, vá de avalanche e use o número economizado como motivação.',
    },
  },
};

// "este app" (semana 3) vira "este método": aqui não tem app.
const semApp = (p) => p.replace(/este app/g, 'este método');

export const CONTEUDO = BASE.map((semana) => {
  const ajuste = AJUSTES[semana.numero] || {};
  const licao = semana.licao.map((p, i) =>
    (ajuste.licao && ajuste.licao[i] != null) ? ajuste.licao[i] : semApp(p));
  return { ...semana, licao, tarefas: ajuste.tarefas || semana.tarefas };
});

export const FECHAMENTO = {
  ...FECHAMENTO_BASE,
  texto: [
    FECHAMENTO_BASE.texto[0],
    'O que sustenta tudo isso de agora em diante é bem menos glamouroso: <strong>acompanhar os gastos</strong>. Quinze minutos por semana. O plano não falha por falta de plano, falha por falta de registro.',
    'Refaça a semana 1 no fim de cada mês. O retrato muda, e é bom que mude.',
  ],
};
