// ── Autenticação (Etapa 1: login com Google) ──────────────────────────────────
// Mantém o app travado atrás de uma tela de login até o usuário autenticar.
// A sessão fica persistida localmente (IndexedDB), então depois do primeiro
// login o usuário continua logado mesmo offline — offline-first preservado.

(function () {
  const auth = firebase.auth();
  const provider = new firebase.auth.GoogleAuthProvider();

  const overlay = document.getElementById('auth-overlay');
  const btnGoogle = document.getElementById('btn-google');
  const errBox = document.getElementById('auth-err');
  const userChip = document.getElementById('auth-user');

  const showErr = (msg) => { if (errBox) { errBox.textContent = msg; errBox.style.display = 'block'; } };
  const clearErr = () => { if (errBox) { errBox.textContent = ''; errBox.style.display = 'none'; } };

  // Reage à mudança de estado de login. É a fonte da verdade.
  auth.onAuthStateChanged((user) => {
    if (user) {
      overlay.classList.add('hidden');
      if (userChip) {
        userChip.style.display = 'flex';
        userChip.querySelector('.auth-user-name').textContent = user.displayName || user.email || '';
      }
      // disponibiliza o usuário pro resto do app (Etapa 2 usa pra escopar dados)
      window.MB_USER = user;
    } else {
      overlay.classList.remove('hidden');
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

  // Logout (botão no topo, visível só quando logado).
  window.mbLogout = function () { auth.signOut(); };
})();
