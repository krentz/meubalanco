import { describe, it, expect } from 'vitest';
import { migrateData, migrateRec, chaveMes, parseChaveMes } from '../../js/lib/migracao.js';

describe('migrateData — lançamentos do mês', () => {
  it('converte o formato legado t/d/v/c/rid para o atual', () => {
    const legado = [
      { t: 'e', d: 'Salário', v: '5000', c: 'Salário' },
      { t: 's', d: 'Aluguel', v: 1200.5, c: 'Casa', rid: 'abc123' },
    ];
    expect(migrateData(legado)).toEqual([
      { tipo: 'e', descricao: 'Salário', valor: 5000, categoria: 'Salário' },
      { tipo: 's', descricao: 'Aluguel', valor: 1200.5, categoria: 'Casa', recorrente_id: 'abc123' },
    ]);
  });

  it('não toca em itens já migrados (idempotente)', () => {
    const atual = [{ tipo: 's', descricao: 'Luz', valor: 180, categoria: 'Casa' }];
    expect(migrateData(atual)).toEqual(atual);
    expect(migrateData(migrateData(atual))).toEqual(atual);
  });

  it('é idempotente também partindo do legado', () => {
    const legado = [{ t: 's', d: 'Luz', v: '180', c: 'Casa' }];
    const uma = migrateData(legado);
    expect(migrateData(uma)).toEqual(uma);
  });

  it('não cria recorrente_id quando o legado não tem rid', () => {
    const [item] = migrateData([{ t: 'e', d: 'Bônus', v: '900', c: '' }]);
    expect('recorrente_id' in item).toBe(false);
  });

  it('assume entrada quando o tipo está ausente, como o app sempre fez', () => {
    expect(migrateData([{ d: 'Sem tipo', v: '10' }])[0].tipo).toBe('e');
  });

  it('transforma valor inválido em 0 em vez de NaN', () => {
    expect(migrateData([{ t: 's', d: 'Ruim', v: 'abc' }])[0].valor).toBe(0);
    expect(migrateData([{ t: 's', d: 'Vazio' }])[0].valor).toBe(0);
  });

  it('aceita valores já numéricos e strings com ponto decimal', () => {
    expect(migrateData([{ t: 's', d: 'A', v: 99.99 }])[0].valor).toBe(99.99);
    expect(migrateData([{ t: 's', d: 'B', v: '99.99' }])[0].valor).toBe(99.99);
  });

  it('devolve lista vazia para entrada não-array (localStorage corrompido)', () => {
    expect(migrateData(null)).toEqual([]);
    expect(migrateData(undefined)).toEqual([]);
    expect(migrateData({})).toEqual([]);
    expect(migrateData('lixo')).toEqual([]);
  });

  it('preserva campos de recorrência de itens já no formato atual', () => {
    const item = {
      tipo: 's', descricao: 'Netflix', valor: 55, categoria: 'Netflix',
      recorrente_id: 'r1', rec_tipo: 'meses', rec_meses: 12,
      inicio_ano: 2026, inicio_mes: 3,
    };
    expect(migrateData([item])[0]).toEqual(item);
  });
});

describe('migrateRec — templates de recorrentes', () => {
  it('converte o formato legado preservando o id', () => {
    const legado = [{ id: 'r1', t: 's', d: 'Netflix', v: '55.90', c: 'Netflix' }];
    expect(migrateRec(legado)).toEqual([
      { id: 'r1', tipo: 's', descricao: 'Netflix', valor: 55.9, categoria: 'Netflix' },
    ]);
  });

  it('preserva inicio_ano/inicio_mes quando existem, para não reiniciar o contador', () => {
    const legado = [{ id: 'r2', t: 's', d: 'Curso', v: '200', c: '', inicio_ano: 2025, inicio_mes: 10 }];
    const [rec] = migrateRec(legado);
    expect(rec.inicio_ano).toBe(2025);
    expect(rec.inicio_mes).toBe(10);
  });

  it('preserva inicio_mes igual a 0 (janeiro) — não confunde com ausente', () => {
    const [rec] = migrateRec([{ id: 'r3', t: 's', d: 'IPTU', v: '300', inicio_ano: 2026, inicio_mes: 0 }]);
    expect(rec.inicio_mes).toBe(0);
  });

  it('omite os campos de início quando o legado não os tem', () => {
    const [rec] = migrateRec([{ id: 'r4', t: 'e', d: 'Freela', v: '800' }]);
    expect('inicio_ano' in rec).toBe(false);
    expect('inicio_mes' in rec).toBe(false);
  });

  it('não toca em templates já migrados e é idempotente', () => {
    const atual = [{
      id: 'r5', tipo: 's', descricao: 'Academia', valor: 120, categoria: 'Academia',
      inicio_ano: 2026, inicio_mes: 1, rec_tipo: 'fixa',
    }];
    expect(migrateRec(atual)).toEqual(atual);
    expect(migrateRec(migrateRec(atual))).toEqual(atual);
  });

  it('devolve lista vazia para entrada não-array', () => {
    expect(migrateRec(null)).toEqual([]);
    expect(migrateRec('lixo')).toEqual([]);
  });
});

describe('chaveMes / parseChaveMes', () => {
  it('monta a chave no formato histórico mb_YYYY_M (mês 0-11, sem zero à esquerda)', () => {
    expect(chaveMes(2026, 0)).toBe('mb_2026_0');
    expect(chaveMes(2026, 11)).toBe('mb_2026_11');
  });

  it('faz a volta completa chave -> objeto -> chave', () => {
    for (const mes of [0, 5, 11]) {
      expect(chaveMes(...Object.values(parseChaveMes(chaveMes(2026, mes))))).toBe(`mb_2026_${mes}`);
    }
  });

  it('ignora chaves que não são de mês', () => {
    for (const k of ['mb_recorrentes', 'mb_meta', 'mb_owner', 'mb_metodo', 'outra_coisa', '', null]) {
      expect(parseChaveMes(k)).toBeNull();
    }
  });

  it('rejeita mês fora da faixa 0-11', () => {
    expect(parseChaveMes('mb_2026_12')).toBeNull();
    expect(parseChaveMes('mb_2026_99')).toBeNull();
  });
});
