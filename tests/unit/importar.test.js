// Importação de extrato para o app: mês certo, duplicados, parcelas futuras.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  prepararImportacao, aplicarImportacao, resumirImportacao, projetarParcelasFuturas,
} from '../../js/lib/importar.js';

const fixture = (nome) =>
  fs.readFileSync(path.join(import.meta.dirname, '../fixtures/bancos', nome), 'utf8');

const t = (data, descricao, valor, extra = {}) =>
  ({ data, descricao, valor, tipo: valor < 0 ? 's' : 'e', ...extra });

describe('conversão para o formato do app', () => {
  const p = prepararImportacao(null, { transacoes: [t('2026-03-05', 'Netflix.com', -55.9)] });
  const [lanc] = p.meses[0].novos;

  it('guarda o valor sempre positivo, com o sinal no tipo', () => {
    expect(lanc.valor).toBe(55.9);
    expect(lanc.tipo).toBe('s');
  });

  it('entrada vira tipo e', () => {
    const r = prepararImportacao(null, { transacoes: [t('2026-03-05', 'Salário', 5000)] });
    expect(r.meses[0].novos[0]).toMatchObject({ tipo: 'e', valor: 5000 });
  });

  it('preenche a categoria detectada e marca a origem', () => {
    expect(lanc.categoria).toBe('Assinaturas');
    expect(lanc.fonte).toBe('importacao');
    expect(lanc.fonte_data).toBe('2026-03-05');
  });

  it('descrição vazia não gera lançamento sem nome', () => {
    const r = prepararImportacao(null, { transacoes: [t('2026-03-05', '', -10)] });
    expect(r.meses[0].novos[0].descricao).toBe('Lançamento importado');
  });

  it('arredonda o valor em centavos', () => {
    const r = prepararImportacao(null, { transacoes: [t('2026-03-05', 'X', -10.005)] });
    expect(r.meses[0].novos[0].valor).toBe(10.01);
  });
});

describe('cada lançamento vai para o mês certo', () => {
  const p = prepararImportacao(null, {
    transacoes: [
      t('2026-01-15', 'Janeiro', -100),
      t('2026-02-15', 'Fevereiro', -100),
      t('2026-12-31', 'Dezembro', -100),
    ],
    projetarParcelas: false,
  });

  it('usa a chave mb_YYYY_M com mês 0-11', () => {
    expect(p.meses.map(m => m.chave)).toEqual(['mb_2026_0', 'mb_2026_1', 'mb_2026_11']);
  });

  it('ordena os meses cronologicamente', () => {
    const fora = prepararImportacao(null, {
      transacoes: [t('2026-05-01', 'B', -1), t('2026-02-01', 'A', -1)],
      projetarParcelas: false,
    });
    expect(fora.meses.map(m => m.chave)).toEqual(['mb_2026_1', 'mb_2026_4']);
  });

  it('não perde lançamento do último dia do mês', () => {
    const r = prepararImportacao(null, { transacoes: [t('2026-01-31', 'Fim', -1)], projetarParcelas: false });
    expect(r.meses[0].chave).toBe('mb_2026_0');
  });
});

describe('detecção de duplicados', () => {
  it('reconhece pelo código do banco, mesmo com descrição diferente', () => {
    const existentes = {
      mb_2026_2: [{ tipo: 's', valor: 55.9, descricao: 'Netflix (editado por mim)', fonte_id: 'ABC1' }],
    };
    const p = prepararImportacao(null, {
      transacoes: [t('2026-03-05', 'NETFLIX.COM', -55.9, { id: 'ABC1' })],
      dadosExistentes: existentes, projetarParcelas: false,
    });
    expect(p.totalNovos).toBe(0);
    expect(p.meses[0].duplicados[0].motivoDuplicado).toBe('mesmo-id-do-banco');
  });

  it('reconhece por tipo, valor e descrição iguais quando não há código', () => {
    const existentes = { mb_2026_2: [{ tipo: 's', valor: 55.9, descricao: 'Netflix.com' }] };
    const p = prepararImportacao(null, {
      transacoes: [t('2026-03-05', 'Netflix.com', -55.9)],
      dadosExistentes: existentes, projetarParcelas: false,
    });
    expect(p.totalDuplicados).toBe(1);
    expect(p.meses[0].duplicados[0].motivoDuplicado).toBe('ja-existe-no-app');
  });

  it('ignora acento e caixa ao comparar a descrição', () => {
    const existentes = { mb_2026_2: [{ tipo: 's', valor: 20, descricao: 'Açaí da Praça' }] };
    const p = prepararImportacao(null, {
      transacoes: [t('2026-03-05', 'ACAI DA PRACA', -20)],
      dadosExistentes: existentes, projetarParcelas: false,
    });
    expect(p.totalDuplicados).toBe(1);
  });

  it('mesma descrição em MÊS diferente não é duplicado', () => {
    const existentes = { mb_2026_2: [{ tipo: 's', valor: 55.9, descricao: 'Netflix.com' }] };
    const p = prepararImportacao(null, {
      transacoes: [t('2026-04-05', 'Netflix.com', -55.9)],
      dadosExistentes: existentes, projetarParcelas: false,
    });
    expect(p.totalNovos).toBe(1);
  });

  it('valor diferente não é duplicado', () => {
    const existentes = { mb_2026_2: [{ tipo: 's', valor: 55.9, descricao: 'Netflix.com' }] };
    const p = prepararImportacao(null, {
      transacoes: [t('2026-03-05', 'Netflix.com', -59.9)],
      dadosExistentes: existentes, projetarParcelas: false,
    });
    expect(p.totalNovos).toBe(1);
  });

  it('entrada e saída de mesmo valor e descrição não se confundem', () => {
    const existentes = { mb_2026_2: [{ tipo: 's', valor: 100, descricao: 'Transferência' }] };
    const p = prepararImportacao(null, {
      transacoes: [t('2026-03-05', 'Transferência', 100)],
      dadosExistentes: existentes, projetarParcelas: false,
    });
    expect(p.totalNovos).toBe(1);
  });

  it('linha repetida DENTRO do próprio arquivo entra uma vez só', () => {
    const p = prepararImportacao(null, {
      transacoes: [t('2026-03-05', 'Padaria', -18.5), t('2026-03-05', 'Padaria', -18.5)],
      projetarParcelas: false,
    });
    expect(p.totalNovos).toBe(1);
    expect(p.meses[0].duplicados[0].motivoDuplicado).toBe('repetido-no-arquivo');
  });

  it('reimportar o mesmo arquivo não duplica nada', () => {
    const txt = fixture('nubank-conta.csv');
    const p1 = prepararImportacao(txt, { projetarParcelas: false });
    const { porMes } = aplicarImportacao(p1, {});
    const p2 = prepararImportacao(txt, { dadosExistentes: porMes, projetarParcelas: false });
    expect(p2.totalNovos).toBe(0);
    expect(p2.totalDuplicados).toBe(p1.totalNovos);
  });

  it('reimportar com as parcelas futuras também não duplica', () => {
    const txt = fixture('nubank-cartao.csv');
    const p1 = prepararImportacao(txt);
    const { porMes } = aplicarImportacao(p1, {});
    const p2 = prepararImportacao(txt, { dadosExistentes: porMes });
    expect(p2.totalNovos).toBe(0);
  });
});

describe('parcelas futuras', () => {
  it('projeta as parcelas que faltam nos meses seguintes', () => {
    const futuras = projetarParcelasFuturas([t('2026-03-12', 'Sofa Loja - 3/10', -189.9)]);
    expect(futuras).toHaveLength(7);
    expect(futuras[0]).toMatchObject({ chave: 'mb_2026_3', numero: 4 });
    expect(futuras[6]).toMatchObject({ chave: 'mb_2026_9', numero: 10 });
    expect(futuras[0].lancamento.descricao).toBe('Sofa Loja 4/10');
    expect(futuras[0].lancamento.valor).toBe(189.9);
  });

  it('vira o ano corretamente', () => {
    const futuras = projetarParcelasFuturas([t('2026-11-10', 'TV - 1/4', -500)]);
    expect(futuras.map(f => f.chave)).toEqual(['mb_2026_11', 'mb_2027_0', 'mb_2027_1']);
  });

  it('última parcela não gera nada no futuro', () => {
    expect(projetarParcelasFuturas([t('2026-03-12', 'Fim - 10/10', -100)])).toEqual([]);
  });

  it('com a compra em vários meses, parte da parcela mais recente', () => {
    const futuras = projetarParcelasFuturas([
      t('2026-01-12', 'Sofa - 1/10', -189.9),
      t('2026-02-12', 'Sofa - 2/10', -189.9),
      t('2026-03-12', 'Sofa - 3/10', -189.9),
    ]);
    expect(futuras).toHaveLength(7);
    expect(futuras[0].chave).toBe('mb_2026_3');
  });

  it('marca o número e o total da parcela no lançamento', () => {
    const [f] = projetarParcelasFuturas([t('2026-03-12', 'Sofa - 3/10', -189.9)]);
    expect(f.lancamento).toMatchObject({
      fonte: 'importacao-parcela', parcela_num: 4, parcela_total: 10, tipo: 's',
    });
  });

  it('não projeta nada para quem não tem parcela', () => {
    expect(projetarParcelasFuturas([t('2026-03-05', 'Netflix.com', -55.9)])).toEqual([]);
  });

  it('não projeta a partir de entrada (estorno)', () => {
    expect(projetarParcelasFuturas([t('2026-03-05', 'Estorno - 3/10', 189.9)])).toEqual([]);
  });

  it('dá para desligar a projeção', () => {
    const p = prepararImportacao(null, {
      transacoes: [t('2026-03-12', 'Sofa - 3/10', -189.9)], projetarParcelas: false,
    });
    expect(p.parcelasFuturas).toEqual([]);
    expect(p.meses).toHaveLength(1);
  });

  it('as parcelas futuras entram nos meses da prévia', () => {
    const p = prepararImportacao(null, { transacoes: [t('2026-03-12', 'Sofa - 3/10', -189.9)] });
    expect(p.meses).toHaveLength(8); // março + 7 futuros
    expect(p.meses[1].novos[0].descricao).toBe('Sofa 4/10');
  });
});

describe('aplicarImportacao', () => {
  const p = prepararImportacao(null, {
    transacoes: [t('2026-03-05', 'Novo', -100), t('2026-04-05', 'Outro', -200)],
    projetarParcelas: false,
  });

  it('acrescenta aos lançamentos já existentes, sem apagar', () => {
    const existentes = { mb_2026_2: [{ tipo: 'e', valor: 5000, descricao: 'Salário' }] };
    const { porMes } = aplicarImportacao(p, existentes);
    expect(porMes.mb_2026_2).toHaveLength(2);
    expect(porMes.mb_2026_2[0].descricao).toBe('Salário');
    expect(porMes.mb_2026_2[1].descricao).toBe('Novo');
  });

  it('importa só os meses selecionados', () => {
    const { porMes, adicionados, mesesAfetados } = aplicarImportacao(p, {}, ['mb_2026_2']);
    expect(mesesAfetados).toEqual(['mb_2026_2']);
    expect(adicionados).toBe(1);
    expect(porMes.mb_2026_3).toBeUndefined();
  });

  it('não mexe em mês sem nada novo', () => {
    const existentes = { mb_2026_2: [{ tipo: 's', valor: 100, descricao: 'Novo' }] };
    const p2 = prepararImportacao(null, {
      transacoes: [t('2026-03-05', 'Novo', -100)], dadosExistentes: existentes, projetarParcelas: false,
    });
    const { porMes, adicionados } = aplicarImportacao(p2, existentes);
    expect(adicionados).toBe(0);
    expect(Object.keys(porMes)).toEqual([]);
  });

  it('dados existentes corrompidos não derrubam a importação', () => {
    const { porMes } = aplicarImportacao(p, { mb_2026_2: 'não é array' });
    expect(porMes.mb_2026_2).toHaveLength(1);
  });
});

describe('leitura de arquivo de verdade', () => {
  it('importa a fatura do Nubank inteira', () => {
    const p = prepararImportacao(fixture('nubank-cartao.csv'), { projetarParcelas: false });
    expect(p.ok).toBe(true);
    expect(p.banco).toBe('Nubank');
    expect(p.totalNovos).toBe(18);
    expect(p.meses[0].chave).toBe('mb_2026_2');
  });

  it('importa extrato OFX', () => {
    const p = prepararImportacao(fixture('inter-extrato.ofx'), { projetarParcelas: false });
    expect(p.ok).toBe(true);
    expect(p.totalNovos).toBe(8);
  });

  it('o pagamento da fatura entra como entrada, não como gasto', () => {
    const p = prepararImportacao(fixture('nubank-cartao.csv'), { projetarParcelas: false });
    const pag = p.meses[0].novos.find(l => /pagamento recebido/i.test(l.descricao));
    expect(pag.tipo).toBe('e');
  });

  it('pede mapeamento manual para banco desconhecido', () => {
    const p = prepararImportacao(fixture('banco-desconhecido.csv'));
    expect(p.ok).toBe(false);
    expect(p.precisaMapeamento).toBe(true);
  });

  it('funciona com o mapeamento manual', () => {
    const p = prepararImportacao(fixture('banco-desconhecido.csv'), {
      mapa: { data: 'Dt Mov', descricao: 'Hist', valor: 'Mont' }, projetarParcelas: false,
    });
    expect(p.ok).toBe(true);
    expect(p.totalNovos).toBe(3);
  });

  it('aplica as regras de categoria do usuário', () => {
    const p = prepararImportacao(fixture('nubank-cartao.csv'), {
      regrasUsuario: [{ categoria: 'Educação', termos: ['Netflix'] }], projetarParcelas: false,
    });
    expect(p.meses[0].novos.find(l => /netflix/i.test(l.descricao)).categoria).toBe('Educação');
  });
});

describe('resumirImportacao', () => {
  it('conta novos, duplicados e parcelas em português', () => {
    const p = prepararImportacao(null, {
      transacoes: [t('2026-03-12', 'Sofa - 3/10', -189.9), t('2026-03-05', 'Netflix', -55.9)],
    });
    const txt = resumirImportacao(p);
    expect(txt).toMatch(/lançamentos novos/);
    expect(txt).toMatch(/parcelas futuras projetadas/);
    expect(txt).toMatch(/em \d+ meses/);
  });

  it('usa singular quando é um só', () => {
    const p = prepararImportacao(null, { transacoes: [t('2026-03-05', 'X', -1)], projetarParcelas: false });
    expect(resumirImportacao(p)).toMatch(/1 lançamento novo, em 1 mês/);
  });

  it('erro de leitura devolve a mensagem do leitor', () => {
    const p = prepararImportacao('lixo sem estrutura');
    expect(resumirImportacao(p)).toMatch(/não parece um extrato/);
  });
});
