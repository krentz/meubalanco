// ── Números e datas no padrão brasileiro ──────────────────────────────────────
// Separado porque é a fonte número 1 de erro silencioso ao ler extrato: ler
// "1.234,56" como 1.23 em vez de 1234.56 passa batido e destrói o relatório.

/**
 * Converte texto monetário em número. Cobre:
 *   "1.234,56"  → 1234.56   (pt-BR)
 *   "1,234.56"  → 1234.56   (en-US)
 *   "-R$ 89,90" → -89.9
 *   "89,90 D"   → -89.9     (débito marcado com D)
 *   "(89,90)"   → -89.9     (negativo entre parênteses)
 *   ""          → null      (célula vazia ≠ zero)
 */
export function parseValor(bruto) {
  if (bruto == null) return null;
  if (typeof bruto === 'number') return Number.isFinite(bruto) ? bruto : null;

  let s = String(bruto).trim();
  if (!s) return null;

  let negativo = false;

  if (/^\(.*\)$/.test(s)) { negativo = true; s = s.slice(1, -1); }
  // Sufixo C/D de extrato bancário (crédito/débito).
  const cd = /(^|\s)([CD])$/i.exec(s);
  if (cd) { if (cd[2].toUpperCase() === 'D') negativo = true; s = s.slice(0, cd.index).trim(); }

  s = s.replace(/R\$|BRL/gi, '').replace(/\s| /g, '');
  if (s.startsWith('-') || s.endsWith('-')) { negativo = true; s = s.replace(/-/g, ''); }
  if (s.startsWith('+')) s = s.slice(1);
  if (!s) return null;

  const temVirgula = s.includes(','), temPonto = s.includes('.');
  if (temVirgula && temPonto) {
    // O separador decimal é o que aparece por último.
    s = s.lastIndexOf(',') > s.lastIndexOf('.')
      ? s.replace(/\./g, '').replace(',', '.')
      : s.replace(/,/g, '');
  } else if (temVirgula) {
    s = s.replace(',', '.');
  } else if (temPonto) {
    // Ponto só: pode ser decimal ("89.90") ou milhar ("1.234").
    // Com exatamente 3 dígitos depois do último ponto e mais de um grupo, é milhar.
    const partes = s.split('.');
    const ultima = partes[partes.length - 1];
    if (partes.length > 2 || (partes.length === 2 && ultima.length === 3 && partes[0].length <= 3)) {
      s = partes.join('');
    }
  }

  const n = parseFloat(s);
  if (!Number.isFinite(n)) return null;
  return negativo ? -Math.abs(n) : n;
}

const MESES_PT = {
  jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5,
  jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11,
};

/**
 * Converte texto de data em { ano, mes, dia } com mes 0-11 (igual ao Date do JS
 * e às chaves mb_YYYY_M). Devolve null se não reconhecer.
 *
 * Importante: NÃO usa `new Date(string)`, que interpreta "01/02/2026" como
 * fevereiro ou janeiro dependendo do ambiente. Aqui dd/mm é sempre dd/mm.
 */
export function parseData(bruto, { anoPadrao } = {}) {
  if (bruto == null) return null;
  const s = String(bruto).trim();
  if (!s) return null;

  // ISO: 2026-03-07 (ou com hora)
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return normalizar(+m[1], +m[2] - 1, +m[3]);

  // OFX: 20260307 / 20260307120000[-3:GMT]
  m = /^(\d{4})(\d{2})(\d{2})/.exec(s);
  if (m && /^\d{8}/.test(s)) return normalizar(+m[1], +m[2] - 1, +m[3]);

  // dd/mm/aaaa, dd-mm-aaaa, dd.mm.aaaa (e com ano de 2 dígitos)
  m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/.exec(s);
  if (m) {
    let ano = +m[3];
    if (ano < 100) ano += ano < 70 ? 2000 : 1900;
    return normalizar(ano, +m[2] - 1, +m[1]);
  }

  // dd/mm sem ano (algumas faturas) — precisa de anoPadrao
  m = /^(\d{1,2})[\/\-.](\d{1,2})$/.exec(s);
  if (m && anoPadrao) return normalizar(anoPadrao, +m[2] - 1, +m[1]);

  // "07 mar 2026", "07 de março de 2026", "07/MAR"
  m = /^(\d{1,2})\s*(?:de\s+)?([a-zçãéê]{3,})\.?\s*(?:de\s+)?(\d{2,4})?/i.exec(s);
  if (m) {
    const mes = MESES_PT[m[2].toLowerCase().slice(0, 3)];
    if (mes != null) {
      let ano = m[3] ? +m[3] : anoPadrao;
      if (ano == null) return null;
      if (ano < 100) ano += ano < 70 ? 2000 : 1900;
      return normalizar(ano, mes, +m[1]);
    }
  }

  return null;
}

function normalizar(ano, mes, dia) {
  if (!Number.isFinite(ano) || !Number.isFinite(mes) || !Number.isFinite(dia)) return null;
  if (mes < 0 || mes > 11 || dia < 1 || dia > 31) return null;
  // Rejeita datas que não existem (31/02) em vez de deixar o Date "consertar".
  const d = new Date(Date.UTC(ano, mes, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes || d.getUTCDate() !== dia) return null;
  return { ano, mes, dia };
}

/** Formata { ano, mes, dia } como ISO (ordenável e estável entre fusos). */
export function dataISO(d) {
  if (!d) return null;
  return `${d.ano}-${String(d.mes + 1).padStart(2, '0')}-${String(d.dia).padStart(2, '0')}`;
}

/** Normaliza descrição para comparação: sem acento, maiúscula, sem ruído. */
export function normalizarTexto(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')  // tira acentos
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
