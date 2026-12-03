// ── Sincronização com Firestore ───────────────────────────────────────────────
// Modelo: nuvem é a fonte da verdade, localStorage é o cache síncrono (offline-first).
//   - lsSet(): grava local SEMPRE e espelha na nuvem quando logado e liberado.
//   - reconcile(): no login, resolve nuvem x local por last-write-wins (timestamp).
// Dados no Firestore: users/{uid}/data/{chave_mb}  →  { json, updatedAt }
// O Firestore tem persistência offline própria: escritas feitas offline são
// enfileiradas e sincronizadas sozinhas ao reconectar.
//
// ESCOPO: este módulo cuida SÓ das chaves `mb_*`, que são os dados financeiros
// mensais (acesso app_basico). Conteúdo pago — progresso do Método, diagnósticos
// — NÃO passa por aqui: vive em users/{uid}/metodo e users/{uid}/diagnosticos,
// cada um atrás da sua própria regra. Se fosse sincronizado como `mb_*`, cairia
// em users/{uid}/data e bastaria app_basico para lê-lo.

(function () {
  const db = firebase.firestore();
  db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); // ignora se múltiplas abas/não suportado

  const META_KEY = 'mb_meta';     // mapa chave → timestamp da última escrita local
  const OWNER_KEY = 'mb_owner';   // uid dono dos dados atualmente no cache local
  const RESERVED = new Set([META_KEY, OWNER_KEY, 'mb_acesso']);
  const isMB = k => !!k && k.startsWith('mb_') && !RESERVED.has(k);

  const getMeta = () => { try { return JSON.parse(localStorage.getItem(META_KEY) || '{}'); } catch (e) { return {}; } };
  const setMetaFor = (k, ts) => { const meta = getMeta(); meta[k] = ts; localStorage.setItem(META_KEY, JSON.stringify(meta)); };

  let currentUid = null;
  const userData = uid => db.collection('users').doc(uid).collection('data');

  // Grava local sempre; espelha na nuvem quando há usuário logado.
  // Usado por todo o app.js no lugar de localStorage.setItem para chaves mb_.
  window.lsSet = function (key, value) {
    localStorage.setItem(key, value);
    if (!isMB(key)) return;
    const ts = Date.now();
    setMetaFor(key, ts);
    if (currentUid) {
      // Sem await: se estiver offline, o Firestore enfileira e sincroniza depois.
      userData(currentUid).doc(key).set({ json: value, updatedAt: ts }).catch(() => {});
    }
  };

  // Reconcilia nuvem x local na entrada (last-write-wins por timestamp).
  async function reconcile(uid) {
    // Troca de usuário no mesmo dispositivo: limpa o cache do usuário anterior.
    const owner = localStorage.getItem(OWNER_KEY);
    if (owner && owner !== uid) {
      Object.keys(localStorage).filter(isMB).forEach(k => localStorage.removeItem(k));
      localStorage.removeItem(META_KEY);
    }
    currentUid = uid;

    let cloudDocs = {};
    try {
      const snap = await userData(uid).get();
      snap.forEach(d => { cloudDocs[d.id] = d.data(); });
    } catch (e) {
      // offline / sem permissão ainda: segue só com o cache local
    }

    const meta = getMeta();
    const localKeys = Object.keys(localStorage).filter(isMB);
    const keys = new Set([...localKeys, ...Object.keys(cloudDocs).filter(isMB)]);

    const pushes = [];
    for (const k of keys) {
      const localVal = localStorage.getItem(k);
      const localExists = localVal !== null;
      // Dados locais legados (sem timestamp) valem 1: mais novos que "inexistente" na nuvem,
      // garantindo que dados antigos do usuário sejam migrados pra nuvem no 1º login.
      const lts = meta[k] != null ? meta[k] : (localExists ? 1 : 0);
      const cloud = cloudDocs[k];
      const cts = cloud && cloud.updatedAt != null ? cloud.updatedAt : 0;

      if (cts > lts) {
        // nuvem mais nova → atualiza o cache local
        localStorage.setItem(k, cloud.json);
        setMetaFor(k, cts);
      } else if (lts > cts && localExists) {
        // local mais novo (inclui 1º login com nuvem vazia) → empurra pra nuvem
        pushes.push(userData(uid).doc(k).set({ json: localVal, updatedAt: lts }).catch(() => {}));
      }
    }
    await Promise.all(pushes);

    localStorage.setItem(OWNER_KEY, uid);
    if (typeof window.render === 'function') window.render(); // reflete dados sincronizados
  }

  // Só sincroniza DEPOIS que o auth.js confirmou o acesso, e só se a pessoa
  // tiver app_basico: sem isso as Rules recusariam cada escrita, enchendo o
  // console de erro sem motivo.
  window.addEventListener('mb:acessos', (e) => {
    const d = e.detail || {};
    if (d.acessos && d.acessos.app_basico === true && d.user) reconcile(d.user.uid);
  });

  firebase.auth().onAuthStateChanged(user => {
    if (!user) currentUid = null;
  });
})();
