// Fatura em PDF: o leitor genérico (linhas → transações) e, de ponta a ponta,
// o pdf.js lendo uma fatura FICTÍCIA no layout da XP (dados inventados,
// gerada por tests/fixtures/pdf/gerar_fixture_xp.py), com e sem senha.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { lerFaturaPDF, dataDeReferencia, detectarBanco } from '../../js/lib/fatura-pdf.js';
import { agruparLinhas, contarTexto } from '../../js/lib/pdf-linhas.js';
import { gerarRaioX } from '../../js/lib/raiox.js';
import { prepararImportacao } from '../../js/lib/importar.js';

const somaSaidas = (ts) => Math.round(ts.filter(t => t.valor < 0).reduce((s, t) => s - t.valor, 0) * 100) / 100;

describe('agruparLinhas', () => {
  it('junta pedaços da mesma altura, da esquerda para a direita, e separa colunas', () => {
    const linhas = agruparLinhas([[
      { str: 'MERCADO', x: 95, y: 500, w: 30 },
      { str: '14/10/26', x: 48, y: 500.8, w: 28 },
      { str: '1.063,71', x: 460, y: 500, w: 30 },
      { str: 'Data', x: 48, y: 520, w: 15 },
    ]]);
    expect(linhas).toEqual(['Data', '14/10/26  MERCADO  1.063,71']);
  });

  it('conta o texto para reconhecer PDF que é só imagem', () => {
    expect(contarTexto([[{ str: '  ' }], []])).toBe(0);
    expect(contarTexto([[{ str: 'abc' }]])).toBe(3);
  });
});

describe('lerFaturaPDF (linhas)', () => {
  const xp = [
    'Vencimento  Pagamento total  Pagamento mínimo',
    '20/11/2026  R$ 2.005,57  R$ 299,81',
    '13/11/2026  9000000001  DM  11/11/2026  N',
    'Beneficiário Banco XP S.A. - CNPJ: 00.000.000/0001-00',
    'Fatura fechada em  Próximo fechamento  Melhor dia de compra',
    '12/11/2026  14/12/2026  15/12/2026',
    'Data  Descrição  R$  US$',
    '14/11/25  STREAMING EXEMPLO BR - Parcela 12/12  13,90  0,00',
    '03/02/26  Parcela de Retirada Fund Visa - Parcela 10/12  369,98',
    '14/10/26  MERCADO ONLINE*COMPRAS  1.063,71  0,00',
    '17/10/26  IOF Transacoes Exterior R$  3,85',
    '17/10/26  SOFTWARE* ASSINATURA  110,00  21,73',
    '20/10/26  Pagamento de fatura  -1.500,00',
    'Subtotal  1.590,59',
    'Saque crédito nacional  R$ 15,00 + 4,12% ao mês + IOF',
  ];

  it('lê os lançamentos e ignora resumo, boleto, subtotal e encargos', () => {
    const r = lerFaturaPDF(xp);
    expect(r.ok).toBe(true);
    expect(r.formato).toBe('pdf');
    expect(r.documento).toBe('fatura');
    expect(r.banco).toBe('XP');
    expect(r.transacoes).toHaveLength(6);
    expect(r.transacoes.map(t => t.descricao)).toContain('IOF Transacoes Exterior');
  });

  it('despesa vira saída (negativa), pagamento vira entrada; usa a coluna R$, não a US$', () => {
    const r = lerFaturaPDF(xp);
    const por = (d) => r.transacoes.find(t => t.descricao.startsWith(d));
    expect(por('MERCADO').valor).toBe(-1063.71);
    expect(por('SOFTWARE').valor).toBe(-110);
    expect(por('Pagamento de fatura').valor).toBe(1500);
    expect(somaSaidas(r.transacoes)).toBe(1561.44);
  });

  it('parcela de compra antiga conta na data da fatura e guarda a data da compra', () => {
    const r = lerFaturaPDF(xp);
    expect(r.referencia).toBe('2026-11-12');
    const p = r.transacoes.find(t => t.descricao.startsWith('STREAMING'));
    expect(p.data).toBe('2026-11-12');
    expect(p.dataCompra).toBe('2025-11-14');
    expect(p.descricao).toMatch(/Parcela 12\/12$/);
    expect(r.transacoes.find(t => t.descricao.startsWith('MERCADO')).data).toBe('2026-10-14');
  });

  it('data por extenso sem ano ("08 OUT") e virada de ano', () => {
    const r = lerFaturaPDF([
      'Nu Pagamentos S.A.',
      'Data de vencimento: 15/01/2027',
      '28 DEZ  Uber *Trip  25,90',
      '02 JAN  Padaria Central  R$ 12,40',
      '03 JAN  Estorno Loja  -R$ 30,00',
    ]);
    expect(r.banco).toBe('Nubank');
    expect(r.transacoes.map(t => [t.data, t.valor])).toEqual([
      ['2026-12-28', -25.9],
      ['2027-01-02', -12.4],
      ['2027-01-03', 30],
    ]);
  });

  it('Nubank: vencimento por extenso, parcela "- 10/12" e pagamento positivo que é crédito', () => {
    const r = lerFaturaPDF([
      'Data do vencimento: 21 AGO 2023',
      'Total de compras, 14 JUL a 14 AGO 300,00',
      'Nu Pagamentos S.A. - Instituição de Pagamento',
      'Fechamento da próxima fatura  14 SET 2023',
      'TRANSAÇÕES DE 14 JUL A 14 AGO VALORES EM R$',
      '14 JUL Posto Exemplo*Combust - 10/12 50,00',
      '02 AGO Loja Exemplo 250,00',
      '20 JUL Pagamento em 20 JUL 400,00',
      'FATURA 21 AGO 2023 EMISSÃO E ENVIO 14 AGO 2023',
    ], { anoPadrao: 2026 });
    expect(r.banco).toBe('Nubank');
    expect(r.referencia).toBe('2023-08-13');
    expect(r.transacoes.map(t => [t.data, t.valor])).toEqual([
      ['2023-07-14', -50], ['2023-07-20', 400], ['2023-08-02', -250],
    ]);
  });

  it('Inter: data com ano por extenso, "R$" antes do valor e "+ R$" como crédito', () => {
    const r = lerFaturaPDF([
      'CARTÃO 5100 ···· ···· 0000',
      'DATA MOVIMENTAÇÃO VALOR',
      '10 dez 2020 Pagamento On Line + R$ 100,00',
      '06 dez 2020 Telefone Exemplo*Pacote R$ 99,90',
      '30 dez 2020 Telefone Exemplo*Diaria R$ 0,99',
      'Você não teve compras parceladas até o fechamento da fatura atual.',
      'PAGAVEL EM QUALQUER BANCO, MESMO APOS O VENCIMENTO 15/01/2021',
      'BANCO INTER S/A CNPJ: 00.000.000/0001-00',
      '05/01/2021 00000000000 OUTROS',
    ]);
    expect(r.banco).toBe('Inter');
    expect(r.referencia).toBe('2021-01-07');
    expect(r.transacoes.map(t => [t.data, t.valor, t.descricao])).toEqual([
      ['2020-12-06', -99.9, 'Telefone Exemplo*Pacote'],
      ['2020-12-10', 100, 'Pagamento On Line'],
      ['2020-12-30', -0.99, 'Telefone Exemplo*Diaria'],
    ]);
  });

  it('"Pagamento de boleto" com o cartão continua sendo despesa', () => {
    const r = lerFaturaPDF(['Vencimento 20/11/2026', '05/11/26  Pagamento de boleto  80,00']);
    expect(r.transacoes[0].valor).toBe(-80);
  });

  it('sem nenhum lançamento, devolve ok: false com mensagem', () => {
    const r = lerFaturaPDF(['Encargos da fatura', 'Juros de rotativo  16,99% ao mês']);
    expect(r.ok).toBe(false);
    expect(r.mensagem).toMatch(/CSV ou OFX/);
  });

  it('acha a data de fechamento mesmo com o rótulo numa linha e a data na outra', () => {
    expect(dataDeReferencia('Fatura fechada em  Próximo fechamento\n12/11/2026  14/12/2026'))
      .toEqual({ ano: 2026, mes: 10, dia: 12 });
    expect(dataDeReferencia('Vencimento\n20/11/2026')).toEqual({ ano: 2026, mes: 10, dia: 12 });
  });

  it('XP vem antes de Santander (o boleto da XP é do Santander)', () => {
    expect(detectarBanco('Santander 033-7 ... Beneficiário Banco XP S.A.')).toBe('XP');
  });

  it('o Importar do app aceita os lançamentos do PDF e projeta as parcelas', () => {
    const p = prepararImportacao(null, { transacoes: lerFaturaPDF(xp).transacoes, projetarParcelas: true });
    expect(p.ok).toBe(true);
    // 6 lançamentos da fatura + as 2 parcelas que faltam da "Parcela 10/12", lançadas nos meses seguintes
    expect(p.parcelasFuturas).toHaveLength(2);
    expect(p.totalNovos).toBe(8);
    const reimportado = prepararImportacao(null, {
      transacoes: lerFaturaPDF(xp).transacoes,
      dadosExistentes: Object.fromEntries(p.meses.map(m => [m.chave, m.novos])),
    });
    expect(reimportado.totalNovos).toBe(0); // mesmo PDF de novo não duplica
  });

  it('o Raio-X aceita a leitura pronta do PDF', () => {
    const r = gerarRaioX(null, { leitura: lerFaturaPDF(xp) });
    expect(r.ok).toBe(true);
    expect(r.resumo.formato).toBe('pdf');
    expect(r.resumo.banco).toBe('XP');
    expect(r.parcelas.quantidade).toBeGreaterThan(0);
  });
});

// ── Ponta a ponta com o pdf.js de verdade (o mesmo que vai para o site) ──────
describe('PDF fictício no layout XP, lido pelo pdf.js', () => {
  const raiz = path.join(import.meta.dirname, '../..');
  const fixture = (n) => new Uint8Array(fs.readFileSync(path.join(raiz, 'tests/fixtures/pdf', n)));
  let pdfjs;

  beforeAll(async () => {
    pdfjs = await import(pathToFileURL(path.join(raiz, 'vendor/pdfjs/pdf.min.js')).href);
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(raiz, 'vendor/pdfjs/pdf.worker.min.js')).href;
  });

  async function linhasDe(dados, senha) {
    const doc = await pdfjs.getDocument({ data: dados, password: senha, isEvalSupported: false, disableFontFace: true, standardFontDataUrl: path.join(raiz, 'vendor/pdfjs/standard_fonts/') }).promise;
    const paginas = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const c = await (await doc.getPage(n)).getTextContent();
      paginas.push(c.items.filter(i => typeof i.str === 'string')
        .map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })));
    }
    await doc.destroy();
    return agruparLinhas(paginas);
  }

  it('lê os 10 lançamentos e soma as despesas certo', async () => {
    const r = lerFaturaPDF(await linhasDe(fixture('fatura-xp-ficticia.pdf')));
    expect(r.ok).toBe(true);
    expect(r.banco).toBe('XP');
    expect(r.referencia).toBe('2026-11-12');
    expect(r.transacoes).toHaveLength(10);
    expect(somaSaidas(r.transacoes)).toBe(2005.57);
    expect(r.transacoes.filter(t => t.valor > 0).map(t => t.valor)).toEqual([1500]);
  });

  it('PDF com senha: sem a senha recusa; com a senha certa lê igual', async () => {
    await expect(linhasDe(fixture('fatura-xp-ficticia-senha.pdf'))).rejects.toMatchObject({ name: 'PasswordException' });
    await expect(linhasDe(fixture('fatura-xp-ficticia-senha.pdf'), 'errada')).rejects.toMatchObject({ name: 'PasswordException' });
    const r = lerFaturaPDF(await linhasDe(fixture('fatura-xp-ficticia-senha.pdf'), '12345'));
    expect(r.transacoes).toHaveLength(10);
    expect(somaSaidas(r.transacoes)).toBe(2005.57);
  });
});
