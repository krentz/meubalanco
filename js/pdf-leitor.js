// ── Leitor de PDF no navegador ───────────────────────────────────────────────
// Carrega o pdf.js (hospedado no próprio site, em /vendor/pdfjs, para funcionar
// offline e sem depender de terceiros) só quando a pessoa escolhe um PDF, e
// devolve as linhas de texto. Tudo roda no aparelho: nem o arquivo nem a senha
// saem dele, e a senha não é guardada em lugar nenhum.

import { agruparLinhas, contarTexto } from './lib/pdf-linhas.js';

const MAX_PAGINAS = 60;
let pdfjs = null;

async function carregarPdfjs() {
  if (pdfjs) return pdfjs;
  const lib = await import('/vendor/pdfjs/pdf.min.js');
  lib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.js';
  pdfjs = lib;
  return lib;
}

/** O PDF pede senha (ou a senha digitada está errada). */
export class PdfComSenha extends Error {
  constructor(incorreta) {
    super(incorreta ? 'Senha incorreta' : 'O PDF tem senha');
    this.name = 'PdfComSenha';
    this.incorreta = !!incorreta;
  }
}

/** PDF sem camada de texto: escaneado, foto ou "impresso" como imagem. */
export class PdfSemTexto extends Error {
  constructor() { super('O PDF não tem texto'); this.name = 'PdfSemTexto'; }
}

/**
 * @param {ArrayBuffer} buffer  conteúdo do arquivo (não é alterado: cada tentativa usa uma cópia)
 * @param {{senha?:string}} opcoes
 * @returns {Promise<string[]>} linhas de texto, na ordem de leitura
 */
export async function lerLinhasDoPDF(buffer, { senha } = {}) {
  const lib = await carregarPdfjs();
  const tarefa = lib.getDocument({
    data: new Uint8Array(buffer.slice(0)), // o pdf.js transfere o buffer; a cópia deixa tentar de novo com outra senha
    password: senha || undefined,
    isEvalSupported: false,
    disableFontFace: true,
    // Fatura que usa fonte padrão do PDF (Helvetica e afins) sem embutir.
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
  });

  let doc;
  try {
    doc = await tarefa.promise;
  } catch (e) {
    if (e && e.name === 'PasswordException') {
      throw new PdfComSenha(e.code === lib.PasswordResponses.INCORRECT_PASSWORD);
    }
    throw e;
  }

  try {
    const paginas = [];
    const total = Math.min(doc.numPages, MAX_PAGINAS);
    for (let n = 1; n <= total; n++) {
      const pagina = await doc.getPage(n);
      const conteudo = await pagina.getTextContent();
      paginas.push(conteudo.items
        .filter(i => typeof i.str === 'string')
        .map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })));
      pagina.cleanup();
    }
    if (contarTexto(paginas) < 40) throw new PdfSemTexto();
    return agruparLinhas(paginas);
  } finally {
    doc.destroy();
  }
}
