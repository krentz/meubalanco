// Escape de HTML. É a única barreira entre uma descrição vinda de arquivo
// importado e execução de script na origem do app — por isso tem teste próprio.
import { describe, it, expect } from 'vitest';
import { escaparHtml, escaparAtributo } from '../../js/lib/html.js';

describe('escaparHtml', () => {
  it('neutraliza tag de script', () => {
    expect(escaparHtml('<script>alert(1)</script>'))
      .toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('neutraliza o vetor clássico de img com onerror', () => {
    const saida = escaparHtml('<img src=x onerror="fetch(\'//mal\')">');
    expect(saida).not.toContain('<img');
    expect(saida).not.toContain('"');
    expect(saida).toContain('&lt;img');
  });

  it('fecha a saída de atributo entre aspas duplas', () => {
    // Vetor: valor que fecha o atributo e abre um handler.
    const saida = escaparHtml('" onmouseover="alert(1)');
    expect(saida).not.toContain('"');
    expect(saida).toBe('&quot; onmouseover=&quot;alert(1)');
  });

  it('fecha a saída de atributo entre aspas simples', () => {
    expect(escaparHtml("' onfocus='alert(1)")).not.toContain("'");
  });

  it('escapa crase, que fecha template string', () => {
    expect(escaparHtml('`+alert(1)+`')).not.toContain('`');
  });

  it('escapa & e na ordem certa, sem decodificação dupla', () => {
    expect(escaparHtml('&lt;script&gt;')).toBe('&amp;lt;script&amp;gt;');
    expect(escaparHtml('A & B')).toBe('A &amp; B');
  });

  it('não estraga texto legítimo de estabelecimento', () => {
    expect(escaparHtml('Casas Bahia & Cia')).toBe('Casas Bahia &amp; Cia');
    expect(escaparHtml('Padaria Pão Quente')).toBe('Padaria Pão Quente');
    expect(escaparHtml('Mercado Livre - 3/10')).toBe('Mercado Livre - 3/10');
    expect(escaparHtml('Açaí 100%')).toBe('Açaí 100%');
  });

  it('nulo e indefinido viram string vazia, não "null"', () => {
    expect(escaparHtml(null)).toBe('');
    expect(escaparHtml(undefined)).toBe('');
  });

  it('aceita número e booleano sem quebrar', () => {
    expect(escaparHtml(55.9)).toBe('55.9');
    expect(escaparHtml(0)).toBe('0');
    expect(escaparHtml(false)).toBe('false');
  });

  it('é idempotente no sentido de não reintroduzir caractere perigoso', () => {
    const uma = escaparHtml('<b>x</b>');
    expect(escaparHtml(uma)).not.toContain('<');
  });

  it('escaparAtributo é o mesmo escape, com nome explícito na chamada', () => {
    expect(escaparAtributo('a"b')).toBe(escaparHtml('a"b'));
  });
});

describe('cobertura dos vetores que chegam por arquivo importado', () => {
  // Descrições que um CSV/OFX forjado poderia trazer.
  const VETORES = [
    '<img src=x onerror=alert(1)>',
    '<svg/onload=alert(1)>',
    '<iframe src=javascript:alert(1)>',
    '"><script>alert(document.cookie)</script>',
    "<a href='javascript:alert(1)'>clique</a>",
    '<body onload=alert(1)>',
    '<div style="background:url(javascript:alert(1))">',
    '<input autofocus onfocus=alert(1)>',
    '<details open ontoggle=alert(1)>',
  ];

  for (const vetor of VETORES) {
    it(`neutraliza: ${vetor.slice(0, 34)}`, () => {
      const saida = escaparHtml(vetor);
      // Nenhum caractere capaz de abrir tag ou atributo sobrevive.
      expect(saida).not.toMatch(/[<>"'`]/);
    });
  }
});
