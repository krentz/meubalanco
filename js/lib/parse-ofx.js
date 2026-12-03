// ── Leitor de OFX ─────────────────────────────────────────────────────────────
// OFX vem em dois sabores: SGML (OFX 1.x, tags sem fechamento — o mais comum nos
// bancos brasileiros) e XML (OFX 2.x). Este leitor aceita os dois, porque não dá
// para pedir ao cliente que saiba qual o banco dele exportou.

import { parseData, dataISO, parseValor } from './valores.js';

/** Separa o cabeçalho (chave:valor) do corpo de tags. */
function separarCabecalho(texto) {
  const i = texto.search(/<OFX[>\s]/i);
  if (i < 0) return { cabecalho: {}, corpo: texto };
  const cabecalho = {};
  for (const linha of texto.slice(0, i).split(/\r?\n/)) {
    const m = /^([A-Z]+):(.*)$/i.exec(linha.trim());
    if (m) cabecalho[m[1].toUpperCase()] = m[2].trim();
  }
  return { cabecalho, corpo: texto.slice(i) };
}

/**
 * Normaliza o SGML em algo parseável: fecha as tags de valor que vêm sem
 * fechamento (`<MEMO>Padaria` → `<MEMO>Padaria</MEMO>`).
 */
function fecharTags(corpo) {
  return corpo.replace(/<([A-Z0-9._]+)>([^<\r\n]*)/gi, (todo, tag, valor) => {
    const v = valor.trim();
    return v ? `<${tag}>${v}</${tag}>` : `<${tag}>`;
  });
}

function decodificarEntidades(s) {
  // &amp; fica para o FIM de propósito: decodificar primeiro transformaria
  // "&amp;lt;" em "<" (decodificação dupla) em vez do literal "&lt;".
  return String(s)
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&amp;/gi, '&');
}

function pegarTag(bloco, tag) {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(bloco);
  return m ? decodificarEntidades(m[1].trim()) : null;
}

/**
 * Lê um arquivo OFX e devolve as transações normalizadas.
 *
 * Em OFX, TRNAMT já vem com sinal: negativo = saída, positivo = entrada.
 * Confiamos nesse sinal em vez de tentar adivinhar pelo TRNTYPE.
 */
export function parseOFX(texto) {
  const src = String(texto ?? '');
  if (!/<OFX[>\s]/i.test(src)) {
    return { ok: false, erro: 'Não parece um arquivo OFX.', transacoes: [] };
  }

  const { cabecalho, corpo } = separarCabecalho(src);
  const normalizado = /<\?xml/i.test(src) ? corpo : fecharTags(corpo);

  const transacoes = [];
  const blocos = normalizado.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) || [];

  for (const bloco of blocos) {
    const data = parseData(pegarTag(bloco, 'DTPOSTED'));
    const valor = parseValor(pegarTag(bloco, 'TRNAMT'));
    if (!data || valor == null) continue;

    // MEMO é a descrição legível; NAME costuma ser o estabelecimento. Bancos
    // brasileiros usam um ou outro — pegamos o mais informativo dos dois.
    const memo = pegarTag(bloco, 'MEMO') || '';
    const name = pegarTag(bloco, 'NAME') || '';
    const descricao = (memo.length >= name.length ? memo : name) || memo || name;

    transacoes.push({
      data: dataISO(data),
      descricao: descricao.trim(),
      valor,
      tipo: valor < 0 ? 's' : 'e',
      id: pegarTag(bloco, 'FITID') || null,
      ofxTipo: pegarTag(bloco, 'TRNTYPE') || null,
    });
  }

  return {
    ok: true,
    formato: /<\?xml/i.test(src) ? 'ofx-xml' : 'ofx-sgml',
    moeda: pegarTag(normalizado, 'CURDEF'),
    conta: pegarTag(normalizado, 'ACCTID'),
    banco: pegarTag(normalizado, 'BANKID') || pegarTag(normalizado, 'ORG') || cabecalho.ORG || null,
    transacoes,
  };
}

/** `true` se o conteúdo parece OFX (usado para escolher o leitor). */
export function pareceOFX(texto) {
  const amostra = String(texto ?? '').slice(0, 4000);
  return /OFXHEADER|<OFX[>\s]|<STMTTRN>/i.test(amostra);
}
