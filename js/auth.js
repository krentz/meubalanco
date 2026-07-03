// ── Autenticação (login com Google e com e-mail/senha) ────────────────────────
// Mantém o app travado atrás de uma tela de login até o usuário autenticar.
// A sessão fica persistida localmente (IndexedDB), então depois do primeiro
// login o usuário continua logado mesmo offline — offline-first preservado.

(function () {
  const auth = firebase.auth();
  const provider = new firebase.auth.GoogleAuthProvider();

  // ── Controle de acesso (liberação via webhook Hotmart) ───────────────────────
  // LIGADO: só entra quem está na ALLOWLIST ou tem `liberado: true` na coleção
  // 'liberados' (populada pela Cloud Function do webhook da Hotmart).
  const ACCESS_CONTROL_ENABLED = true;
  const ALLOWLIST = ['krentz.rafael@gmail.com']; // sempre liberados (dono/admin)

  // Link de compra do acesso (checkout da Hotmart).
  const PURCHASE_URL = 'https://pay.hotmart.com/O106585271M?bid=1783113593135';

  // Consulta a liberação SEM estar logado (usada na tela de login pra orientar
  // quem já comprou mas ainda não criou conta). Como as Security Rules bloqueiam
  // a leitura anônima do Firestore, isso passa por uma Cloud Function callable
  // que devolve só um booleano.
  const verificarLiberacao = firebase.app().functions('southamerica-east1')
    .httpsCallable('verificarLiberacao');
  async function isLiberadoRemoto(email) {
    try {
      const r = await verificarLiberacao({ email: (email || '').toLowerCase().trim() });
      return !!(r && r.data && r.data.liberado);
    } catch (e) { return false; }
  }

  // Verifica o acesso de um usuário JÁ autenticado (aqui a leitura do Firestore é
  // permitida: a regra libera o próprio e-mail). Retorna um status:
  //   'ok'            → pode entrar
  //   'not-purchased' → autenticado, mas sem compra liberada
  //   'unverified'    → liberado, mas conta de senha ainda não confirmou o e-mail
  //   'error'         → falha ao consultar (rede/permissão)
  async function checkAccess(user) {
    if (!ACCESS_CONTROL_ENABLED) return 'ok';
    const email = (user.email || '').toLowerCase();
    const isPassword = (user.providerData || []).some(p => p.providerId === 'password');
    const needsVerify = isPassword && !user.emailVerified;
    if (ALLOWLIST.includes(email)) return needsVerify ? 'unverified' : 'ok';
    let liberado;
    try {
      const doc = await firebase.firestore().collection('liberados').doc(email).get();
      liberado = doc.exists && doc.data().liberado === true;
    } catch (e) {
      return 'error'; // na dúvida, não deixa passar
    }
    if (!liberado) return 'not-purchased';
    // Liberado, mas conta de e-mail/senha precisa confirmar o e-mail — evita
    // alguém cadastrar o e-mail de compra de outra pessoa.
    return needsVerify ? 'unverified' : 'ok';
  }

  const overlay = document.getElementById('auth-overlay');
  const accessOverlay = document.getElementById('access-overlay');
  const btnGoogle = document.getElementById('btn-google');
  const errBox = document.getElementById('auth-err');
  const userChip = document.getElementById('auth-user');

  // Elementos da tela de "acesso pendente" (o conteúdo muda conforme o status).
  const accessIcon = document.getElementById('access-icon');
  const accessTitle = document.getElementById('access-title');
  const accessMsg = document.getElementById('access-msg');
  const accessBuy = document.getElementById('btn-access-buy');
  const accessReload = document.getElementById('btn-access-reload');
  const accessFoot = document.getElementById('access-foot');

  const showErr = (msg) => { if (errBox) { errBox.textContent = msg; errBox.style.display = 'block'; } };
  const clearErr = () => { if (errBox) { errBox.textContent = ''; errBox.style.display = 'none'; } };

  // Monta a tela de acesso pendente conforme o status devolvido por checkAccess.
  function showAccessOverlay(status, user) {
    overlay.classList.add('hidden');
    if (userChip) userChip.style.display = 'none';
    window.MB_USER = null;
    if (!accessOverlay) return;
    const email = user.email || '';
    const show = (el, on) => { if (el) el.style.display = on ? '' : 'none'; };

    if (status === 'unverified') {
      if (accessIcon) accessIcon.className = 'ti ti-mail';
      if (accessTitle) accessTitle.textContent = 'Confirme seu e-mail';
      if (accessMsg) accessMsg.innerHTML = 'Enviamos um link de confirmação para <strong>' + email +
        '</strong>. Abra o e-mail, confirme e volte aqui — depois é só recarregar.';
      show(accessBuy, false);
      show(accessReload, true);
      if (accessFoot) accessFoot.textContent = 'Não recebeu? Confira o spam ou entre com outra conta.';
    } else if (status === 'error') {
      if (accessIcon) accessIcon.className = 'ti ti-wifi-off';
      if (accessTitle) accessTitle.textContent = 'Não foi possível verificar seu acesso';
      if (accessMsg) accessMsg.innerHTML = 'Tivemos um problema para checar sua liberação. ' +
        'Verifique sua conexão e recarregue a página.';
      show(accessBuy, false);
      show(accessReload, true);
      if (accessFoot) accessFoot.textContent = 'Se o problema continuar, fale com o suporte.';
    } else { // 'not-purchased'
      if (accessIcon) accessIcon.className = 'ti ti-lock';
      if (accessTitle) accessTitle.textContent = 'Acesso pendente';
      if (accessMsg) accessMsg.innerHTML = 'A conta <strong>' + email + '</strong> ainda não tem acesso liberado. ' +
        'Se você <em>acabou de comprar</em>, a liberação cai em instantes — é só recarregar. ' +
        'Ainda não comprou? Garanta seu acesso abaixo.';
      if (accessBuy) accessBuy.href = PURCHASE_URL;
      show(accessBuy, true);
      show(accessReload, true);
      if (accessFoot) accessFoot.textContent = 'Comprou com outro e-mail? Fale com o suporte.';
    }
    accessOverlay.classList.remove('hidden');
  }

  // Reage à mudança de estado de login. É a fonte da verdade.
  auth.onAuthStateChanged(async (user) => {
    if (user) {
      const status = await checkAccess(user);
      if (status !== 'ok') { showAccessOverlay(status, user); return; }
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
        showErr(mapAuthError(e));
      }
    } finally {
      btnGoogle.disabled = false;
      btnGoogle.classList.remove('loading');
    }
  }

  // Captura erro de um eventual retorno de redirect.
  auth.getRedirectResult().catch((e) => {
    if (e && (e.code || e.message)) showErr(mapAuthError(e));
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
      case 'auth/user-disabled': return 'Esta conta foi desativada. Fale com o suporte.';
      case 'auth/popup-blocked':
      case 'auth/operation-not-supported-in-this-environment': return 'Não foi possível abrir o login do Google. Tente novamente.';
      // Domínio não liberado no Firebase Console (Authentication → Domínios autorizados).
      // Não tem a ver com compra/acesso — é configuração do projeto.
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
        // Daqui o onAuthStateChanged assume e mostra a tela certa: 'Confirme seu
        // e-mail' se o e-mail já está liberado, ou 'Acesso pendente' (com o botão
        // de comprar) se ainda não comprou.
      }
    } catch (err) {
      // Cenário 1: login falhou, mas o e-mail JÁ está liberado (comprou e ainda
      // não criou conta). Em vez de "senha incorreta", orienta a cadastrar.
      const loginMiss = ['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password'];
      if (authMode === 'login' && loginMiss.includes(err.code) && await isLiberadoRemoto(email)) {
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

  // Logout (botão no topo, visível só quando logado).
  window.mbLogout = function () { auth.signOut(); };
})();
