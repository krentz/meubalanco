// Motor do Raio-X: assinaturas, parcelas, encargos, categorização, estimativa
// de corte e — o mais sensível — o card de compartilhamento não vazar nada.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { detectarAssinaturas, chaveEstabelecimento, valoresParecidos } from '../../js/lib/assinaturas.js';
import { extrairParcela, descricaoSemParcela, detectarParcelas } from '../../js/lib/parcelas.js';
import { detectarEncargos, classificarEncargo } from '../../js/lib/encargos.js';
import { categorizar, categorizarTransacoes, totaisPorCategoria, totaisPorEstabelecimento, montarRegras } from '../../js/lib/categorias.js';
import { gerarRaioX, estimarEconomia, montarCard } from '../../js/lib/raiox.js';
import { lerExtrato, mesesCobertos } from '../../js/lib/extrato.js';

const fixture = (nome) =>
  fs.readFileSync(path.join(import.meta.dirname, '../fixtures/bancos', nome), 'utf8');

/** Atalho para montar transações de teste sem depender de arquivo. */
const t = (data, descricao, valor) => ({ data, descricao, valor, tipo: valor < 0 ? 's' : 'e' });

describe('detectarParcelas', () => {
  it('lê "3/10" no fim da descrição', () => {
    expect(extrairParcela('Mercado Livre - 3/10')).toMatchObject({ atual: 3, total: 10 });
  });

  it('lê "PARC 02/12" com confiança alta por causa da palavra-chave', () => {
    expect(extrairParcela('ANUIDADE CARTAO PARC 02/12')).toMatchObject({ atual: 2, total: 12, confianca: 'alta' });
  });

  it('lê "PARCELA 2 DE 6" e "3 DE 12 PARCELAS"', () => {
    expect(extrairParcela('PARCELA 2 DE 6 SOFA')).toMatchObject({ atual: 2, total: 6, confianca: 'alta' });
    expect(extrairParcela('SOFA 3 DE 12 PARCELAS')).toMatchObject({ atual: 3, total: 12, confianca: 'alta' });
  });

  it('NÃO confunde data completa com parcela', () => {
    expect(extrairParcela('Compra 01/03/2026')).toBeNull();
    expect(extrairParcela('Debito em 15/08/2025')).toBeNull();
  });

  it('rejeita parcela impossível (atual maior que total)', () => {
    expect(extrairParcela('LOJA X 13/12')).toBeNull();
    expect(extrairParcela('Algo 5/3')).toBeNull();
  });

  it('rejeita total absurdo, que é ruído e não parcelamento', () => {
    expect(extrairParcela('Pedido 2/999')).toBeNull();
    expect(extrairParcela('Item 1/1')).toBeNull(); // 1 parcela não é parcelamento
  });

  it('limpa o sufixo de parcela da descrição para agrupar a mesma compra', () => {
    expect(descricaoSemParcela('Mercado Livre - 3/10')).toBe('Mercado Livre');
    expect(descricaoSemParcela('ANUIDADE CARTAO PARC 02/12')).toBe('ANUIDADE CARTAO');
    expect(descricaoSemParcela('Netflix.com')).toBe('Netflix.com');
  });

  it('calcula parcelas restantes e quanto ainda falta pagar', () => {
    const r = detectarParcelas([t('2026-03-05', 'Sofa Loja - 3/10', -189.9)]);
    expect(r.itens[0]).toMatchObject({
      parcelaAtual: 3, totalParcelas: 10, parcelasRestantes: 7,
      valorParcela: 189.9, faltaPagar: 1329.3, valorTotalCompra: 1899,
    });
  });

  it('com a compra aparecendo em vários meses, usa a parcela mais recente', () => {
    const r = detectarParcelas([
      t('2026-01-12', 'Sofa Loja Movel - 1/10', -189.9),
      t('2026-02-12', 'Sofa Loja Movel - 2/10', -189.9),
      t('2026-03-12', 'Sofa Loja Movel - 3/10', -189.9),
    ]);
    expect(r.quantidade).toBe(1);
    expect(r.itens[0].parcelaAtual).toBe(3);
    expect(r.itens[0].parcelasRestantes).toBe(7);
    // E o total mensal conta a compra UMA vez, não três.
    expect(r.totalMensal).toBe(189.9);
  });

  it('soma o total mensal e o total a vencer de várias compras', () => {
    const r = detectarParcelas([
      t('2026-03-05', 'Sofa - 3/10', -100),
      t('2026-03-06', 'TV - 1/6', -200),
    ]);
    expect(r.quantidade).toBe(2);
    expect(r.totalMensal).toBe(300);
    expect(r.faltaPagarTotal).toBe(100 * 7 + 200 * 5);
    expect(r.maiorPrazoMeses).toBe(7);
  });

  it('ignora entradas: parcela é despesa', () => {
    expect(detectarParcelas([t('2026-03-05', 'Estorno 3/10', 189.9)]).quantidade).toBe(0);
  });

  it('não acha parcela onde não tem', () => {
    const r = detectarParcelas([t('2026-03-05', 'Netflix.com', -55.9), t('2026-03-06', 'Padaria', -18.5)]);
    expect(r.quantidade).toBe(0);
    expect(r.faltaPagarTotal).toBe(0);
  });

  it('ordena pelo que mais compromete o futuro', () => {
    const r = detectarParcelas([
      t('2026-03-05', 'Pequeno - 1/2', -50),
      t('2026-03-06', 'Grande - 1/12', -300),
    ]);
    expect(r.itens[0].descricao).toBe('Grande');
  });
});

describe('detectarAssinaturas — com vários meses (evidência real)', () => {
  const leitura = lerExtrato(fixture('nubank-cartao-3meses.csv'));
  const meses = mesesCobertos(leitura.transacoes);
  const r = detectarAssinaturas(leitura.transacoes, { mesesCobertos: meses });

  it('reconhece que tem base de vários meses', () => {
    expect(r.baseDeEvidencia).toBe('varios-meses');
    expect(r.aviso).toBeNull();
  });

  it('marca confiança alta para o que apareceu nos 3 meses', () => {
    const netflix = r.itens.find(i => /netflix/i.test(i.estabelecimento));
    expect(netflix.confianca).toBe('alta');
    expect(netflix.mesesObservados).toBe(3);
    expect(netflix.motivo).toMatch(/3 meses/);
  });

  it('aceita reajuste dentro da tolerância sem perder a assinatura', () => {
    // Netflix passou de 55,90 para 59,90 — ainda é a mesma assinatura.
    const netflix = r.itens.find(i => /netflix/i.test(i.estabelecimento));
    expect(netflix.valorMensal).toBeCloseTo(55.9, 2);
  });

  it('marca confiança média para o que apareceu em 2 meses', () => {
    const academia = r.itens.find(i => /smart fit/i.test(i.estabelecimento));
    expect(academia.confianca).toBe('media');
    expect(academia.mesesObservados).toBe(2);
  });

  it('NÃO trata mercado como assinatura: o valor varia demais', () => {
    expect(r.itens.some(i => /supermercado/i.test(i.estabelecimento))).toBe(false);
  });

  it('NÃO trata padaria como assinatura, mesmo aparecendo todo mês', () => {
    expect(r.itens.some(i => /padaria/i.test(i.estabelecimento))).toBe(false);
  });

  it('NÃO conta compra parcelada como assinatura', () => {
    expect(r.itens.some(i => /sofa/i.test(i.estabelecimento))).toBe(false);
  });

  it('separa o total confirmado do total estimado', () => {
    expect(r.totalMensalConfirmado).toBeLessThan(r.totalMensal);
    expect(r.quantidadeConfirmada).toBe(2); // Netflix e Spotify
  });

  it('calcula o custo anual, que é o número que choca', () => {
    expect(r.totalAnual).toBeCloseTo(r.totalMensal * 12, 2);
  });
});

describe('detectarAssinaturas — com um mês só (precisa ser honesto)', () => {
  const leitura = lerExtrato(fixture('nubank-cartao.csv'));
  const r = detectarAssinaturas(leitura.transacoes, { mesesCobertos: mesesCobertos(leitura.transacoes) });

  it('avisa que não consegue observar repetição com um mês', () => {
    expect(r.baseDeEvidencia).toBe('um-mes');
    expect(r.aviso).toMatch(/um mês só/);
    expect(r.aviso).toMatch(/2 ou 3 meses/);
  });

  it('nunca afirma confiança alta sem ter visto repetição', () => {
    expect(r.itens.every(i => i.confianca === 'media')).toBe(true);
    expect(r.totalMensalConfirmado).toBe(0);
  });

  it('ainda assim reconhece os serviços conhecidos pelo nome', () => {
    const nomes = r.itens.map(i => i.estabelecimento.toLowerCase()).join(' ');
    expect(nomes).toMatch(/netflix/);
    expect(nomes).toMatch(/spotify/);
    expect(nomes).toMatch(/smart fit/);
  });
});

describe('detectarAssinaturas — detalhes', () => {
  it('reconhece pela palavra "assinatura" ou "mensalidade" na descrição', () => {
    const r = detectarAssinaturas([t('2026-03-05', 'ASSINATURA REVISTA XYZ', -39.9)], { mesesCobertos: ['2026-03'] });
    expect(r.quantidade).toBe(1);
    expect(r.itens[0].motivo).toMatch(/assinatura/);
  });

  it('agrupa o mesmo estabelecimento escrito de formas diferentes', () => {
    expect(chaveEstabelecimento('Compra no debito - NETFLIX.COM'))
      .toBe(chaveEstabelecimento('NETFLIX COM'));
  });

  it('tira número de documento longo da chave de agrupamento', () => {
    expect(chaveEstabelecimento('PIX ENVIADO 12345678 PADARIA'))
      .toBe(chaveEstabelecimento('PADARIA'));
  });

  it('tolerância de valor: 10% ou R$ 2, o que for maior', () => {
    expect(valoresParecidos(55.9, 59.9)).toBe(true);   // reajuste de 7%
    expect(valoresParecidos(10, 11.5)).toBe(true);     // R$ 1,50 em valor pequeno
    expect(valoresParecidos(100, 200)).toBe(false);
    expect(valoresParecidos(312.44, 489.10)).toBe(false);
  });

  it('usa a mediana, então um mês fora da curva não distorce o valor', () => {
    const r = detectarAssinaturas([
      t('2026-01-05', 'NETFLIX', -55.9),
      t('2026-02-05', 'NETFLIX', -55.9),
      t('2026-03-05', 'NETFLIX', -500),  // cobrança errada
    ], { mesesCobertos: ['2026-01', '2026-02', '2026-03'] });
    expect(r.itens[0].valorMensal).toBe(55.9);
  });

  it('ignora entradas', () => {
    const r = detectarAssinaturas([t('2026-03-05', 'NETFLIX ESTORNO', 55.9)], { mesesCobertos: ['2026-03'] });
    expect(r.quantidade).toBe(0);
  });

  it('ordena do mais caro para o mais barato', () => {
    const r = detectarAssinaturas([
      t('2026-03-01', 'SPOTIFY', -21.9),
      t('2026-03-02', 'NETFLIX', -55.9),
    ], { mesesCobertos: ['2026-03'] });
    expect(r.itens.map(i => i.valorMensal)).toEqual([55.9, 21.9]);
  });

  it('lista vazia não explode', () => {
    const r = detectarAssinaturas([], { mesesCobertos: [] });
    expect(r).toMatchObject({ quantidade: 0, totalMensal: 0, totalAnual: 0 });
  });
});

describe('detectarEncargos', () => {
  it('classifica cada tipo de encargo no grupo certo', () => {
    expect(classificarEncargo('Juros de rotativo').grupo).toBe('juros');
    expect(classificarEncargo('IOF Transacao Internacional').grupo).toBe('iof');
    expect(classificarEncargo('TARIFA PACOTE SERVICOS').grupo).toBe('tarifa');
    expect(classificarEncargo('Anuidade diferenciada').grupo).toBe('anuidade');
    expect(classificarEncargo('Encargos de atraso').grupo).toBe('multa');
    expect(classificarEncargo('JUROS CHEQUE ESPECIAL').grupo).toBe('juros');
  });

  it('o termo mais específico vence o mais genérico', () => {
    // "ENCARGO DE ATRASO" tem de ir para multa, não ficar em outro grupo.
    expect(classificarEncargo('ENCARGO DE ATRASO FATURA').rotulo).toBe('Multa e mora');
  });

  it('não marca compra comum como encargo', () => {
    expect(classificarEncargo('Netflix.com')).toBeNull();
    expect(classificarEncargo('SUPERMERCADO BOM PRECO')).toBeNull();
    expect(classificarEncargo('Uber Trip')).toBeNull();
  });

  it('soma por grupo e projeta o custo anual', () => {
    const r = detectarEncargos([
      t('2026-03-01', 'Juros de rotativo', -91.15),
      t('2026-03-02', 'Encargos de atraso', -38.44),
      t('2026-03-03', 'IOF', -4.32),
      t('2026-03-04', 'Anuidade', -12),
    ]);
    expect(r.total).toBe(145.91);
    expect(r.projecaoAnual).toBe(1750.92);
    // Ordenado por valor, do que mais dói para o que menos dói.
    expect(r.grupos.map(g => g.grupo)).toEqual(['juros', 'multa', 'anuidade', 'iof']);
    expect(r.grupos.map(g => g.total)).toEqual([91.15, 38.44, 12, 4.32]);
    expect(r.grupos[0].explicacao).toBeTruthy();
  });

  it('estorno de juros (entrada) não conta como juros pagos', () => {
    const r = detectarEncargos([
      t('2026-03-01', 'Juros de rotativo', -50),
      t('2026-03-02', 'Estorno de juros', 50),
    ]);
    expect(r.total).toBe(50);
    expect(r.quantidade).toBe(1);
  });

  it('acha os encargos nos arquivos reais de fixture', () => {
    const nubank = detectarEncargos(lerExtrato(fixture('nubank-cartao.csv')).transacoes);
    expect(nubank.total).toBeGreaterThan(0);
    expect(nubank.grupos.some(g => g.grupo === 'iof')).toBe(true);

    const itau = detectarEncargos(lerExtrato(fixture('itau-extrato.ofx')).transacoes);
    expect(itau.grupos.some(g => g.grupo === 'juros')).toBe(true);
    expect(itau.grupos.some(g => g.grupo === 'iof')).toBe(true);
  });

  it('sem encargo nenhum devolve zero, não null', () => {
    const r = detectarEncargos([t('2026-03-01', 'Padaria', -18.5)]);
    expect(r).toMatchObject({ total: 0, quantidade: 0, grupos: [] });
  });
});

describe('categorização', () => {
  it('o termo mais longo vence: Mercado Livre não é supermercado', () => {
    expect(categorizar('Mercado Livre - 3/10').categoria).toBe('Serviços');
    expect(categorizar('SUPERMERCADO LIDER').categoria).toBe('Mercado');
  });

  it('encargos ganham de qualquer outra categoria', () => {
    expect(categorizar('ANUIDADE CARTAO PARC 02/12').categoria).toBe('Encargos');
    expect(categorizar('JUROS CHEQUE ESPECIAL').categoria).toBe('Encargos');
  });

  it('cobre as categorias principais do dia a dia', () => {
    expect(categorizar('Netflix.com').categoria).toBe('Assinaturas');
    expect(categorizar('Uber Trip').categoria).toBe('Transporte');
    expect(categorizar('Drogaria Sao Joao').categoria).toBe('Saúde');
    expect(categorizar('ALUGUEL APTO').categoria).toBe('Moradia');
    expect(categorizar('SALARIO MENSAL').categoria).toBe('Renda');
    expect(categorizar('IFOOD').categoria).toBe('Alimentação');
    expect(categorizar('PIX RECEBIDO JOAO').categoria).toBe('Transferências');
  });

  it('cai em Outros quando não reconhece, com confiança baixa', () => {
    const c = categorizar('XPTO 4471 ZZ');
    expect(c.categoria).toBe('Outros');
    expect(c.confianca).toBe('baixa');
  });

  it('regra do usuário sobrepõe a regra padrão', () => {
    const regras = montarRegras([{ categoria: 'Educação', termos: ['Netflix'] }]);
    const c = categorizar('Netflix.com', regras);
    expect(c.categoria).toBe('Educação');
    expect(c.confianca).toBe('usuario');
  });

  it('regra do usuário funciona sem acento e sem caixa', () => {
    const regras = montarRegras([{ categoria: 'Lazer', termos: ['açaí'] }]);
    expect(categorizar('ACAI DA PRACA', regras).categoria).toBe('Lazer');
  });

  it('regra do usuário malformada é ignorada em vez de quebrar', () => {
    const regras = montarRegras([{ categoria: '', termos: [] }, null, { termos: ['x'] }]);
    expect(categorizar('Netflix.com', regras).categoria).toBe('Assinaturas');
  });

  it('soma por categoria só considera gastos e ordena pelo maior', () => {
    const ts = categorizarTransacoes([
      t('2026-03-01', 'SUPERMERCADO', -500),
      t('2026-03-02', 'Netflix.com', -55.9),
      t('2026-03-03', 'PADARIA', -20),
      t('2026-03-04', 'SALARIO', 5000),
    ]);
    const cats = totaisPorCategoria(ts);
    expect(cats[0]).toMatchObject({ categoria: 'Mercado', total: 520 });
    expect(cats.some(c => c.categoria === 'Renda')).toBe(false);
  });

  it('soma por estabelecimento agrupa parcelas da mesma compra', () => {
    const top = totaisPorEstabelecimento([
      t('2026-01-01', 'Sofa Loja - 1/10', -189.9),
      t('2026-02-01', 'Sofa Loja - 2/10', -189.9),
    ]);
    expect(top).toHaveLength(1);
    expect(top[0].total).toBe(379.8);
    expect(top[0].quantidade).toBe(2);
  });

  it('respeita o limite de estabelecimentos pedido', () => {
    const ts = Array.from({ length: 20 }, (_, i) => t('2026-03-01', 'LOJA ' + i, -(i + 1)));
    expect(totaisPorEstabelecimento(ts, 5)).toHaveLength(5);
  });
});

describe('estimarEconomia', () => {
  it('encargos entram integralmente e assinaturas com desconto', () => {
    const e = estimarEconomia({
      encargos: { total: 100 },
      assinaturas: { totalMensal: 200, quantidade: 4 },
      qtdMeses: 1,
    });
    expect(e.componentes.find(c => c.id === 'encargos').valorConsiderado).toBe(100);
    expect(e.componentes.find(c => c.id === 'assinaturas').valorConsiderado).toBe(80); // 40%
    expect(e.mensal).toBe(180);
    expect(e.anual).toBe(2160);
  });

  it('divide os encargos pelos meses do arquivo, para não inflar o mensal', () => {
    const e = estimarEconomia({
      encargos: { total: 300 }, assinaturas: { totalMensal: 0, quantidade: 0 }, qtdMeses: 3,
    });
    expect(e.mensal).toBe(100);
  });

  it('mostra o potencial máximo separado da estimativa conservadora', () => {
    const e = estimarEconomia({
      encargos: { total: 0 }, assinaturas: { totalMensal: 200, quantidade: 4 }, qtdMeses: 1,
    });
    expect(e.mensal).toBe(80);
    expect(e.potencialMaximoMensal).toBe(200);
  });

  it('explica de onde veio cada número', () => {
    const e = estimarEconomia({
      encargos: { total: 50 }, assinaturas: { totalMensal: 100, quantidade: 2 }, qtdMeses: 1,
    });
    for (const c of e.componentes) {
      expect(c.nota).toBeTruthy();
      expect(c.valorEncontrado).toBeGreaterThan(0);
      expect(c.fator).toBeGreaterThan(0);
    }
  });

  it('permite ajustar os fatores sem mexer na lógica', () => {
    const e = estimarEconomia({
      encargos: { total: 0 }, assinaturas: { totalMensal: 100, quantidade: 1 },
      qtdMeses: 1, fatores: { assinaturas: 1 },
    });
    expect(e.mensal).toBe(100);
  });

  it('fatura limpa devolve zero e temAchado false', () => {
    const e = estimarEconomia({
      encargos: { total: 0 }, assinaturas: { totalMensal: 0, quantidade: 0 }, qtdMeses: 1,
    });
    expect(e.mensal).toBe(0);
    expect(e.temAchado).toBe(false);
    expect(e.componentes).toEqual([]);
  });
});

describe('gerarRaioX — relatório completo', () => {
  const r = gerarRaioX(fixture('nubank-cartao-3meses.csv'));

  it('monta o relatório inteiro a partir do arquivo', () => {
    expect(r.ok).toBe(true);
    expect(r.resumo.banco).toBe('Nubank');
    expect(r.resumo.qtdMeses).toBe(3);
    expect(r.resumo.periodo).toBe('janeiro de 2026 a março de 2026');
    expect(r.resumo.transacoes).toBe(21);
  });

  it('traz todas as seções que o cliente comprou', () => {
    expect(r.assinaturas.quantidade).toBeGreaterThan(0);
    expect(r.parcelas.quantidade).toBeGreaterThan(0);
    expect(r.encargos.total).toBeGreaterThan(0);
    expect(r.categorias.length).toBeGreaterThan(0);
    expect(r.estabelecimentos.length).toBeGreaterThan(0);
    expect(r.economia.temAchado).toBe(true);
  });

  it('a média mensal considera os meses do arquivo', () => {
    expect(r.resumo.mediaMensalSaidas).toBeCloseTo(r.resumo.totalSaidas / 3, 2);
  });

  it('o período de um mês só é descrito como um mês', () => {
    const um = gerarRaioX(fixture('nubank-cartao.csv'));
    expect(um.resumo.qtdMeses).toBe(1);
    expect(um.resumo.periodo).toBe('março de 2026');
  });

  it('funciona com extrato OFX, não só com fatura CSV', () => {
    const ofx = gerarRaioX(fixture('inter-extrato.ofx'));
    expect(ofx.ok).toBe(true);
    expect(ofx.resumo.banco).toBe('Inter');
    expect(ofx.encargos.grupos.some(g => g.grupo === 'tarifa')).toBe(true);
  });

  it('pede mapeamento manual quando não reconhece o banco', () => {
    const r2 = gerarRaioX(fixture('banco-desconhecido.csv'));
    expect(r2.ok).toBe(false);
    expect(r2.precisaMapeamento).toBe(true);
    expect(r2.leitura.sugestao).toBeTruthy();
  });

  it('funciona com o mapeamento manual informado', () => {
    const r2 = gerarRaioX(fixture('banco-desconhecido.csv'), {
      mapa: { data: 'Dt Mov', descricao: 'Hist', valor: 'Mont' },
    });
    expect(r2.ok).toBe(true);
    expect(r2.resumo.transacoes).toBe(3);
  });

  it('aceita regras de categoria do usuário', () => {
    const r2 = gerarRaioX(fixture('nubank-cartao.csv'), {
      regrasUsuario: [{ categoria: 'Educação', termos: ['Netflix'] }],
    });
    expect(r2.transacoes.find(x => /netflix/i.test(x.descricao)).categoria).toBe('Educação');
  });

  it('arquivo inválido devolve erro tratado, não exceção', () => {
    expect(gerarRaioX('').ok).toBe(false);
    expect(gerarRaioX('conteudo qualquer sem estrutura').ok).toBe(false);
  });
});

describe('prévia grátis', () => {
  const r = gerarRaioX(fixture('nubank-cartao-3meses.csv'));

  it('mostra só totais, nunca a lista de itens', () => {
    const texto = JSON.stringify(r.previa);
    expect(r.previa.assinaturas.totalMensal).toBeGreaterThan(0);
    expect(r.previa.assinaturas.itens).toBeUndefined();
    expect(r.previa.encargos.grupos).toBeUndefined();
    expect(r.previa.transacoes).toBe(21); // a contagem, não as transações
    expect(Array.isArray(r.previa.transacoes)).toBe(false);
  });

  it('não vaza nenhum nome de estabelecimento', () => {
    const texto = JSON.stringify(r.previa).toUpperCase();
    for (const nome of ['NETFLIX', 'SPOTIFY', 'SMART FIT', 'SUPERMERCADO', 'PADARIA', 'SOFA', 'UBER']) {
      expect(texto).not.toContain(nome);
    }
  });

  it('não vaza data exata de transação', () => {
    expect(JSON.stringify(r.previa)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('diz quantos itens o relatório completo destrava', () => {
    expect(r.previa.itensNoRelatorioCompleto).toBeGreaterThan(0);
  });

  it('traz o gancho de venda: o valor por ano', () => {
    expect(r.previa.economia.anual).toBeGreaterThan(0);
  });
});

describe('card de compartilhamento — privacidade', () => {
  const r = gerarRaioX(fixture('nubank-cartao-3meses.csv'));
  const card = r.card;
  const texto = JSON.stringify(card).toUpperCase();

  it('não contém nome de nenhum estabelecimento', () => {
    for (const nome of ['NETFLIX', 'SPOTIFY', 'SMART FIT', 'SUPERMERCADO', 'BOM PRECO', 'PADARIA', 'PAO QUENTE', 'SOFA', 'LOJA MOVEL', 'UBER']) {
      expect(texto).not.toContain(nome);
    }
  });

  it('não contém data exata nenhuma', () => {
    expect(JSON.stringify(card)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(JSON.stringify(card)).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
  });

  it('não contém nome do banco nem número de conta', () => {
    expect(texto).not.toContain('NUBANK');
    expect(texto).not.toContain('ITAU');
    expect(texto).not.toContain('INTER');
  });

  it('não contém a lista de transações', () => {
    expect(card.transacoes).toBeUndefined();
    expect(card.itens).toBeUndefined();
  });

  it('traz o essencial para a pessoa querer compartilhar', () => {
    expect(card.titulo).toBeTruthy();
    expect(card.destaqueValor).toBeGreaterThan(0);
    expect(card.destaqueTexto).toMatch(/R\$/);
    expect(card.linhas.length).toBeGreaterThan(0);
    expect(card.marca).toContain('raio-x');
  });

  it('as linhas são agregados rotulados, sem identificar nada', () => {
    for (const l of card.linhas) {
      expect(typeof l.valor).toBe('number');
      expect(l.rotulo).toMatch(/assinatura|Juros|Parcelas/i);
    }
  });

  it('diz quantos meses analisou sem dizer quais', () => {
    expect(card.rodape).toBe('Análise de 3 meses de fatura');
    expect(card.rodape).not.toMatch(/janeiro|mar[çc]o|2026/i);
  });

  it('fatura limpa gera card honesto em vez de número inventado', () => {
    const limpo = montarCard({
      resumo: { qtdMeses: 1 },
      assinaturas: { totalMensal: 0, quantidade: 0 },
      encargos: { total: 0 },
      parcelas: { faltaPagarTotal: 0 },
      economia: { anual: 0 },
    });
    expect(limpo.destaqueTexto).toMatch(/enxuta/);
    expect(limpo.linhas).toEqual([]);
  });
});

describe('encargo não vira assinatura', () => {
  it('seguro embutido e anuidade ficam só nos encargos, mesmo com palavra de catálogo', () => {
    const tx = [
      { data: '2026-10-10', descricao: 'SEGURO PROTECAO CARTAO', valor: -12.9 },
      { data: '2026-10-10', descricao: 'ANUIDADE CARTAO', valor: -32 },
      { data: '2026-10-02', descricao: 'ASSINATURA STREAMING FILMES', valor: -55.9 },
    ];
    const r = detectarAssinaturas(tx, { mesesCobertos: ['2026-10'] });
    expect(r.itens.map(i => i.estabelecimento)).toEqual(['ASSINATURA STREAMING FILMES']);
  });
});
