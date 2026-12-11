// ── Autenticação e porta de entrada ──────────────────────────────────────────
// Mantém o app travado atrás da tela de login e, depois do login, decide o que
// a pessoa pode ver com base nos acessos (entitlements) gravados pelo webhook.
//
// Repetindo o que está no SEGURANCA.md: esta tela é CONVENIÊNCIA. A segurança
// de verdade está nas Firestore Rules. Quem burlar isto aqui no DevTools
// consegue ver telas vazias e nada mais — a nuvem recusa ler e gravar.

import {
  ACESSOS, ROTULOS, vazio, nenhumAcesso, decidirAcesso, buscarAcessos,
  lerCache, gravarCache, limparCache,
} from './lib/entitlements.js';
import { PRODUTOS, ADMINS, SUPORTE } from './config.js';
import { escaparHtml as escapar } from './lib/html.js';

const auth = firebase.auth();
const provider = new firebase.auth.GoogleAuthProvider();
const db = firebase.firestore();

// ── Promessa de acesso ───────────────────────────────────────────────────────
// O cloud.js espera por isto antes de sincronizar: não faz sentido empurrar
// dados para a nuvem antes de saber se a pessoa tem acesso de gravação.
let resolverAcesso;
const acessoPronto = new Promise(r => { resolverAcesso = r; });
window.mbEsperarAcesso = () => acessoPronto;

window.MB_USER = null;
window.MB_ACESSOS = vazio();
window.MB_EH_ADMIN = false;

const el = (id) => document.getElementById(id);

/** Tira a tela neutra de abertura (ver #boot-splash no index.html). */
function fimDaAbertura() {
  const s = el('boot-splash');
  if (s) s.classList.add('hidden');
}

const overlay = el('auth-overlay');
const accessOverlay = el('access-overlay');
const btnGoogle = el('btn-google');
const errBox = el('auth-err');
const userChip = el('auth-user');

const accessIcon = el('access-icon');
const accessTitle = el('access-title');
const accessMsg = el('access-msg');
const accessBuy = el('btn-access-buy');
const accessReload = el('btn-access-reload');
const accessFoot = el('access-foot');
const accessResend = el('btn-access-reenviar');

// O e-mail de confirmação só era enviado uma vez, no cadastro. Se ele se
// perdesse (Hotmail e Outlook costumam segurar o remetente do Firebase), a
// pessoa ficava presa nesta tela sem ter o que fazer.
if (accessResend) accessResend.onclick = async () => {
  const u = auth.currentUser;
  if (!u) return;
  accessResend.disabled = true;
  try {
    await u.sendEmailVerification();
    accessResend.textContent = 'E-mail reenviado. Confira a caixa de entrada e o spam';
    setTimeout(() => {
      accessResend.disabled = false;
      accessResend.textContent = 'Reenviar e-mail de confirmação';
    }, 60000);
  } catch (e) {
    accessResend.disabled = false;
    if (accessFoot) accessFoot.textContent = (e && e.code === 'auth/too-many-requests')
      ? 'Muitos envios seguidos. Espere alguns minutos e tente de novo, ou fale com o suporte: ' + SUPORTE.email
      : 'Não deu para reenviar agora. Tente de novo em instantes ou fale com o suporte: ' + SUPORTE.email;
  }
};

// "Já concluí — recarregar": antes de recarregar, atualiza o usuário e o token.
// Sem isso, quem acabou de confirmar o e-mail voltava com o token antigo.
// (Substitui o onclick do HTML, que fica só como reserva se este módulo falhar.)
if (accessReload) accessReload.onclick = async () => {
  accessReload.disabled = true;
  try {
    const u = auth.currentUser;
    if (u) { await u.reload(); await u.getIdToken(true); }
  } catch (e) { /* sem rede: recarrega mesmo assim */ }
  location.reload();
};

const showErr = (msg) => { if (errBox) { errBox.textContent = msg; errBox.style.display = 'block'; } };
const clearErr = () => { if (errBox) { errBox.textContent = ''; errBox.style.display = 'none'; } };

// Consulta pública usada só na tela de login, para orientar quem já comprou e
// ainda não criou conta. Devolve um booleano genérico (não diz qual produto).
const verificarLiberacao = firebase.app().functions('southamerica-east1')
  .httpsCallable('verificarLiberacao');
async function temAlgumAcessoRemoto(email) {
  try {
    const r = await verificarLiberacao({ email: (email || '').toLowerCase().trim() });
    return !!(r && r.data && (r.data.temAlgumAcesso || r.data.liberado));
  } catch (e) { return false; }
}

/** Avalia o acesso do usuário já autenticado. */
async function avaliarAcesso(user) {
  const email = (user.email || '').toLowerCase();
  const souPassword = (user.providerData || []).some(p => p.providerId === 'password');
  // Login Google já vem com e-mail verificado; conta de senha precisa confirmar.
  const emailVerificado = souPassword ? !!user.emailVerified : true;

  if (ADMINS.includes(email)) {
    return { ...decidirAcesso({ emailVerificado, acessos: todosOsAcessos() }), admin: true };
  }

  // Logo depois de confirmar o e-mail, o usuário já aparece como verificado,
  // mas o token que vai para o Firestore ainda é o de antes (email_verified =
  // false) e vale por até 1 hora. As Rules recusam a leitura e a tela mostrava
  // "Sem conexão". Renova o token antes de consultar.
  if (souPassword && emailVerificado) {
    try {
      const t = await user.getIdTokenResult();
      if (t.claims.email_verified !== true) await user.getIdToken(true);
    } catch (e) { /* sem rede: segue, e a decisão cai no cache ou em 'offline' */ }
  }

  let { acessos, erro, codigo } = await buscarAcessos({ firestore: db, email });
  // Recusa das Rules com token velho: renova e tenta uma vez mais.
  if (erro && codigo === 'permission-denied') {
    try {
      await user.getIdToken(true);
      ({ acessos, erro, codigo } = await buscarAcessos({ firestore: db, email }));
    } catch (e) { /* mantém o resultado anterior */ }
  }
  const decisao = decidirAcesso({ emailVerificado, acessos, erro, cache: lerCache(email) });
  if (decisao.estado === 'ok' && decisao.origem === 'nuvem') gravarCache(email, decisao.acessos);
  return { ...decisao, admin: false };
}

function todosOsAcessos() {
  const o = {};
  for (const a of ACESSOS) o[a] = true;
  return o;
}

/** Tela de acesso pendente, com o texto conforme o motivo. */
function mostrarTelaAcesso(estado, user) {
  overlay.classList.add('hidden');
  if (userChip) userChip.style.display = 'none';
  window.MB_USER = null;
  window.MB_ACESSOS = vazio();
  if (!accessOverlay) return;

  const email = user.email || '';
  const mostrar = (e, on) => { if (e) e.style.display = on ? '' : 'none'; };

  if (estado === 'nao-verificado') {
    if (accessIcon) accessIcon.className = 'ti ti-mail';
    if (accessTitle) accessTitle.textContent = 'Confirme seu e-mail';
    if (accessMsg) accessMsg.innerHTML = 'Enviamos um link de confirmação para <strong>' +
      escapar(email) + '</strong>. Abra o e-mail, confirme e volte aqui — depois é só recarregar.';
    mostrar(accessBuy, false);
    mostrar(accessReload, true);
    mostrar(accessResend, true);
    if (accessFoot) accessFoot.textContent = 'Não chegou? Procure no spam ou no Lixo eletrônico (Hotmail e Outlook costumam mandar para lá) e use o botão acima para reenviar.';

  } else if (estado === 'offline') {
    if (accessIcon) accessIcon.className = 'ti ti-wifi-off';
    if (accessTitle) accessTitle.textContent = 'Sem conexão para verificar seu acesso';
    if (accessMsg) accessMsg.innerHTML = 'Precisamos de internet só nesta primeira vez para confirmar sua compra. ' +
      'Depois disso o app funciona offline normalmente.';
    mostrar(accessBuy, false);
    mostrar(accessReload, true);
    mostrar(accessResend, false);
    if (accessFoot) accessFoot.textContent = 'Está com internet e a tela continua? Feche o app (ou a aba do navegador), ' +
      `abra de novo e entre com o mesmo e-mail. Se não resolver, fale com o suporte: ${SUPORTE.email}`;

  } else { // 'sem-compra'
    if (accessIcon) accessIcon.className = 'ti ti-lock';
    if (accessTitle) accessTitle.textContent = 'Acesso pendente';
    if (accessMsg) accessMsg.innerHTML = 'A conta <strong>' + escapar(email) + '</strong> ainda não tem acesso liberado. ' +
      'Se você <em>acabou de comprar</em>, a liberação cai em até 1 minuto — é só recarregar. ' +
      'Confira também se entrou com o <strong>mesmo e-mail usado na compra</strong>.';
    const destino = primeiroCheckoutDisponivel();
    if (accessBuy && destino) {
      accessBuy.href = destino.checkoutUrl;
      accessBuy.textContent = `Garantir acesso — ${destino.precoLabel}`;
    }
    mostrar(accessBuy, !!destino);
    mostrar(accessReload, true);
    mostrar(accessResend, false);
    if (accessFoot) accessFoot.textContent = `Comprou com outro e-mail? Fale com o suporte: ${SUPORTE.email}`;
  }

  accessOverlay.classList.remove('hidden');
  fimDaAbertura();
}

/** O primeiro produto com link de checkout preenchido no config. */
function primeiroCheckoutDisponivel() {
  for (const chave of ['app_basico', 'raio_x', 'metodo']) {
    const p = PRODUTOS[chave];
    if (p && p.ativo !== false && p.checkoutUrl) return p;
  }
  return null;
}

// ── Fonte da verdade: estado de login ───────────────────────────────────────
auth.onAuthStateChanged(async (user) => {
  if (!user) {
    overlay.classList.remove('hidden');
    if (accessOverlay) accessOverlay.classList.add('hidden');
    fimDaAbertura();
    if (userChip) userChip.style.display = 'none';
    window.MB_USER = null;
    window.MB_ACESSOS = vazio();
    window.MB_EH_ADMIN = false;
    document.body.removeAttribute('data-acessos');
    // Avisa as telas de conteúdo pago para limparem o que está em memória e no
    // cache local — senão o próximo login no mesmo aparelho veria dados alheios.
    window.dispatchEvent(new CustomEvent('mb:acessos',
      { detail: { acessos: vazio(), admin: false, user: null } }));
    resolverAcesso(null);
    return;
  }

  const r = await avaliarAcesso(user);

  if (r.estado !== 'ok') {
    mostrarTelaAcesso(r.estado, user);
    resolverAcesso(null);
    return;
  }

  overlay.classList.add('hidden');
  if (accessOverlay) accessOverlay.classList.add('hidden');
  fimDaAbertura();
  if (userChip) {
    userChip.style.display = 'flex';
    userChip.querySelector('.auth-user-name').textContent = user.displayName || user.email || '';
  }

  window.MB_USER = user;
  window.MB_ACESSOS = r.acessos;
  window.MB_EH_ADMIN = !!r.admin;
  // Atributo no body: deixa o CSS e os testes verem o que está liberado.
  document.body.setAttribute('data-acessos',
    ACESSOS.filter(a => r.acessos[a]).join(' ') || 'nenhum');

  window.dispatchEvent(new CustomEvent('mb:acessos', { detail: { acessos: r.acessos, admin: !!r.admin, user } }));
  resolverAcesso({ user, acessos: r.acessos, admin: !!r.admin });
});

// ── Login com Google ────────────────────────────────────────────────────────
async function loginGoogle() {
  clearErr();
  btnGoogle.disabled = true;
  btnGoogle.classList.add('loading');
  try {
    await auth.signInWithPopup(provider);
  } catch (e) {
    const caiParaRedirect = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'];
    if (e && caiParaRedirect.includes(e.code)) {
      try { await auth.signInWithRedirect(provider); return; }
      catch (e2) { showErr('Não foi possível abrir o login do Google.'); }
    } else if (e && e.code === 'auth/popup-closed-by-user') {
      // usuário fechou — silencioso
    } else {
      showErr(mapAuthError(e));
    }
  } finally {
    btnGoogle.disabled = false;
    btnGoogle.classList.remove('loading');
  }
}

auth.getRedirectResult().catch((e) => {
  if (e && (e.code || e.message)) showErr(mapAuthError(e));
});

if (btnGoogle) btnGoogle.addEventListener('click', loginGoogle);

// ── Login e cadastro com e-mail e senha ─────────────────────────────────────
const emailForm = el('email-form');
const emailInput = el('email-input');
const passInput = el('pass-input');
const btnEmail = el('btn-email');
const linkToggle = el('link-toggle');
const linkForgot = el('link-forgot');
const msgBox = el('auth-msg');
const subEl = el('auth-sub');

const showMsg = (m) => { if (msgBox) { msgBox.textContent = m; msgBox.style.display = 'block'; } };
const clearMsg = () => { if (msgBox) { msgBox.textContent = ''; msgBox.style.display = 'none'; } };

let authMode = 'login';

function setMode(mode) {
  authMode = mode;
  if (btnEmail) btnEmail.textContent = mode === 'login' ? 'Entrar' : 'Criar conta';
  if (linkToggle) linkToggle.textContent = mode === 'login' ? 'Criar conta' : 'Já tenho conta';
  if (passInput) passInput.setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
  if (subEl) subEl.textContent = mode === 'login'
    ? 'Entre para acessar seu planejamento financeiro.'
    : 'Crie sua conta com o mesmo e-mail que usou na compra.';
  clearErr(); clearMsg();
}

function mapAuthError(err) {
  switch (err && err.code) {
    case 'auth/invalid-email': return 'E-mail inválido.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential': return 'E-mail ou senha incorretos.';
    case 'auth/email-already-in-use': return 'Esse e-mail já tem conta. Tente entrar.';
    case 'auth/weak-password': return 'Senha muito fraca (mínimo 6 caracteres).';
    case 'auth/too-many-requests': return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
    case 'auth/network-request-failed': return 'Sem conexão. Verifique a internet.';
    case 'auth/user-disabled': return 'Esta conta foi desativada. Fale com o suporte.';
    case 'auth/popup-blocked':
    case 'auth/operation-not-supported-in-this-environment': return 'Não foi possível abrir o login do Google. Tente novamente.';
    case 'auth/unauthorized-domain': return 'Login indisponível neste endereço no momento. Se o problema continuar, fale com o suporte.';
    default: return 'Erro: ' + (err && err.message ? err.message : 'tente novamente.');
  }
}

if (linkToggle) linkToggle.addEventListener('click', (e) => {
  e.preventDefault();
  setMode(authMode === 'login' ? 'signup' : 'login');
});

if (emailForm) emailForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErr(); clearMsg();
  const email = emailInput.value.trim().toLowerCase();
  const pass = passInput.value;
  if (!email || pass.length < 6) { showErr('Informe e-mail e senha (mínimo 6 caracteres).'); return; }
  btnEmail.disabled = true;
  try {
    if (authMode === 'login') {
      await auth.signInWithEmailAndPassword(email, pass);
    } else {
      const cred = await auth.createUserWithEmailAndPassword(email, pass);
      try { await cred.user.sendEmailVerification(); } catch (_) {}
    }
  } catch (err) {
    // Comprou, mas ainda não criou conta: em vez de "senha incorreta",
    // orienta a cadastrar.
    const loginFalhou = ['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password'];
    if (authMode === 'login' && loginFalhou.includes(err.code) && await temAlgumAcessoRemoto(email)) {
      setMode('signup');
      showMsg('✅ Seu acesso já está liberado! Você ainda não tem conta com este e-mail. ' +
        'Defina uma senha acima e clique em "Criar conta". (Se já tem conta, confira a senha.)');
    } else {
      showErr(mapAuthError(err));
    }
  } finally {
    btnEmail.disabled = false;
  }
});

if (linkForgot) linkForgot.addEventListener('click', async (e) => {
  e.preventDefault();
  clearErr(); clearMsg();
  const email = emailInput.value.trim().toLowerCase();
  if (!email) { showErr('Digite seu e-mail no campo acima e clique em "Esqueci minha senha" de novo.'); return; }
  try {
    await auth.sendPasswordResetEmail(email);
    showMsg('Enviamos um link para redefinir sua senha. Confira seu e-mail.');
  } catch (err) {
    showErr(mapAuthError(err));
  }
});

window.mbLogout = function () {
  limparCache(); // não deixa o cache de acesso do usuário anterior no aparelho
  auth.signOut();
};

export { ACESSOS, ROTULOS };
