// Cálculos do Método 30 dias. São números que a pessoa usa para decidir sobre
// dinheiro — a precisão aqui importa mais que a tela.
import { describe, it, expect } from 'vitest';
import {
  retratoDoMes, mediaMensal, mesesParaRetrato, ehCustoEssencial, candidatosACorte, resultadoDosCortes,
  calcularReserva, planoQuitacao, compararMetodos,
  SEMANAS, estadoInicial, semanaLiberada, semanaCompleta, calcularProgresso, alternarTarefa,
} from '../../js/lib/metodo.js';
import { CONTEUDO, FECHAMENTO } from '../../js/lib/conteudo-metodo.js';

const l = (tipo, descricao, valor, extra = {}) => ({ tipo, descricao, valor, categoria: descricao, ...extra });

describe('retratoDoMes', () => {
  const dados = [
    l('e', 'Salário', 5000),
    l('e', 'Freela', 800),
    l('s', 'Aluguel', 1500, { categoria: 'Moradia', recorrente_id: 'r1' }),
    l('s', 'Mercado', 900, { categoria: 'Mercado' }),
    l('s', 'Netflix', 55.9, { categoria: 'Assinaturas', recorrente_id: 'r2' }),
    l('s', 'Restaurante', 200, { categoria: 'Alimentação' }),
  ];
  const r = retratoDoMes(dados);

  it('soma renda e gasto', () => {
    expect(r.renda).toBe(5800);
    expect(r.gasto).toBe(2655.9);
    expect(r.saldo).toBe(3144.1);
  });

  it('separa custo fixo (essencial) de variável', () => {
    // Aluguel e mercado são essenciais; Netflix é recorrente mas é escolha,
    // e restaurante é variável.
    expect(r.custoFixo).toBe(2400);
    expect(r.custoVariavel).toBe(255.9);
  });

  it('calcula a renda comprometida e compara com a meta de 80%', () => {
    expect(r.comprometido).toBeCloseTo(2655.9 / 5800, 4);
    expect(r.dentroDaMeta).toBe(true);
    expect(r.metaComprometido).toBe(0.8);
  });

  it('aponta quando está acima da meta', () => {
    const apertado = retratoDoMes([l('e', 'Salário', 1000), l('s', 'Tudo', 950)]);
    expect(apertado.dentroDaMeta).toBe(false);
  });

  it('agrupa por categoria e ordena pela maior', () => {
    expect(r.categorias[0]).toMatchObject({ categoria: 'Moradia', total: 1500 });
    expect(r.maiorCategoria.categoria).toBe('Moradia');
    expect(r.categorias.find(c => c.categoria === 'Mercado').pctDoGasto)
      .toBeCloseTo(900 / 2655.9, 4);
  });

  it('não divide por zero quando não há renda', () => {
    const semRenda = retratoDoMes([l('s', 'Gasto', 100)]);
    expect(semRenda.comprometido).toBeNull();
    expect(semRenda.dentroDaMeta).toBeNull();
    expect(semRenda.saldo).toBe(-100);
  });

  it('mês vazio não explode', () => {
    expect(retratoDoMes([])).toMatchObject({ renda: 0, gasto: 0, saldo: 0, categorias: [] });
    expect(retratoDoMes()).toMatchObject({ renda: 0 });
  });

  it('valor inválido conta como zero em vez de virar NaN', () => {
    const r2 = retratoDoMes([l('s', 'Ruim', 'abc'), l('s', 'Bom', 100)]);
    expect(r2.gasto).toBe(100);
  });
});

describe('ehCustoEssencial', () => {
  it('conta as categorias da lição: casa, comida, transporte, saúde, educação', () => {
    for (const c of ['Moradia', 'Mercado', 'Transporte', 'Saúde', 'Educação', 'Impostos', 'Encargos']) {
      expect(ehCustoEssencial(l('s', 'x', 10, { categoria: c }))).toBe(true);
    }
  });

  it('recorrente em categoria de escolha não é essencial', () => {
    expect(ehCustoEssencial(l('s', 'Netflix', 55, { categoria: 'Assinaturas', recorrente_id: 'r' }))).toBe(false);
    expect(ehCustoEssencial(l('s', 'iFood', 80, { categoria: 'Alimentação', recorrente_id: 'r' }))).toBe(false);
  });

  it('recorrente fora dessas categorias conta (ex.: pensão em Outros)', () => {
    expect(ehCustoEssencial(l('s', 'Pensão', 800, { categoria: 'Outros', recorrente_id: 'r' }))).toBe(true);
    expect(ehCustoEssencial(l('s', 'Presente', 80, { categoria: 'Outros' }))).toBe(false);
  });

  it('entrada nunca é custo', () => {
    expect(ehCustoEssencial(l('e', 'Salário', 3000, { categoria: 'Moradia' }))).toBe(false);
  });
});

describe('mesesParaRetrato', () => {
  const hoje = new Date(2026, 11, 11); // dezembro/2026 (mes 11)
  const um = [l('e', 'Salário', 1000)];

  it('usa só meses fechados: ignora o mês atual e os futuros (parcelas projetadas)', () => {
    const r = mesesParaRetrato({ mb_2026_9: um, mb_2026_10: um, mb_2026_11: um, mb_2027_0: um, mb_2027_1: um }, { hoje });
    expect(r).toEqual({ chaves: ['mb_2026_10', 'mb_2026_9'], mesAberto: false });
  });

  it('pula mês fechado sem lançamento', () => {
    const r = mesesParaRetrato({ mb_2026_10: [], mb_2026_9: um }, { hoje, quantidade: 1 });
    expect(r.chaves).toEqual(['mb_2026_9']);
  });

  it('sem mês fechado, cai para o mês atual e avisa', () => {
    const r = mesesParaRetrato({ mb_2026_11: um, mb_2027_0: um }, { hoje });
    expect(r).toEqual({ chaves: ['mb_2026_11'], mesAberto: true });
  });

  it('só com meses futuros, não usa nada', () => {
    expect(mesesParaRetrato({ mb_2027_0: um }, { hoje })).toEqual({ chaves: [], mesAberto: false });
  });

  it('vira o ano: em janeiro, dezembro anterior é fechado', () => {
    const r = mesesParaRetrato({ mb_2026_11: um, mb_2027_0: um }, { hoje: new Date(2027, 0, 5) });
    expect(r.chaves).toEqual(['mb_2026_11']);
  });
});

describe('mediaMensal', () => {
  const hoje = new Date(2026, 5, 1); // junho/2026: jan–mar já fechados
  const dados = {
    mb_2026_0: [l('e', 'Salário', 3000), l('s', 'Gasto', 2000)],
    mb_2026_1: [l('e', 'Salário', 3000), l('s', 'Gasto', 1000)],
    mb_2026_2: [l('e', 'Salário', 3000), l('s', 'Gasto', 3000)],
  };

  it('tira a média dos meses mais recentes', () => {
    const m = mediaMensal(dados, 3, { hoje });
    expect(m.meses).toBe(3);
    expect(m.renda).toBe(3000);
    expect(m.gasto).toBe(2000);
  });

  it('respeita a quantidade pedida, do mais recente para trás', () => {
    const m = mediaMensal(dados, 2, { hoje });
    expect(m.meses).toBe(2);
    expect(m.chaves).toEqual(['mb_2026_2', 'mb_2026_1']);
    expect(m.gasto).toBe(2000); // (3000 + 1000) / 2
  });

  it('ignora chaves que não são de mês', () => {
    const m = mediaMensal({ ...dados, mb_recorrentes: [], mbMetodo: {} }, 12, { hoje });
    expect(m.meses).toBe(3);
  });

  it('sem dado nenhum devolve zeros, não erro', () => {
    expect(mediaMensal({}, 3)).toMatchObject({ meses: 0, renda: 0, gasto: 0 });
  });

  it('não deixa o mês futuro (só parcelas) puxar a média para baixo', () => {
    const comFuturo = { ...dados, mb_2026_8: [l('s', 'Parcela 3/10', 200, { categoria: 'Outros' })] };
    const m = mediaMensal(comFuturo, 3, { hoje });
    expect(m.chaves).toEqual(['mb_2026_2', 'mb_2026_1', 'mb_2026_0']);
    expect(m.renda).toBe(3000);
    expect(m.mesAberto).toBe(false);
  });
});

describe('cortes', () => {
  it('encontra recorrentes e assinaturas como candidatos', () => {
    const c = candidatosACorte([
      l('s', 'Netflix', 55.9, { categoria: 'Assinaturas' }),
      l('s', 'Academia', 119.9, { recorrente_id: 'r1' }),
      l('s', 'Mercado', 900, { categoria: 'Mercado' }),
      l('e', 'Salário', 5000),
    ]);
    expect(c.map(x => x.nome)).toEqual(['Academia', 'Netflix']); // ordenado pelo maior
    expect(c.find(x => x.nome === 'Academia').recorrente).toBe(true);
  });

  it('não lista conta da casa (aluguel, luz) mesmo sendo recorrente', () => {
    const c = candidatosACorte([
      l('s', 'Aluguel', 1500, { categoria: 'Moradia', recorrente_id: 'r1' }),
      l('s', 'Luz', 180, { categoria: 'Moradia', recorrente_id: 'r2' }),
      l('s', 'Spotify', 21.9, { categoria: 'Assinaturas', recorrente_id: 'r3' }),
    ]);
    expect(c.map(x => x.nome)).toEqual(['Spotify']);
  });

  it('inclui juros, multa e tarifa (o corte nº 1 da lição)', () => {
    const c = candidatosACorte([
      l('s', 'Juros cheque especial', 87.4, { categoria: 'Encargos' }),
      l('s', 'Tarifa pacote', 39.9, { categoria: 'Encargos' }),
    ]);
    expect(c.map(x => x.nome)).toEqual(['Juros cheque especial', 'Tarifa pacote']);
  });

  it('não repete o mesmo estabelecimento', () => {
    const c = candidatosACorte([
      l('s', 'Netflix', 55.9, { categoria: 'Assinaturas' }),
      l('s', 'NETFLIX', 59.9, { categoria: 'Assinaturas' }),
    ]);
    expect(c).toHaveLength(1);
    expect(c[0].valorMensal).toBe(59.9); // fica com o maior
  });

  it('soma só o que foi marcado como cortado', () => {
    const r = resultadoDosCortes([
      { nome: 'Netflix', valorMensal: 55.9, cortado: true },
      { nome: 'Academia', valorMensal: 119.9, cortado: false },
      { nome: 'Spotify', valorMensal: 21.9, cortado: true },
    ]);
    expect(r.mensal).toBe(77.8);
    expect(r.anual).toBe(933.6);
    expect(r.quantidade).toBe(2);
    expect(r.disponivelMensal).toBe(197.7);
    expect(r.pctAproveitado).toBeCloseTo(77.8 / 197.7, 4);
  });

  it('ignora entradas sem valor válido', () => {
    const r = resultadoDosCortes([{ nome: 'X', valorMensal: 'abc', cortado: true }, null]);
    expect(r.mensal).toBe(0);
    expect(r.quantidadeAvaliada).toBe(0);
  });

  it('lista vazia devolve zeros', () => {
    expect(resultadoDosCortes([])).toMatchObject({ mensal: 0, anual: 0, quantidade: 0 });
  });
});

describe('calcularReserva', () => {
  it('mede a meta em meses de CUSTO FIXO, não da renda', () => {
    const r = calcularReserva({ custoFixoMensal: 3000, reservaAtual: 0, aporteMensal: 500 });
    expect(r.metaMinima).toBe(9000);   // 3 meses
    expect(r.metaIdeal).toBe(18000);   // 6 meses
  });

  it('calcula o que falta e em quantos meses chega', () => {
    const r = calcularReserva({ custoFixoMensal: 3000, reservaAtual: 2000, aporteMensal: 500 });
    expect(r.faltaMinima).toBe(7000);
    expect(r.mesesParaMinima).toBe(14);
    expect(r.faltaIdeal).toBe(16000);
    expect(r.mesesParaIdeal).toBe(32);
  });

  it('arredonda o prazo para cima: 13,5 meses são 14', () => {
    const r = calcularReserva({ custoFixoMensal: 1000, reservaAtual: 0, aporteMensal: 220 });
    expect(r.mesesParaMinima).toBe(14); // 3000/220 = 13,6
  });

  it('diz quantos meses a reserva de hoje já cobre', () => {
    const r = calcularReserva({ custoFixoMensal: 3000, reservaAtual: 4500 });
    expect(r.mesesCobertos).toBe(1.5);
  });

  it('sem aporte, o prazo é null — não "infinito" na tela', () => {
    const r = calcularReserva({ custoFixoMensal: 3000, reservaAtual: 1000, aporteMensal: 0 });
    expect(r.mesesParaMinima).toBeNull();
    expect(r.mesesParaIdeal).toBeNull();
  });

  it('meta já atingida devolve prazo zero e falta zero', () => {
    const r = calcularReserva({ custoFixoMensal: 1000, reservaAtual: 9000, aporteMensal: 100 });
    expect(r.faltaMinima).toBe(0);
    expect(r.mesesParaMinima).toBe(0);
    expect(r.atingiuMinima).toBe(true);
    expect(r.atingiuIdeal).toBe(true);
  });

  it('percentual nunca passa de 100%', () => {
    const r = calcularReserva({ custoFixoMensal: 1000, reservaAtual: 50000 });
    expect(r.pctMinima).toBe(1);
    expect(r.pctIdeal).toBe(1);
  });

  it('custo fixo zero não gera divisão por zero', () => {
    const r = calcularReserva({ custoFixoMensal: 0, reservaAtual: 500, aporteMensal: 100 });
    expect(r.metaMinima).toBe(0);
    expect(r.mesesCobertos).toBe(0);
    expect(Number.isFinite(r.pctMinima)).toBe(true);
  });

  it('valores negativos são tratados como zero', () => {
    const r = calcularReserva({ custoFixoMensal: -1000, reservaAtual: -500, aporteMensal: -10 });
    expect(r.custoFixoMensal).toBe(0);
    expect(r.reservaAtual).toBe(0);
  });

  it('permite ajustar os meses de meta (renda instável)', () => {
    const r = calcularReserva({ custoFixoMensal: 2000, mesesMinimo: 6, mesesIdeal: 12 });
    expect(r.metaMinima).toBe(12000);
    expect(r.metaIdeal).toBe(24000);
  });
});

describe('planoQuitacao — bola de neve', () => {
  const dividas = [
    { nome: 'Cartão', saldo: 5000, jurosMensal: 0.12, parcelaMinima: 300 },
    { nome: 'Loja', saldo: 800, jurosMensal: 0.03, parcelaMinima: 100 },
    { nome: 'Empréstimo', saldo: 6000, jurosMensal: 0.02, parcelaMinima: 400 },
  ];
  const p = planoQuitacao(dividas, { metodo: 'bola-de-neve', aporteExtraMensal: 800 });

  it('ataca do MENOR saldo para o maior', () => {
    expect(p.ordem.map(d => d.nome)).toEqual(['Loja', 'Cartão', 'Empréstimo']);
  });

  it('o orçamento mensal é a soma das mínimas mais o aporte', () => {
    expect(p.orcamentoMensal).toBe(300 + 100 + 400 + 800);
  });

  it('quita tudo e informa em quantos meses', () => {
    expect(p.quitaTudo).toBe(true);
    expect(p.meses).toBeGreaterThan(0);
    expect(p.saldoRestante).toBe(0);
  });

  it('a primeira da fila morre primeiro', () => {
    const loja = p.ordem.find(d => d.nome === 'Loja');
    const emprestimo = p.ordem.find(d => d.nome === 'Empréstimo');
    expect(loja.quitadaNoMes).toBeLessThanOrEqual(emprestimo.quitadaNoMes);
  });

  it('o cronograma tem um mês por iteração e o saldo só cai', () => {
    expect(p.cronograma).toHaveLength(p.meses);
    for (let i = 1; i < p.cronograma.length; i++) {
      expect(p.cronograma[i].saldoTotal).toBeLessThanOrEqual(p.cronograma[i - 1].saldoTotal);
    }
    expect(p.cronograma[p.cronograma.length - 1].saldoTotal).toBe(0);
  });

  it('marca a dívida de juro alto', () => {
    expect(p.ordem.find(d => d.nome === 'Cartão').jurosAlto).toBe(true);
    expect(p.ordem.find(d => d.nome === 'Empréstimo').jurosAlto).toBe(false);
  });

  it('converte o juro mensal para a taxa anual equivalente', () => {
    const cartao = p.ordem.find(d => d.nome === 'Cartão');
    // 12% ao mês ≈ 289% ao ano
    expect(cartao.jurosAnualAprox).toBeCloseTo(Math.pow(1.12, 12) - 1, 3);
  });
});

describe('planoQuitacao — avalanche', () => {
  const dividas = [
    { nome: 'Cartão', saldo: 5000, jurosMensal: 0.12, parcelaMinima: 300 },
    { nome: 'Loja', saldo: 800, jurosMensal: 0.03, parcelaMinima: 100 },
    { nome: 'Empréstimo', saldo: 6000, jurosMensal: 0.02, parcelaMinima: 400 },
  ];
  const p = planoQuitacao(dividas, { metodo: 'avalanche', aporteExtraMensal: 800 });

  it('ataca do MAIOR juro para o menor', () => {
    expect(p.ordem.map(d => d.nome)).toEqual(['Cartão', 'Loja', 'Empréstimo']);
  });

  it('paga menos juros que a bola de neve no mesmo cenário', () => {
    const bola = planoQuitacao(dividas, { metodo: 'bola-de-neve', aporteExtraMensal: 800 });
    expect(p.totalJuros).toBeLessThan(bola.totalJuros);
  });

  it('desempata juro igual pelo menor saldo', () => {
    const r = planoQuitacao([
      { nome: 'Grande', saldo: 5000, jurosMensal: 0.05, parcelaMinima: 200 },
      { nome: 'Pequena', saldo: 1000, jurosMensal: 0.05, parcelaMinima: 100 },
    ], { metodo: 'avalanche', aporteExtraMensal: 500 });
    expect(r.ordem[0].nome).toBe('Pequena');
  });
});

describe('planoQuitacao — casos de borda', () => {
  it('sem dívida nenhuma devolve plano vazio, não erro', () => {
    const p = planoQuitacao([], { aporteExtraMensal: 500 });
    expect(p).toMatchObject({ meses: 0, totalJuros: 0, quitaTudo: true, vazio: true });
  });

  it('dívida com saldo zero é ignorada', () => {
    const p = planoQuitacao([{ nome: 'Quitada', saldo: 0, jurosMensal: 0.1, parcelaMinima: 100 }]);
    expect(p.vazio).toBe(true);
  });

  it('juros zero: quita exatamente saldo ÷ pagamento', () => {
    const p = planoQuitacao(
      [{ nome: 'Sem juros', saldo: 1000, jurosMensal: 0, parcelaMinima: 100 }],
      { aporteExtraMensal: 0 });
    expect(p.meses).toBe(10);
    expect(p.totalJuros).toBe(0);
  });

  it('avisa quando o orçamento não cobre nem os juros', () => {
    const p = planoQuitacao(
      [{ nome: 'Impagável', saldo: 10000, jurosMensal: 0.15, parcelaMinima: 100 }],
      { aporteExtraMensal: 0 });
    expect(p.quitaTudo).toBe(false);
    expect(p.meses).toBeNull();
    expect(p.alerta).toMatch(/não chega a ser quitada/);
    expect(p.saldoRestante).toBeGreaterThan(0);
  });

  it('a simulação impagável termina rápido, sem travar em 600 meses', () => {
    const p = planoQuitacao(
      [{ nome: 'Impagável', saldo: 10000, jurosMensal: 0.15, parcelaMinima: 100 }],
      { aporteExtraMensal: 0 });
    expect(p.cronograma.length).toBeLessThan(30);
  });

  it('os dois métodos param no mesmo ponto quando a dívida não fecha', () => {
    // Sem isso, comparar os juros totais daria um número sem sentido.
    const dividas = [
      { nome: 'A', saldo: 8000, jurosMensal: 0.14, parcelaMinima: 400 },
      { nome: 'B', saldo: 12000, jurosMensal: 0.025, parcelaMinima: 600 },
    ];
    const bola = planoQuitacao(dividas, { metodo: 'bola-de-neve', aporteExtraMensal: 100 });
    const aval = planoQuitacao(dividas, { metodo: 'avalanche', aporteExtraMensal: 100 });
    expect(bola.quitaTudo).toBe(false);
    expect(aval.quitaTudo).toBe(false);
    expect(Math.abs(bola.cronograma.length - aval.cronograma.length)).toBeLessThanOrEqual(1);
  });

  it('aporte extra sozinho, sem parcela mínima, também funciona', () => {
    const p = planoQuitacao(
      [{ nome: 'X', saldo: 1000, jurosMensal: 0, parcelaMinima: 0 }],
      { aporteExtraMensal: 250 });
    expect(p.meses).toBe(4);
  });

  it('valores negativos ou inválidos viram zero', () => {
    const p = planoQuitacao(
      [{ nome: 'X', saldo: -100, jurosMensal: -0.5, parcelaMinima: 'abc' }],
      { aporteExtraMensal: 100 });
    expect(p.vazio).toBe(true);
  });

  it('dívida sem nome ganha um rótulo', () => {
    const p = planoQuitacao([{ saldo: 500, jurosMensal: 0, parcelaMinima: 100 }]);
    expect(p.ordem[0].nome).toBe('Dívida 1');
  });

  it('quando uma dívida morre, a parcela dela acelera a próxima', () => {
    // Orçamento constante: a soma paga por mês não cai quando a primeira quita.
    const p = planoQuitacao([
      { nome: 'Curta', saldo: 300, jurosMensal: 0, parcelaMinima: 300 },
      { nome: 'Longa', saldo: 2000, jurosMensal: 0, parcelaMinima: 200 },
    ], { metodo: 'bola-de-neve', aporteExtraMensal: 0 });
    // 2300 no total, 500/mês → 5 meses (e não 300/300 + 2000/200 = 11)
    expect(p.meses).toBe(5);
  });
});

describe('compararMetodos', () => {
  const saudavel = [
    { nome: 'Cartão', saldo: 5000, jurosMensal: 0.12, parcelaMinima: 300 },
    { nome: 'Loja', saldo: 800, jurosMensal: 0.03, parcelaMinima: 100 },
    { nome: 'Empréstimo', saldo: 6000, jurosMensal: 0.02, parcelaMinima: 400 },
  ];

  it('quantifica a economia da avalanche', () => {
    const c = compararMetodos(saudavel, { aporteExtraMensal: 800 });
    expect(c.comparavel).toBe(true);
    expect(c.economiaAvalanche).toBeGreaterThan(0);
    expect(c.recomendado).toBe('avalanche');
    expect(c.explicacao).toMatch(/economiza R\$/);
  });

  it('a economia é exatamente a diferença de juros', () => {
    const c = compararMetodos(saudavel, { aporteExtraMensal: 800 });
    expect(c.economiaAvalanche).toBeCloseTo(c.bolaDeNeve.totalJuros - c.avalanche.totalJuros, 2);
  });

  it('com diferença irrelevante, recomenda bola de neve pela motivação', () => {
    const c = compararMetodos([
      { nome: 'A', saldo: 1000, jurosMensal: 0.02, parcelaMinima: 100 },
      { nome: 'B', saldo: 1100, jurosMensal: 0.021, parcelaMinima: 100 },
    ], { aporteExtraMensal: 900 });
    expect(c.recomendado).toBe('bola-de-neve');
    expect(c.explicacao).toMatch(/praticamente o mesmo/);
  });

  it('quando a dívida não fecha, NÃO compara juros — orienta renegociar', () => {
    const c = compararMetodos([
      { nome: 'Impagável', saldo: 20000, jurosMensal: 0.15, parcelaMinima: 200 },
    ], { aporteExtraMensal: 0 });
    expect(c.comparavel).toBe(false);
    expect(c.economiaAvalanche).toBeNull();
    expect(c.recomendado).toBe('avalanche');
    expect(c.explicacao).toMatch(/renegociar a taxa/);
  });

  it('sem dívida nenhuma não quebra', () => {
    const c = compararMetodos([], { aporteExtraMensal: 0 });
    expect(c.bolaDeNeve.vazio).toBe(true);
    expect(c.comparavel).toBe(true);
  });
});

describe('progresso das semanas', () => {
  it('a semana 1 começa liberada e as outras travadas', () => {
    const e = estadoInicial();
    expect(semanaLiberada(1, e)).toBe(true);
    expect(semanaLiberada(2, e)).toBe(false);
    expect(semanaLiberada(4, e)).toBe(false);
  });

  it('concluir a semana 1 libera a 2, mas não a 3', () => {
    const e = { ...estadoInicial(), semanasConcluidas: [1] };
    expect(semanaLiberada(2, e)).toBe(true);
    expect(semanaLiberada(3, e)).toBe(false);
  });

  it('pular uma semana não libera a seguinte', () => {
    const e = { ...estadoInicial(), semanasConcluidas: [1, 3] };
    expect(semanaLiberada(4, e)).toBe(false);
  });

  it('marcar todas as tarefas conclui a semana automaticamente', () => {
    let e = estadoInicial();
    const tarefas = CONTEUDO[0].tarefas;
    for (let i = 0; i < tarefas.length; i++) e = alternarTarefa(e, 1, i, CONTEUDO);
    expect(semanaCompleta(1, e, CONTEUDO)).toBe(true);
    expect(e.semanasConcluidas).toContain(1);
    expect(semanaLiberada(2, e)).toBe(true);
  });

  it('desmarcar uma tarefa depois de concluir NÃO trava de novo as semanas seguintes', () => {
    let e = estadoInicial();
    const tarefas = CONTEUDO[0].tarefas;
    for (let i = 0; i < tarefas.length; i++) e = alternarTarefa(e, 1, i, CONTEUDO);
    e = alternarTarefa(e, 1, 0, CONTEUDO);
    expect(e.tarefas['1.0']).toBe(false);
    expect(e.semanasConcluidas).toContain(1);
    expect(semanaLiberada(2, e)).toBe(true);
  });

  it('a barra de progresso soma as tarefas de todas as semanas', () => {
    let e = estadoInicial();
    const total = CONTEUDO.reduce((s, c) => s + c.tarefas.length, 0);
    expect(calcularProgresso(e, CONTEUDO).totalTarefas).toBe(total);
    expect(calcularProgresso(e, CONTEUDO).pct).toBe(0);

    e = alternarTarefa(e, 1, 0, CONTEUDO);
    expect(calcularProgresso(e, CONTEUDO).tarefasFeitas).toBe(1);
    expect(calcularProgresso(e, CONTEUDO).pct).toBeCloseTo(1 / total, 4);
  });

  it('aponta a semana atual como a primeira liberada e não concluída', () => {
    let e = estadoInicial();
    expect(calcularProgresso(e, CONTEUDO).semanaAtual).toBe(1);
    e = { ...e, semanasConcluidas: [1, 2] };
    expect(calcularProgresso(e, CONTEUDO).semanaAtual).toBe(3);
  });

  it('marca finalizado quando as quatro semanas fecham', () => {
    const e = { ...estadoInicial(), semanasConcluidas: [1, 2, 3, 4] };
    const p = calcularProgresso(e, CONTEUDO);
    expect(p.finalizado).toBe(true);
    expect(p.pctSemanas).toBe(1);
  });

  it('registra quando a pessoa começou', () => {
    const e = alternarTarefa(estadoInicial(), 1, 0, CONTEUDO);
    expect(e.iniciadoEm).toBeTruthy();
  });

  it('alternarTarefa não muta o estado anterior', () => {
    const antes = estadoInicial();
    const depois = alternarTarefa(antes, 1, 0, CONTEUDO);
    expect(antes.tarefas['1.0']).toBeUndefined();
    expect(depois.tarefas['1.0']).toBe(true);
  });
});

describe('conteúdo do Método', () => {
  it('tem as quatro semanas na ordem certa', () => {
    expect(CONTEUDO.map(c => c.numero)).toEqual([1, 2, 3, 4]);
    expect(CONTEUDO.map(c => c.nome)).toEqual(['Mapear', 'Cortar', 'Reserva', 'Plano']);
  });

  it('bate com a definição de SEMANAS', () => {
    expect(CONTEUDO.map(c => c.chave)).toEqual(SEMANAS.map(s => s.chave));
  });

  it('toda semana tem lição, tarefas e um resultado calculado', () => {
    for (const c of CONTEUDO) {
      expect(c.licao.length).toBeGreaterThan(2);
      expect(c.tarefas.length).toBeGreaterThan(2);
      expect(['retrato', 'cortes', 'reserva', 'plano']).toContain(c.resultado);
      expect(c.titulo).toBeTruthy();
      expect(c.resumo).toBeTruthy();
    }
  });

  it('não recomenda investimento específico (restrição da CVM)', () => {
    const texto = JSON.stringify(CONTEUDO).toLowerCase() + JSON.stringify(FECHAMENTO).toLowerCase();
    for (const proibido of ['tesouro direto', 'cdb', 'lci', 'lca', 'bitcoin', 'cripto',
      'ações da', 'compre ações', 'fundo imobiliário', 'ibovespa', 'rentabilidade de']) {
      expect(texto).not.toContain(proibido);
    }
  });

  it('não promete retorno nem garantia', () => {
    const texto = JSON.stringify(CONTEUDO).toLowerCase();
    for (const proibido of ['garantido', 'lucro certo', 'sem risco', 'dobrar seu dinheiro']) {
      expect(texto).not.toContain(proibido);
    }
  });

  it('tem o texto de fechamento', () => {
    expect(FECHAMENTO.titulo).toBeTruthy();
    expect(FECHAMENTO.texto.length).toBeGreaterThan(1);
  });
});
