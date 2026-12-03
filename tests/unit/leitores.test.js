// Leitura de CSV e OFX: números em pt-BR, datas ambíguas, dialetos de banco e
// o mapeamento manual para bancos não reconhecidos.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parseCSV, detectarDelimitador, acharCabecalho, parseCSVObjetos, removerBOM } from '../../js/lib/parse-csv.js';
import { parseValor, parseData, dataISO, normalizarTexto } from '../../js/lib/valores.js';
import { parseOFX, pareceOFX } from '../../js/lib/parse-ofx.js';
import { lerCSVBanco, detectarDialeto, mapearManual, BANCOS_SUPORTADOS } from '../../js/lib/bancos.js';

const fixture = (nome) =>
  fs.readFileSync(path.join(import.meta.dirname, '../fixtures/bancos', nome), 'utf8');

describe('parseValor — dinheiro em formato brasileiro', () => {
  it('lê pt-BR com milhar e decimal', () => {
    expect(parseValor('1.234,56')).toBe(1234.56);
    expect(parseValor('R$ 1.234,56')).toBe(1234.56);
    expect(parseValor('12.345.678,90')).toBe(12345678.9);
  });

  it('lê en-US sem confundir com pt-BR', () => {
    expect(parseValor('1,234.56')).toBe(1234.56);
    expect(parseValor('55.90')).toBe(55.9);
  });

  it('não transforma 1.234 em 1.234 (o erro clássico de milhar virar decimal)', () => {
    expect(parseValor('1.234')).toBe(1234);
    expect(parseValor('1.234.567')).toBe(1234567);
  });

  it('entende negativos em todas as notações que os bancos usam', () => {
    expect(parseValor('-R$ 89,90')).toBe(-89.9);
    expect(parseValor('(89,90)')).toBe(-89.9);
    expect(parseValor('89,90 D')).toBe(-89.9);
    expect(parseValor('89,90-')).toBe(-89.9);
  });

  it('trata sufixo C como positivo', () => {
    expect(parseValor('89,90 C')).toBe(89.9);
  });

  it('distingue célula vazia de zero', () => {
    expect(parseValor('')).toBeNull();
    expect(parseValor('   ')).toBeNull();
    expect(parseValor(null)).toBeNull();
    expect(parseValor('0,00')).toBe(0);
  });

  it('recusa texto que não é valor', () => {
    expect(parseValor('Saldo anterior')).toBeNull();
    expect(parseValor('-')).toBeNull();
  });

  it('aceita número já numérico', () => {
    expect(parseValor(55.9)).toBe(55.9);
    expect(parseValor(NaN)).toBeNull();
  });
});

describe('parseData — dd/mm nunca vira mm/dd', () => {
  it('lê o formato brasileiro sem inverter dia e mês', () => {
    // 07/03 é 7 de março. Um parser ingênuo leria como 3 de julho.
    expect(dataISO(parseData('07/03/2026'))).toBe('2026-03-07');
    expect(dataISO(parseData('12/01/2026'))).toBe('2026-01-12');
  });

  it('lê ISO e OFX compactado com fuso', () => {
    expect(dataISO(parseData('2026-03-07'))).toBe('2026-03-07');
    expect(dataISO(parseData('20260307'))).toBe('2026-03-07');
    expect(dataISO(parseData('20260307120000[-3:BRT]'))).toBe('2026-03-07');
  });

  it('aceita separadores alternativos e ano de 2 dígitos', () => {
    expect(dataISO(parseData('07-03-2026'))).toBe('2026-03-07');
    expect(dataISO(parseData('07.03.26'))).toBe('2026-03-07');
    expect(dataISO(parseData('07/03/99'))).toBe('1999-03-07');
  });

  it('lê mês escrito em português', () => {
    expect(dataISO(parseData('07 de março de 2026'))).toBe('2026-03-07');
    expect(dataISO(parseData('07 mar 2026'))).toBe('2026-03-07');
  });

  it('usa o ano padrão quando a fatura omite o ano', () => {
    expect(dataISO(parseData('07/03', { anoPadrao: 2026 }))).toBe('2026-03-07');
    expect(parseData('07/03')).toBeNull();
  });

  it('rejeita datas inexistentes em vez de deslizar para o mês seguinte', () => {
    expect(parseData('31/02/2026')).toBeNull();
    expect(parseData('32/01/2026')).toBeNull();
    expect(parseData('01/13/2026')).toBeNull();
  });

  it('devolve null para lixo', () => {
    expect(parseData('Saldo anterior')).toBeNull();
    expect(parseData('')).toBeNull();
  });
});

describe('parseCSV', () => {
  it('detecta ponto e vírgula mesmo com decimal por vírgula nos valores', () => {
    const txt = 'Data;Descrição;Valor\n01/03/2026;Mercado;-1.234,56\n02/03/2026;Luz;-89,90';
    expect(detectarDelimitador(txt)).toBe(';');
  });

  it('detecta vírgula em CSV estilo Nubank', () => {
    expect(detectarDelimitador('date,title,amount\n2026-03-02,Netflix.com,55.90')).toBe(',');
  });

  it('respeita delimitador dentro de aspas', () => {
    const m = parseCSV('a,b\n"Loja Fulano, Ltda",10');
    expect(m[1]).toEqual(['Loja Fulano, Ltda', '10']);
  });

  it('entende aspas escapadas', () => {
    expect(parseCSV('a\n"diz ""oi"""')[1]).toEqual(['diz "oi"']);
  });

  it('remove o BOM do Excel', () => {
    expect(removerBOM('﻿date,title')).toBe('date,title');
    expect(parseCSV('﻿date,title\n2026-01-01,x')[0]).toEqual(['date', 'title']);
  });

  it('lida com CRLF e descarta linhas totalmente vazias', () => {
    const m = parseCSV('a,b\r\n1,2\r\n\r\n3,4\r\n');
    expect(m).toEqual([['a', 'b'], ['1', '2'], ['3', '4']]);
  });

  it('acha o cabeçalho depois de linhas soltas de relatório', () => {
    const m = parseCSV(fixture('inter-extrato.csv'));
    const idx = acharCabecalho(m, 3);
    expect(m[idx]).toContain('Data Lançamento');
  });

  it('mapeia as linhas em objetos pelo cabeçalho', () => {
    const { cabecalho, linhas } = parseCSVObjetos('date,title,amount\n2026-03-02,Netflix.com,55.90');
    expect(cabecalho).toEqual(['date', 'title', 'amount']);
    expect(linhas[0].title).toBe('Netflix.com');
  });
});

describe('Nubank — fatura do cartão (CSV)', () => {
  const r = lerCSVBanco(fixture('nubank-cartao.csv'));

  it('reconhece o dialeto', () => {
    expect(r.ok).toBe(true);
    expect(r.dialeto).toBe('nubank-cartao');
    expect(r.banco).toBe('Nubank');
    expect(r.documento).toBe('fatura');
  });

  it('inverte o sinal: despesa de fatura é saída', () => {
    const netflix = r.transacoes.find(t => /netflix/i.test(t.descricao));
    expect(netflix.valor).toBe(-55.9);
    expect(netflix.tipo).toBe('s');
  });

  it('o pagamento da fatura (negativo no arquivo) vira entrada', () => {
    const pag = r.transacoes.find(t => /pagamento recebido/i.test(t.descricao));
    expect(pag.valor).toBe(500);
    expect(pag.tipo).toBe('e');
  });

  it('lê todas as linhas e preserva data e descrição', () => {
    expect(r.transacoes).toHaveLength(18);
    expect(r.transacoes[0]).toMatchObject({ data: '2026-03-02', descricao: 'Netflix.com' });
  });

  it('preserva a vírgula dentro de campo entre aspas', () => {
    expect(r.transacoes.some(t => t.descricao === 'Loja Fulano, Ltda - 2/6')).toBe(true);
  });
});

describe('Nubank — extrato da conta (CSV)', () => {
  const r = lerCSVBanco(fixture('nubank-conta.csv'));

  it('reconhece o dialeto e não inverte o sinal', () => {
    expect(r.dialeto).toBe('nubank-conta');
    expect(r.documento).toBe('extrato');
    expect(r.transacoes.find(t => /ALUGUEL/i.test(t.descricao)).valor).toBe(-1200);
    expect(r.transacoes.find(t => /EMPRESA EXEMPLO/i.test(t.descricao)).valor).toBe(5000);
  });

  it('aproveita o identificador do Nubank como id da transação', () => {
    expect(r.transacoes[0].id).toMatch(/^6612aa01-/);
  });

  it('lê todas as 7 linhas', () => {
    expect(r.transacoes).toHaveLength(7);
  });
});

describe('Inter — extrato (CSV)', () => {
  const r = lerCSVBanco(fixture('inter-extrato.csv'));

  it('reconhece o dialeto pulando as linhas de relatório do topo', () => {
    expect(r.ok).toBe(true);
    expect(r.dialeto).toBe('inter-extrato');
    expect(r.banco).toBe('Inter');
  });

  it('lê valores com R$ e milhar em pt-BR', () => {
    expect(r.transacoes.find(t => /ALUGUEL/i.test(t.descricao)).valor).toBe(-1200);
    expect(r.transacoes.find(t => /SALARIO/i.test(t.descricao)).valor).toBe(5000);
  });

  it('descarta as linhas de saldo anterior e saldo final', () => {
    expect(r.transacoes).toHaveLength(8);
    expect(r.transacoes.some(t => /saldo/i.test(t.descricao))).toBe(false);
  });

  it('não confunde a coluna Saldo com a coluna Valor', () => {
    // Se pegasse a coluna errada, o Netflix viria 4744.10 em vez de -55.90.
    expect(r.transacoes.find(t => /NETFLIX/i.test(t.descricao)).valor).toBe(-55.9);
  });
});

describe('Itaú — extrato (CSV sem cabeçalho)', () => {
  const r = lerCSVBanco(fixture('itau-extrato.csv'));

  it('reconhece pelo formato das linhas, já que não há cabeçalho', () => {
    expect(r.ok).toBe(true);
    expect(r.dialeto).toBe('itau-extrato');
    expect(r.banco).toBe('Itaú');
  });

  it('não perde a primeira linha por achar que é cabeçalho', () => {
    expect(r.transacoes).toHaveLength(9);
    expect(r.transacoes[0]).toMatchObject({ data: '2026-03-01', valor: 5000 });
  });

  it('lê milhar com ponto e decimal com vírgula', () => {
    expect(r.transacoes.find(t => /ALUGUEL/i.test(t.descricao)).valor).toBe(-1200);
  });
});

describe('OFX', () => {
  it('reconhece OFX antes de tentar ler como CSV', () => {
    expect(pareceOFX(fixture('inter-extrato.ofx'))).toBe(true);
    expect(pareceOFX(fixture('itau-extrato.ofx'))).toBe(true);
    expect(pareceOFX(fixture('nubank-cartao.csv'))).toBe(false);
  });

  it('lê OFX 1.x em SGML, com tags sem fechamento (Inter)', () => {
    const r = parseOFX(fixture('inter-extrato.ofx'));
    expect(r.ok).toBe(true);
    expect(r.formato).toBe('ofx-sgml');
    expect(r.moeda).toBe('BRL');
    expect(r.transacoes).toHaveLength(8);
    expect(r.transacoes[0]).toMatchObject({
      data: '2026-03-01', descricao: 'SALARIO EMPRESA EXEMPLO', valor: 5000, tipo: 'e',
    });
    expect(r.transacoes.find(t => /NETFLIX/.test(t.descricao)).valor).toBe(-55.9);
  });

  it('lê OFX 2.x em XML (Itaú)', () => {
    const r = parseOFX(fixture('itau-extrato.ofx'));
    expect(r.ok).toBe(true);
    expect(r.formato).toBe('ofx-xml');
    expect(r.transacoes).toHaveLength(7);
    expect(r.transacoes.find(t => /IOF/.test(t.descricao)).valor).toBe(-3.18);
  });

  it('usa o FITID como id, que é o que permite detectar duplicado', () => {
    const r = parseOFX(fixture('itau-extrato.ofx'));
    expect(r.transacoes[0].id).toBe('ITAU0001');
    expect(new Set(r.transacoes.map(t => t.id)).size).toBe(r.transacoes.length);
  });

  it('confia no sinal do TRNAMT em vez de adivinhar pelo TRNTYPE', () => {
    const r = parseOFX(fixture('inter-extrato.ofx'));
    for (const t of r.transacoes) {
      expect(t.tipo).toBe(t.valor < 0 ? 's' : 'e');
    }
  });

  it('decodifica entidades XML na descrição', () => {
    const memo = 'Casas Bahia &amp; Cia &#8212; Caf&#233; &quot;especial&quot;';
    const ofx = `<OFX><STMTTRN><DTPOSTED>20260301<TRNAMT>-10.00<MEMO>${memo}</MEMO></STMTTRN></OFX>`;
    expect(parseOFX(ofx).transacoes[0].descricao).toBe('Casas Bahia & Cia — Café "especial"');
  });

  it('não decodifica entidade duas vezes (&amp;lt; continua sendo o texto &lt;)', () => {
    const ofx = '<OFX><STMTTRN><DTPOSTED>20260301<TRNAMT>-10.00<MEMO>a &amp;lt; b</MEMO></STMTTRN></OFX>';
    expect(parseOFX(ofx).transacoes[0].descricao).toBe('a &lt; b');
  });

  it('recusa arquivo que não é OFX, sem explodir', () => {
    const r = parseOFX('isso aqui é um texto qualquer');
    expect(r.ok).toBe(false);
    expect(r.transacoes).toEqual([]);
  });

  it('ignora transação sem data ou sem valor em vez de gerar lixo', () => {
    const ofx = '<OFX><STMTTRN><DTPOSTED>20260301<TRNAMT>-10.00<MEMO>Boa</MEMO></STMTTRN>' +
                '<STMTTRN><TRNAMT>-20.00<MEMO>Sem data</MEMO></STMTTRN>' +
                '<STMTTRN><DTPOSTED>20260302<MEMO>Sem valor</MEMO></STMTTRN></OFX>';
    const r = parseOFX(ofx);
    expect(r.transacoes).toHaveLength(1);
    expect(r.transacoes[0].descricao).toBe('Boa');
  });
});

describe('banco não reconhecido → mapeamento manual', () => {
  const txt = fixture('banco-desconhecido.csv');

  it('avisa que não reconheceu, em vez de inventar colunas', () => {
    const r = lerCSVBanco(txt);
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe('desconhecido');
    expect(r.mensagem).toMatch(/Escolha manualmente/);
    expect(r.cabecalho).toEqual(['Dt Mov', 'Hist', 'Mont', 'Doc']);
    expect(r.amostra.length).toBeGreaterThan(1);
  });

  it('detecta o delimitador exótico para a tela manual', () => {
    expect(detectarDialeto(txt).delimitador).toBe('|');
  });

  it('lê corretamente quando o mapeamento manual é informado por nome de coluna', () => {
    const r = lerCSVBanco(txt, { mapa: { data: 'Dt Mov', descricao: 'Hist', valor: 'Mont' } });
    expect(r.ok).toBe(true);
    expect(r.dialeto).toBe('manual');
    expect(r.transacoes).toHaveLength(3);
    expect(r.transacoes[0]).toMatchObject({ data: '2026-03-01', valor: 1500, tipo: 'e' });
    expect(r.transacoes[1]).toMatchObject({ valor: -250.3, tipo: 's' });
  });

  it('lê corretamente quando o mapeamento é por índice de coluna', () => {
    const r = lerCSVBanco(txt, { mapa: { data: 0, descricao: 1, valor: 2 } });
    expect(r.transacoes).toHaveLength(3);
  });

  it('permite inverter o sinal manualmente (caso de fatura de banco novo)', () => {
    const r = lerCSVBanco(txt, { mapa: { data: 0, descricao: 1, valor: 2 }, inverterSinal: true });
    expect(r.transacoes[0].valor).toBe(-1500);
  });

  it('sugere o mapeamento quando os nomes são reconhecíveis', () => {
    expect(mapearManual(['Data', 'Descrição', 'Valor'])).toEqual({
      data: 'Data', descricao: 'Descrição', valor: 'Valor',
    });
    expect(mapearManual(['date', 'title', 'amount'])).toEqual({
      data: 'date', descricao: 'title', valor: 'amount',
    });
  });

  it('avisa quando o mapeamento manual não aponta data ou valor', () => {
    const r = lerCSVBanco(txt, { mapa: { descricao: 'Hist' } });
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe('colunas');
  });
});

describe('robustez geral', () => {
  it('texto solto não oferece mapeamento manual: avisa que o arquivo está errado', () => {
    const r = lerCSVBanco('isso aqui nao e extrato de nada');
    expect(r.ok).toBe(false);
    expect(r.motivo).toBe('ilegivel');
    expect(r.mensagem).toMatch(/não parece um extrato/);
  });

  it('a amostra devolvida NÃO inclui a linha de cabeçalho', () => {
    const r = lerCSVBanco(fixture('nubank-cartao.csv'));
    expect(r.amostra[0]).not.toContain('date');
    expect(r.amostra[0][0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('não explode com arquivo vazio', () => {
    expect(lerCSVBanco('').ok).toBe(false);
    expect(parseOFX('').ok).toBe(false);
    expect(parseCSV('')).toEqual([]);
  });

  it('não explode com só o cabeçalho e nenhuma linha', () => {
    const r = lerCSVBanco('date,title,amount\n');
    expect(r.ok).toBe(false);
    expect(r.transacoes).toEqual([]);
  });

  it('conta as linhas que ignorou, para a tela poder avisar', () => {
    const r = lerCSVBanco(fixture('inter-extrato.csv'));
    expect(r.ignoradas).toBeGreaterThan(0);
  });

  it('expõe a lista de bancos suportados para a interface', () => {
    expect(BANCOS_SUPORTADOS).toEqual(['Nubank', 'Inter', 'Itaú']);
  });

  it('normalizarTexto deixa descrições comparáveis', () => {
    expect(normalizarTexto('Netflix.com')).toBe(normalizarTexto('NETFLIX COM'));
    expect(normalizarTexto('Açaí da Praça')).toBe('ACAI DA PRACA');
  });
});
