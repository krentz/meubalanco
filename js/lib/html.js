// ── Escape de HTML ───────────────────────────────────────────────────────────
// Um lugar só, usado por todas as telas. Existe porque o app monta a interface
// com template string + innerHTML, e parte do texto renderizado NÃO é digitado
// pela pessoa: descrições de lançamento podem vir de um arquivo CSV/OFX
// importado, que é conteúdo não confiável.
//
// Sem este escape, uma fatura forjada com a descrição
//   <img src=x onerror="...">
// executaria script na origem do app, com acesso ao Firestore e ao token da
// vítima — e, por ficar gravado, voltaria a executar em todo aparelho dela.

const MAPA = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

/** Escapa texto para interpolar com segurança em innerHTML. */
export function escaparHtml(valor) {
  if (valor == null) return '';
  return String(valor).replace(/[&<>"'`]/g, c => MAPA[c]);
}

/**
 * Escapa para uso dentro de um atributo HTML entre aspas duplas.
 * Mesmo conjunto de caracteres — mantido como nome próprio para deixar a
 * intenção explícita em quem lê a chamada.
 */
export const escaparAtributo = escaparHtml;
