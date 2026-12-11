// ── Texto de PDF em linhas ───────────────────────────────────────────────────
// O pdf.js devolve pedaços de texto soltos, cada um com a sua posição (x, y).
// Aqui eles viram linhas de leitura: agrupa pela altura, ordena da esquerda
// para a direita e separa colunas distantes com dois espaços. Puro: não
// conhece o pdf.js, recebe só { str, x, y, w }.

/**
 * @param {Array<Array<{str:string, x:number, y:number, w?:number}>>} paginas
 * @param {{tolerancia?:number}} opcoes  diferença de altura (em pontos) que ainda conta como a mesma linha
 * @returns {string[]} linhas na ordem de leitura, página após página
 */
export function agruparLinhas(paginas, { tolerancia = 3 } = {}) {
  const linhas = [];
  for (const itens of paginas || []) {
    const validos = (itens || []).filter(i => i && String(i.str ?? '').trim() !== '');
    // No PDF o y cresce para cima: o topo da página tem o maior y.
    validos.sort((a, b) => (b.y - a.y) || (a.x - b.x));

    const grupos = [];
    for (const it of validos) {
      const g = grupos.find(gr => Math.abs(gr.y - it.y) <= tolerancia);
      if (g) g.itens.push(it); else grupos.push({ y: it.y, itens: [it] });
    }
    grupos.sort((a, b) => b.y - a.y);

    for (const g of grupos) {
      g.itens.sort((a, b) => a.x - b.x);
      let texto = '';
      let fimAnterior = null;
      for (const it of g.itens) {
        const s = String(it.str);
        if (fimAnterior != null) {
          const distancia = it.x - fimAnterior;
          if (distancia > 12) texto = texto.replace(/\s+$/, '') + '  ';
          else if (distancia > 1.5 && !/\s$/.test(texto) && !/^\s/.test(s)) texto += ' ';
        }
        texto += s;
        fimAnterior = it.x + (Number.isFinite(it.w) && it.w > 0 ? it.w : s.length * 4.5);
      }
      const limpa = texto.trim();
      if (limpa) linhas.push(limpa);
    }
  }
  return linhas;
}

/** Quantidade de texto útil: PDF que é só imagem (escaneado, "impresso") dá quase zero. */
export function contarTexto(paginas) {
  let n = 0;
  for (const itens of paginas || []) for (const i of itens || []) n += String(i?.str ?? '').trim().length;
  return n;
}
