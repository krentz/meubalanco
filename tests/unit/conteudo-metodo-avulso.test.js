// Versão avulsa do Método (sem o app): o texto não pode mandar a pessoa para
// telas que ela não tem.
import { describe, it, expect } from 'vitest';
import { CONTEUDO, FECHAMENTO } from '../../js/lib/conteudo-metodo-avulso.js';
import { CONTEUDO as BASE } from '../../js/lib/conteudo-metodo.js';

const textos = () => CONTEUDO.flatMap(s => [...s.licao, ...s.tarefas, s.titulo, s.resumo])
  .concat(FECHAMENTO.texto);

describe('conteúdo do Método avulso', () => {
  it('não manda para o Importar, o Raio-X, os lançamentos nem "o app" ("app de treino" pode)', () => {
    for (const t of textos()) {
      expect(t).not.toMatch(/Importar|Raio-X|lançar|Lançar|este app|O app |o app /);
    }
  });

  it('mantém as 4 semanas, na mesma ordem e com os mesmos resultados', () => {
    expect(CONTEUDO.map(s => [s.numero, s.resultado])).toEqual(BASE.map(s => [s.numero, s.resultado]));
  });

  it('não perde parágrafos nem tarefas', () => {
    CONTEUDO.forEach((s, i) => {
      expect(s.licao).toHaveLength(BASE[i].licao.length);
      expect(s.tarefas.length).toBe(BASE[i].tarefas.length);
    });
  });
});
