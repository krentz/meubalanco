// ── Configuração do Firebase ──────────────────────────────────────────────────
// Estes valores PODEM ser públicos (vão no front mesmo). O que protege os dados
// dos usuários são as Security Rules do Firestore, não estas chaves.
const firebaseConfig = {
  apiKey: "AIzaSyDTb-bB2sEzwJZPXj_qErjXYd1G63yh_RA",
  authDomain: "meu-balanco-bbedd.firebaseapp.com",
  projectId: "meu-balanco-bbedd",
  storageBucket: "meu-balanco-bbedd.firebasestorage.app",
  messagingSenderId: "609942151567",
  appId: "1:609942151567:web:d3feebb2227d75c0d2abfa"
};

// ── Modo emulador (só para testes automatizados) ──────────────────────────────
// Ligado APENAS quando as três condições batem:
//   1. o host é localhost/127.0.0.1;
//   2. a URL traz ?emu=1 (ou já trouxe antes nesta aba);
//   3. ...e nada disso é possível em produção, porque o host nunca é localhost.
// Em produção este bloco é um no-op. Rodar `python3 -m http.server` em localhost
// SEM o ?emu=1 continua batendo no Firebase real, como sempre.
const MB_EMU = (() => {
  try {
    const local = ['localhost', '127.0.0.1', '0.0.0.0'].includes(location.hostname);
    if (!local) return false;
    if (new URLSearchParams(location.search).has('emu')) sessionStorage.setItem('mb_emu', '1');
    return sessionStorage.getItem('mb_emu') === '1';
  } catch (e) { return false; }
})();

if (MB_EMU) {
  // Projeto `demo-*`: os emuladores rodam 100% offline, sem credencial, e é o
  // mesmo id usado em `firebase emulators:exec --project demo-meubalanco`,
  // garantindo que as Security Rules realmente sejam aplicadas nos testes.
  firebaseConfig.projectId = 'demo-meubalanco';
  firebaseConfig.authDomain = location.host;
}

firebase.initializeApp(firebaseConfig);

if (MB_EMU) {
  firebase.auth().useEmulator('http://127.0.0.1:9099', { disableWarnings: true });
  firebase.firestore().useEmulator('127.0.0.1', 8080);
  if (firebase.functions) firebase.app().functions('southamerica-east1').useEmulator('127.0.0.1', 5001);
  window.MB_EMU = true;
}
