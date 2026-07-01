// ── Autenticação (login com Google e com e-mail/senha) ────────────────────────
// Mantém o app travado atrás de uma tela de login até o usuário autenticar.
// A sessão fica persistida localmente (IndexedDB), então depois do primeiro
// login o usuário continua logado mesmo offline — offline-first preservado.

(function () {
  const auth = firebase.auth();
  const provider = new firebase.auth.GoogleAuthProvider();

  // ── Controle de acesso (liberação via webhook Hotmart) ───────────────────────
  // DESLIGADO até o webhook estar no ar e testado. Com `false`, nada muda:
  // todo mundo que loga entra. Ligue (`true`) quando a coleção 'liberados'
  // já estiver sendo populada pela Cloud Function.
  const ACCESS_CONTROL_ENABLED = false;
  const ALLOWLIST = ['krentz.rafael@gmail.com']; // sempre liberados (dono/admin)

  async function isAllowed(user) {
    if (!ACCESS_CONTROL_ENABLED) return true;
    const email = (user.email || '').toLowerCase();
    if (ALLOWLIST.includes(email)) return true;
    // Contas de e-mail/senha precisam ter o e-mail verificado (o Google já vem
    // verificado). Evita alguém cadastrar o e-mail de compra de outra pessoa.
    const isPassword = (user.providerData || []).some(p => p.providerId === 'password');
    if (isPassword && !user.emailVerified) return false;
    try {
      const doc = await firebase.firestore().collection('liberados').doc(email).get();
      return doc.exists && doc.data().liberado === true;
    } catch (e) {
      return false; // na dúvida, não libera
    }
  }

  const overlay = document.getElementById('auth-overlay');
  const accessOverlay = document.getElementById('access-overlay');
  const btnGoogle = document.getElementById('btn-google');
  const errBox = document.getElementById('auth-err');
  const userChip = document.getElementById('auth-user');

  const showErr = (msg) => { if (errBox) { errBox.textContent = msg; errBox.style.display = 'block'; } };
  const clearErr = () => { if (errBox) { errBox.textContent = ''; errBox.style.display = 'none'; } };

  // Reage à mudança de estado de login. É a fonte da verdade.
  auth.onAuthStateChanged(async (user) => {
    if (user) {
      // Logado, mas tem acesso liberado? (no-op enquanto ACCESS_CONTROL_ENABLED=false)
      const allowed = await isAllowed(user);
      if (!allowed) {
        overlay.classList.add('hidden');
        if (accessOverlay) {
          accessOverlay.classList.remove('hidden');
          const em = accessOverlay.querySelector('.access-email');
          if (em) em.textContent = user.email || '';
        }
        if (userChip) userChip.style.display = 'none';
        window.MB_USER = null;
        return;
      }
      overlay.classList.add('hidden');
      if (accessOverlay) accessOverlay.classList.add('hidden');
      if (userChip) {
        userChip.style.display = 'flex';
        userChip.querySelector('.auth-user-name').textContent = user.displayName || user.email || '';
      }
      // disponibiliza o usuário pro resto do app (Etapa 2 usa pra escopar dados)
      window.MB_USER = user;
    } else {
      overlay.classList.remove('hidden');
      if (accessOverlay) accessOverlay.classList.add('hidden');
      if (userChip) userChip.style.display = 'none';
      window.MB_USER = null;
    }
  });

  // Login com Google. Popup no desktop; se o navegador bloquear o popup
  // (comum em mobile/PWA), cai pro fluxo de redirect.
  async function loginGoogle() {
    clearErr();
    btnGoogle.disabled = true;
    btnGoogle.classList.add('loading');
    try {
      await auth.signInWithPopup(provider);
    } catch (e) {
      if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment' || e.code === 'auth/cancelled-popup-request')) {
        try { await auth.signInWithRedirect(provider); return; } catch (e2) { showErr('Não foi possível abrir o login do Google.'); }
      } else if (e && e.code === 'auth/popup-closed-by-user') {
        // usuário fechou — silencioso
      } else {
        showErr('Erro ao entrar: ' + (e && e.message ? e.message : 'tente novamente.'));
      }
    } finally {
      btnGoogle.disabled = false;
      btnGoogle.classList.remove('loading');
    }
  }

  // Captura erro de um eventual retorno de redirect.
  auth.getRedirectResult().catch((e) => {
    if (e && e.message) showErr('Erro ao entrar: ' + e.message);
  });

  if (btnGoogle) btnGoogle.addEventListener('click', loginGoogle);

  // ── Login / cadastro com e-mail e senha ──────────────────────────────────────
  const emailForm = document.getElementById('email-form');
  const emailInput = document.getElementById('email-input');
  const passInput = document.getElementById('pass-input');
  const btnEmail = document.getElementById('btn-email');
  const linkToggle = document.getElementById('link-toggle');
  const linkForgot = document.getElementById('link-forgot');
  const msgBox = document.getElementById('auth-msg');
  const subEl = document.getElementById('auth-sub');

  const showMsg = (m) => { if (msgBox) { msgBox.textContent = m; msgBox.style.display = 'block'; } };
  const clearMsg = () => { if (msgBox) { msgBox.textContent = ''; msgBox.style.display = 'none'; } };

  let authMode = 'login'; // 'login' | 'signup'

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

  // Traduz os códigos de erro do Firebase para mensagens amigáveis.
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
        showMsg('Conta criada! Enviamos um e-mail de verificação para você.');
      }
    } catch (err) {
      showErr(mapAuthError(err));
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

  // Logout (botão no topo, visível só quando logado).
  window.mbLogout = function () { auth.signOut(); };
})();
