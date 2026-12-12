// Cópia em arquivo do Método 30 dias avulso.
import { describe, it, expect } from 'vitest';
import { exportarProgresso, importarProgresso } from '../../js/lib/copia-metodo.js';

describe('cópia do progresso do Método avulso', () => {
  it('exporta e importa de volta o mesmo progresso', () => {
    const estado = { tarefas: { 's1-t1': true }, semanasConcluidas: [1], cortes: [{ nome: 'Academia', valor: 99 }],
      reserva: { custo: 3000 }, dividas: [], iniciadoEm: 5, retrato: { renda: 5000 } };
    const r = importarProgresso(exportarProgresso(estado));
    expect(r.ok).toBe(true);
    expect(r.estado).toEqual(estado);
  });

  it('recusa arquivo que não é do Método, inclusive o histórico do Raio-X', () => {
    expect(importarProgresso('{"tipo":"meubalanco-raiox-mensal","historico":[]}').ok).toBe(false);
    expect(importarProgresso('lixo').ok).toBe(false);
    expect(importarProgresso('{"tipo":"meubalanco-metodo-30-dias","estado":[]}').ok).toBe(false);
  });

  it('corrige campos estragados sem quebrar', () => {
    const r = importarProgresso(JSON.stringify({ tipo: 'meubalanco-metodo-30-dias', estado: { semanasConcluidas: [1, 9, 'x'], cortes: 'x' } }));
    expect(r.ok).toBe(true);
    expect(r.estado.semanasConcluidas).toEqual([1]);
    expect(r.estado.cortes).toEqual([]);
    expect(r.estado.tarefas).toEqual({});
  });
});
