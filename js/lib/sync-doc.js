// ── Sincronização de um documento ────────────────────────────────────────────
// Conteúdo pago (progresso do Método, diagnósticos) NÃO passa pelo cloud.js:
// aquele módulo sincroniza as chaves `mb_*` para users/{uid}/data, que exige só
// app_basico. Este aqui sincroniza um objeto para um caminho específico, atrás
// da regra do produto correspondente.
//
// Modelo igual ao do resto do app: localStorage é o cache síncrono, a nuvem é a
// verdade, e resolve-se por último-a-escrever-vence (timestamp).

export function criarSync({ firestore, chaveLocal, caminho, aoAtualizar }) {
  let uid = null;
  let cache = null;

  const ler = () => {
    if (cache) return cache;
    try { cache = JSON.parse(localStorage.getItem(chaveLocal) || 'null'); }
    catch (e) { cache = null; }
    return cache;
  };

  const gravarLocal = (dados) => {
    cache = dados;
    try { localStorage.setItem(chaveLocal, JSON.stringify(dados)); }
    catch (e) { /* modo privado pode recusar */ }
  };

  const doc = () => firestore.doc(caminho(uid));

  return {
    /** Dados atuais (cache local, síncrono). */
    obter: ler,

    /** Grava local sempre; espelha na nuvem quando houver usuário. */
    async salvar(dados) {
      const comCarimbo = { ...dados, atualizadoEm: Date.now(), __uid: uid };
      gravarLocal(comCarimbo);
      if (uid) {
        try { await doc().set(comCarimbo, { merge: false }); }
        catch (e) { /* offline ou sem acesso: o Firestore reenfileira */ }
      }
      return comCarimbo;
    },

    /** Reconcilia nuvem × local na entrada. */
    async conectar(novoUid) {
      uid = novoUid;

      // Troca de usuário no mesmo aparelho: o cache local é do usuário ANTERIOR.
      // Sem esta checagem, o last-write-wins acharia o cache dele "mais novo"
      // que o documento vazio do novo usuário e empurraria dados de uma conta
      // para a outra.
      const guardado = ler();
      if (guardado && guardado.__uid && guardado.__uid !== uid) {
        cache = null;
        try { localStorage.removeItem(chaveLocal); } catch (e) {}
      }

      const local = ler();
      let nuvem = null;
      try {
        const snap = await doc().get();
        if (snap.exists) nuvem = snap.data();
      } catch (e) {
        // Sem acesso de leitura ou offline: segue com o que tem local.
        return local;
      }

      const tsLocal = (local && local.atualizadoEm) || 0;
      const tsNuvem = (nuvem && nuvem.atualizadoEm) || 0;

      if (nuvem && tsNuvem > tsLocal) {
        gravarLocal({ ...nuvem, __uid: uid });
        if (aoAtualizar) aoAtualizar(nuvem);
        return nuvem;
      }
      if (local && tsLocal > tsNuvem) {
        try { await doc().set(local, { merge: false }); } catch (e) {}
      }
      return local;
    },

    /** Limpa o cache ao trocar de usuário, para não vazar entre contas. */
    desconectar() {
      uid = null; cache = null;
      try { localStorage.removeItem(chaveLocal); } catch (e) {}
    },
  };
}
