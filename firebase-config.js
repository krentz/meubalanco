// ── Configuração do Firebase ──────────────────────────────────────────────────
// Estes valores PODEM ser públicos (vão no front mesmo). O que protege os dados
// dos usuários são as Security Rules do Firestore (Etapa 2), não estas chaves.
const firebaseConfig = {
  apiKey: "AIzaSyDTb-bB2sEzwJZPXj_qErjXYd1G63yh_RA",
  authDomain: "meu-balanco-bbedd.firebaseapp.com",
  projectId: "meu-balanco-bbedd",
  storageBucket: "meu-balanco-bbedd.firebasestorage.app",
  messagingSenderId: "609942151567",
  appId: "1:609942151567:web:d3feebb2227d75c0d2abfa"
};

firebase.initializeApp(firebaseConfig);
