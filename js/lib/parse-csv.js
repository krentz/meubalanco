// ── Leitor de CSV ─────────────────────────────────────────────────────────────
// Implementação própria (sem dependência) porque os CSVs de banco brasileiro
// chegam de tudo: delimitador `,` ou `;`, campos entre aspas com delimitador
// dentro, BOM do Excel, CRLF, e linhas de cabeçalho antes da tabela de verdade.

/** Remove o BOM que o Excel coloca no começo do arquivo. */
export function removerBOM(texto) {
  return texto.charCodeAt(0) === 0xFEFF ? texto.slice(1) : texto;
}

/**
 * Descobre o delimitador contando ocorrências FORA de aspas na primeira linha
 * não vazia. Conta na linha, não no arquivo inteiro: valores em pt-BR usam
 * vírgula decimal e enganariam a contagem global.
 */
export function detectarDelimitador(texto, candidatos = [';', ',', '\t', '|']) {
  const linhas = removerBOM(texto).split(/\r?\n/).filter(l => l.trim());
  if (!linhas.length) return ',';

  const contar = (linha, delim) => {
    let n = 0, dentroDeAspas = false;
    for (let i = 0; i < linha.length; i++) {
      const c = linha[i];
      if (c === '"') dentroDeAspas = !dentroDeAspas;
      else if (c === delim && !dentroDeAspas) n++;
    }
    return n;
  };

  // Usa a linha que dá a contagem mais consistente entre as primeiras linhas:
  // o delimitador certo aparece o mesmo número de vezes em toda a tabela.
  const amostra = linhas.slice(0, 10);
  let melhor = candidatos[0], melhorNota = -1;
  for (const d of candidatos) {
    const contagens = amostra.map(l => contar(l, d)).filter(n => n > 0);
    if (!contagens.length) continue;
    const moda = contagens.sort((a, b) =>
      contagens.filter(x => x === a).length - contagens.filter(x => x === b).length).pop();
    const consistentes = contagens.filter(n => n === moda).length;
    const nota = consistentes * 100 + moda;
    if (nota > melhorNota) { melhorNota = nota; melhor = d; }
  }
  return melhor;
}

/**
 * Converte o texto em matriz de strings. Respeita aspas duplas, aspas escapadas
 * ("" dentro do campo) e quebras de linha dentro de campos entre aspas.
 */
export function parseCSV(texto, delimitador) {
  const src = removerBOM(String(texto ?? ''));
  const delim = delimitador || detectarDelimitador(src);
  const linhas = [];
  let campo = '', linha = [], dentroDeAspas = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (dentroDeAspas) {
      if (c === '"') {
        if (src[i + 1] === '"') { campo += '"'; i++; }
        else dentroDeAspas = false;
      } else campo += c;
      continue;
    }
    if (c === '"') { dentroDeAspas = true; continue; }
    if (c === delim) { linha.push(campo); campo = ''; continue; }
    if (c === '\n') { linha.push(campo); linhas.push(linha); linha = []; campo = ''; continue; }
    if (c === '\r') continue;
    campo += c;
  }
  if (campo !== '' || linha.length) { linha.push(campo); linhas.push(linha); }

  return linhas
    .map(l => l.map(v => v.trim()))
    .filter(l => l.some(v => v !== ''));
}

// Uma célula "de dado" (data ou valor) nunca é nome de coluna. Reconhecer isso
// é o que separa o cabeçalho de verdade das linhas de relatório que vêm antes,
// como "Saldo anterior;;R$ 1.000,00;".
const PARECE_DATA  = /^\d{1,4}[\/\-.]\d{1,2}([\/\-.]\d{2,4})?$|^\d{8}$/;
const PARECE_VALOR = /^[-+(]?\s*(R\$|BRL)?\s*[\d.,]+\s*\)?\s*[CD]?$/i;
const celulaDeDado = (c) => {
  const v = String(c).trim();
  return v !== '' && (PARECE_DATA.test(v) || PARECE_VALOR.test(v));
};

/**
 * Acha a linha de cabeçalho de verdade. Extratos de banco costumam vir com
 * linhas soltas antes ("Extrato Conta Corrente", período, saldo anterior...),
 * então não dá para assumir que a tabela começa na linha 0.
 *
 * Primeira passada (estrita): linha com >= minColunas células, TODAS
 * preenchidas, NENHUMA parecendo data ou valor, e seguida por outra linha com a
 * mesma largura. É isso que descarta "Saldo anterior;;R$ 1.000,00;".
 * Segunda passada (frouxa): a antiga heurística, para arquivos fora do padrão.
 */
export function acharCabecalho(matriz, minColunas = 2) {
  const limite = Math.min(matriz.length, 30);

  for (let i = 0; i < limite; i++) {
    const linha = matriz[i];
    const preenchidas = linha.filter(c => c !== '').length;
    if (preenchidas < minColunas || preenchidas !== linha.length) continue;
    if (linha.some(celulaDeDado)) continue;
    const seguinte = matriz[i + 1];
    if (seguinte && seguinte.length >= preenchidas) return i;
  }

  for (let i = 0; i < limite; i++) {
    const n = matriz[i].filter(c => c !== '').length;
    if (n < minColunas) continue;
    const seguinte = matriz[i + 1];
    if (seguinte && seguinte.filter(c => c !== '').length >= minColunas) return i;
  }
  return 0;
}

/** Lê o CSV como lista de objetos, usando o cabeçalho detectado como chaves. */
export function parseCSVObjetos(texto, { delimitador, linhaCabecalho } = {}) {
  const matriz = parseCSV(texto, delimitador);
  if (!matriz.length) return { cabecalho: [], linhas: [], matriz };
  const idx = linhaCabecalho != null ? linhaCabecalho : acharCabecalho(matriz);
  const cabecalho = matriz[idx].map(c => c.trim());
  const linhas = matriz.slice(idx + 1).map(l => {
    const o = {};
    cabecalho.forEach((h, i) => { o[h] = l[i] != null ? l[i] : ''; });
    o.__celulas = l;
    return o;
  });
  return { cabecalho, linhas, matriz, linhaCabecalho: idx };
}
