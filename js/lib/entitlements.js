// ── Acessos no cliente ───────────────────────────────────────────────────────
// IMPORTANTE, e vale repetir: isto aqui é INTERFACE, não segurança. O que
// realmente protege são as Firestore Rules, avaliadas no servidor. Se alguém
// forçar `acessos.metodo = true` no DevTools, a tela abre e a nuvem recusa
// toda leitura e gravação. Este módulo só decide o que vale mostrar.

export const ACESSOS = ['app_basico', 'raio_x', 'metodo', 'diagnostico'];

// Fora do prefixo `mb_` de propósito: o cloud.js sincroniza tudo que começa com
// `mb_`, e o cache de acesso não tem que subir para a nuvem.
const CHAVE_CACHE = 'mbAcessosCache';
const VALIDADE_CACHE_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias

export function vazio() {
  const o = {};
  for (const a of ACESSOS) o[a] = false;
  return o;
}

export function nenhumAcesso(acessos) {
  return !ACESSOS.some(a => acessos && acessos[a] === true);
}

/** Normaliza qualquer documento de acessos num objeto com os 4 booleanos. */
export function normalizar(dados) {
  const o = vazio();
  if (!dados) return o;
  for (const a of ACESSOS) o[a] = dados[a] === true;
  // Compatibilidade com a coleção legada `liberados`, que tinha um booleano só.
  if (dados.liberado === true) o.app_basico = true;
  // O Método 30 dias vem junto com o app (Meu Balanço Completo) desde
  // 11/12/2026 — inclusive para quem comprou antes. A mesma regra está nas
  // Firestore Rules (temMetodo), que é quem de fato protege o progresso.
  if (o.app_basico) o.metodo = true;
  return o;
}

export function lerCache(email) {
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE_CACHE) || 'null');
    if (!bruto || bruto.email !== String(email || '').toLowerCase()) return null;
    if (!bruto.em || Date.now() - bruto.em > VALIDADE_CACHE_MS) return null;
    return normalizar(bruto.acessos);
  } catch (e) { return null; }
}

export function gravarCache(email, acessos) {
  try {
    localStorage.setItem(CHAVE_CACHE, JSON.stringify({
      email: String(email || '').toLowerCase(), acessos: normalizar(acessos), em: Date.now(),
    }));
  } catch (e) { /* modo privado pode recusar: seguir sem cache */ }
}

export function limparCache() {
  try { localStorage.removeItem(CHAVE_CACHE); } catch (e) {}
}

/**
 * Decide o que a tela deve fazer com um usuário autenticado.
 *
 * @returns {{estado:string, acessos:object, origem:string}}
 *   estado 'ok'           → entra no app
 *          'nao-verificado'→ conta de senha sem e-mail confirmado
 *          'sem-compra'    → autenticado, nenhuma compra ativa
 *          'offline'       → não deu para consultar e não havia cache
 */
export function decidirAcesso({ emailVerificado, acessos, erro, cache }) {
  if (!emailVerificado) {
    return { estado: 'nao-verificado', acessos: vazio(), origem: 'token' };
  }
  if (erro) {
    // Sem rede: confia no último estado conhecido. Isso mantém o app usável
    // offline sem abrir brecha — as Rules continuam mandando no servidor.
    if (cache && !nenhumAcesso(cache)) {
      return { estado: 'ok', acessos: cache, origem: 'cache' };
    }
    return { estado: 'offline', acessos: vazio(), origem: 'nenhuma' };
  }
  const norm = normalizar(acessos);
  if (nenhumAcesso(norm)) {
    return { estado: 'sem-compra', acessos: norm, origem: 'nuvem' };
  }
  return { estado: 'ok', acessos: norm, origem: 'nuvem' };
}

/**
 * Busca os acessos do usuário logado.
 * Tenta ler entitlements/{email} direto (permitido pelas Rules) e, se falhar,
 * tenta a coleção legada `liberados` — para quem comprou antes do backfill.
 *
 * @param {object} deps { firestore, email }
 */
export async function buscarAcessos({ firestore, email }) {
  const id = String(email || '').toLowerCase().trim();
  if (!id) return { acessos: vazio(), erro: false };

  try {
    const doc = await firestore.collection('entitlements').doc(id).get();
    if (doc.exists) return { acessos: normalizar(doc.data()), erro: false };
  } catch (e) {
    // `codigo` separa recusa das Rules ('permission-denied') de falta de rede:
    // quem chama pode renovar o token e tentar de novo.
    return { acessos: vazio(), erro: true, codigo: (e && e.code) || null };
  }

  // Sem doc novo: tenta o legado antes de dizer "não comprou".
  try {
    const legado = await firestore.collection('liberados').doc(id).get();
    if (legado.exists) return { acessos: normalizar(legado.data()), erro: false, legado: true };
  } catch (e) { /* o legado pode nem existir mais: segue */ }

  return { acessos: vazio(), erro: false };
}

/**
 * A aba de um produto aparece se ele está à venda (`ativo` diferente de false)
 * ou se a pessoa já tem o acesso — quem comprou nunca perde a aba porque o
 * produto saiu da vitrine.
 *
 * @param {object|undefined} produto  item de PRODUTOS (js/config.js)
 * @param {boolean} temAcesso
 */
export function abaVisivel(produto, temAcesso) {
  if (temAcesso === true) return true;
  return !!produto && produto.ativo !== false;
}

/** Rótulos para a interface. */
export const ROTULOS = {
  app_basico: 'Meu Balanço',
  raio_x: 'Raio-X da Fatura',
  metodo: 'Método 30 dias',
  diagnostico: 'Diagnóstico com especialista',
};
