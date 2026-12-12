// Revisão mensal do Raio-X avulso: resumo, histórico, comparação e cópia.
import { describe, it, expect } from 'vitest';
import {
  resumoDoMes, registrar, marcarCortes, anteriorA, comparar, evolucao,
  avaliarTetos, definirTeto, exportar, importar, mesclar, normalizarEstado, estadoVazio, rotuloMes, MAX_MESES,
} from '../../js/lib/revisao.js';

/** Relatório mínimo no formato do gerarRaioX. */
function relatorio({ meses = ['2026-11'], assinaturas = [], encargos = [], parcelas = 0, falta = 0, gasto = 1000, categorias = [] } = {}) {
  const q = meses.length;
  return {
    ok: true,
    resumo: { meses, qtdMeses: q, banco: 'XP', mediaMensalSaidas: gasto },
    assinaturas: {
      itens: assinaturas.map(([nome, valor]) => ({ estabelecimento: nome, chave: nome.toUpperCase(), valorMensal: valor })),
      totalMensal: assinaturas.reduce((s, [, v]) => s + v, 0),
    },
    encargos: { grupos: encargos.map(([grupo, rotulo, total]) => ({ grupo, rotulo, total })), total: encargos.reduce((s, e) => s + e[2], 0) },
    parcelas: { totalMensal: parcelas, faltaPagarTotal: falta },
    categorias: categorias.map(([categoria, total]) => ({ categoria, total })),
    economia: { anual: 500 },
  };
}

describe('resumoDoMes', () => {
  it('usa o último mês do arquivo e põe tudo em valores por mês', () => {
    const r = resumoDoMes(relatorio({
      meses: ['2026-09', '2026-10', '2026-11'],
      assinaturas: [['Netflix', 55.9]],
      encargos: [['juros', 'Juros', 90]],
      categorias: [['Mercado', 2700]],
    }));
    expect(r.mes).toBe('2026-11');
    expect(r.mesesNoArquivo).toBe(3);
    expect(r.encargosMensal).toBe(30);
    expect(r.categorias).toEqual([{ categoria: 'Mercado', mensal: 900 }]);
    expect(r.recorrentes[0]).toMatchObject({ nome: 'Netflix', chave: 'NETFLIX', valorMensal: 55.9 });
    expect(r.cortes).toEqual([]);
  });

  it('relatório com erro ou sem meses não vira resumo', () => {
    expect(resumoDoMes({ ok: false })).toBeNull();
    expect(resumoDoMes(relatorio({ meses: [] }))).toBeNull();
  });
});

describe('histórico', () => {
  const nov = resumoDoMes(relatorio({ meses: ['2026-11'], assinaturas: [['Netflix', 55.9], ['Academia', 99.9]] }));
  const dez = resumoDoMes(relatorio({ meses: ['2026-12'], assinaturas: [['Netflix', 55.9]] }));

  it('guarda em ordem e o mesmo mês substitui sem perder os cortes marcados', () => {
    let e = registrar(estadoVazio(), dez, 2);
    e = registrar(e, nov, 1);
    expect(e.historico.map(h => h.mes)).toEqual(['2026-11', '2026-12']);
    e = marcarCortes(e, '2026-11', ['Academia', 'Academia', '']);
    expect(e.historico[0].cortes).toEqual(['Academia']);
    e = registrar(e, { ...nov, assinaturasMensal: 10 }, 3);
    expect(e.historico).toHaveLength(2);
    expect(e.historico[0].assinaturasMensal).toBe(10);
    expect(e.historico[0].cortes).toEqual(['Academia']);
  });

  it(`guarda no máximo ${MAX_MESES} meses, os mais recentes`, () => {
    let e = estadoVazio();
    for (let i = 0; i < MAX_MESES + 3; i++) {
      const mes = `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
      e = registrar(e, { ...nov, mes });
    }
    expect(e.historico).toHaveLength(MAX_MESES);
    expect(e.historico[0].mes).toBe('2025-04');
  });

  it('acha o mês anterior mais próximo', () => {
    const e = registrar(registrar(estadoVazio(), nov), dez);
    expect(anteriorA(e, '2026-12').mes).toBe('2026-11');
    expect(anteriorA(e, '2026-11')).toBeNull();
  });

  it('evolução lista os meses com os totais', () => {
    const e = marcarCortes(registrar(registrar(estadoVazio(), nov), dez), '2026-11', ['Academia']);
    expect(evolucao(e).map(l => [l.mes, l.assinaturasMensal, l.cortes])).toEqual([
      ['2026-11', 155.8, 1], ['2026-12', 55.9, 0],
    ]);
  });
});

describe('comparar', () => {
  const nov = {
    ...resumoDoMes(relatorio({
      meses: ['2026-11'],
      assinaturas: [['Netflix', 55.9], ['Academia', 99.9], ['Spotify', 21.9]],
      encargos: [['juros', 'Juros', 80], ['tarifa', 'Tarifas', 39.9]],
      falta: 1200, gasto: 3000,
    })),
    cortes: ['Academia', 'Spotify', 'Juros'],
  };
  const dez = resumoDoMes(relatorio({
    meses: ['2026-12'],
    assinaturas: [['Netflix', 55.9], ['Spotify', 21.9], ['Disney', 33.9]],
    encargos: [['tarifa', 'Tarifas', 39.9]],
    falta: 900, gasto: 2700,
  }));
  const c = comparar(dez, nov);

  it('mostra o que mudou por mês (negativo = caiu)', () => {
    expect(c.mesAnterior).toBe('2026-11');
    expect(c.assinaturas).toBe(-66);
    expect(c.encargos).toBe(-80);
    expect(c.parcelasFaltaPagar).toBe(-300);
    expect(c.gasto).toBe(-300);
  });

  it('separa os cortes que sumiram da fatura dos que ainda estão sendo cobrados', () => {
    expect(c.cortesSumiram.map(x => x.nome)).toEqual(['Academia', 'Juros']);
    expect(c.cortesAinda.map(x => x.nome)).toEqual(['Spotify']);
    expect(c.cortesAinda[0].valorMensal).toBe(21.9);
    expect(c.economizadoComCortes).toBe(179.9);
  });

  it('confere o corte nos lançamentos do mês, mesmo quando não foi reconhecido como recorrente', () => {
    const semAcademia = { ...dez, recorrentes: dez.recorrentes };
    const r = comparar(semAcademia, nov, { transacoes: [
      { data: '2026-12-05', descricao: 'ACADEMIA', valor: -99.9 },
      { data: '2026-11-05', descricao: 'SPOTIFY', valor: -21.9 }, // mês anterior: não conta
    ] });
    expect(r.cortesAinda.map(x => x.nome)).toEqual(['Academia', 'Spotify']);
    expect(r.cortesAinda[0].valorMensal).toBe(99.9);
    expect(r.cortesSumiram.map(x => x.nome)).toEqual(['Juros']);
  });

  it('aponta cobrança recorrente nova', () => {
    expect(c.novas.map(n => n.nome)).toEqual(['Disney']);
  });

  it('sem mês anterior não compara', () => {
    expect(comparar(dez, null)).toBeNull();
  });
});

describe('teto por categoria', () => {
  it('compara o gasto do mês com o teto e ignora categoria sem teto', () => {
    let e = definirTeto(estadoVazio(), 'Mercado', 800);
    e = definirTeto(e, 'Lazer', 300);
    e = definirTeto(e, 'Lazer', 0); // zero tira o teto
    const r = avaliarTetos([{ categoria: 'Mercado', mensal: 900 }, { categoria: 'Lazer', mensal: 500 }], e.tetos);
    expect(r).toEqual([{ categoria: 'Mercado', gasto: 900, teto: 800, diferenca: 100, estourou: true }]);
  });
});

describe('cópia em arquivo', () => {
  const nov = resumoDoMes(relatorio({ meses: ['2026-11'], assinaturas: [['Netflix', 55.9]] }));

  it('exporta e importa de volta o mesmo histórico', () => {
    const e = definirTeto(registrar(estadoVazio(), nov, 5), 'Mercado', 800);
    const r = importar(exportar(e));
    expect(r.ok).toBe(true);
    expect(r.estado.historico[0].mes).toBe('2026-11');
    expect(r.estado.tetos).toEqual({ Mercado: 800 });
  });

  it('recusa arquivo que não é do Raio-X', () => {
    expect(importar('{"tarefas":{}}').ok).toBe(false);
    expect(importar('não é json').ok).toBe(false);
  });

  it('mescla dois históricos; no mesmo mês fica o salvo por último', () => {
    const a = registrar(estadoVazio(), { ...nov, assinaturasMensal: 1 }, 10);
    const b = registrar(registrar(estadoVazio(), { ...nov, assinaturasMensal: 2 }, 20), { ...nov, mes: '2026-12' }, 20);
    const m = mesclar(a, b);
    expect(m.historico.map(h => [h.mes, h.assinaturasMensal])).toEqual([['2026-11', 2], ['2026-12', 55.9]]);
  });

  it('estado corrompido vira estado vazio, sem quebrar', () => {
    expect(normalizarEstado(null)).toEqual(estadoVazio());
    expect(normalizarEstado({ historico: [{ mes: 'x' }, null] }).historico).toEqual([]);
  });
});

describe('rotuloMes', () => {
  it('escreve o mês por extenso', () => {
    expect(rotuloMes('2026-12')).toBe('dezembro de 2026');
    expect(rotuloMes('lixo')).toBe('');
  });
});
