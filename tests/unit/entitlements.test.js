// Decisão de acesso no cliente: estados da tela e comportamento offline.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ACESSOS, vazio, nenhumAcesso, normalizar, decidirAcesso, buscarAcessos,
  lerCache, gravarCache, limparCache, abaVisivel,
} from '../../js/lib/entitlements.js';
import { PRODUTOS } from '../../js/config.js';

describe('abaVisivel (vitrine)', () => {
  it('produto à venda: aparece para quem não comprou (vira convite)', () => {
    expect(abaVisivel({ ativo: true }, false)).toBe(true);
  });

  it('produto sem a chave ativo conta como à venda', () => {
    expect(abaVisivel({}, false)).toBe(true);
  });

  it('produto fora da vitrine: some para quem não comprou', () => {
    expect(abaVisivel({ ativo: false }, false)).toBe(false);
  });

  it('produto fora da vitrine: quem comprou continua vendo', () => {
    expect(abaVisivel({ ativo: false }, true)).toBe(true);
  });

  it('produto inexistente só aparece com acesso', () => {
    expect(abaVisivel(undefined, false)).toBe(false);
    expect(abaVisivel(undefined, true)).toBe(true);
  });

  it('só true literal conta como acesso', () => {
    expect(abaVisivel({ ativo: false }, 'true')).toBe(false);
    expect(abaVisivel({ ativo: false }, 1)).toBe(false);
  });

  it('todo produto do config declara `ativo` como booleano', () => {
    for (const [chave, p] of Object.entries(PRODUTOS)) {
      expect(typeof p.ativo, chave).toBe('boolean');
    }
  });
});

describe('normalizar', () => {
  it('devolve os quatro booleanos sempre', () => {
    expect(Object.keys(normalizar({})).sort()).toEqual([...ACESSOS].sort());
  });

  it('só aceita true literal — string "true" não vale', () => {
    expect(normalizar({ metodo: 'true' }).metodo).toBe(false);
    expect(normalizar({ metodo: 1 }).metodo).toBe(false);
    expect(normalizar({ metodo: true }).metodo).toBe(true);
  });

  it('traduz o formato legado liberado:true para app_basico (com o Método junto)', () => {
    expect(normalizar({ liberado: true })).toEqual({
      app_basico: true, raio_x: false, metodo: true, diagnostico: false,
    });
  });

  it('quem tem o app (Completo) ganha o Método; só Raio-X não ganha', () => {
    expect(normalizar({ app_basico: true, raio_x: true }).metodo).toBe(true);
    expect(normalizar({ raio_x: true }).metodo).toBe(false);
  });

  it('liberado:false não concede nada', () => {
    expect(normalizar({ liberado: false }).app_basico).toBe(false);
  });

  it('entrada nula devolve tudo falso', () => {
    expect(normalizar(null)).toEqual(vazio());
  });

  it('ignora campos inventados', () => {
    expect(normalizar({ admin: true, superuser: true })).toEqual(vazio());
  });
});

describe('nenhumAcesso', () => {
  it('reconhece quem não tem nada', () => {
    expect(nenhumAcesso(vazio())).toBe(true);
    expect(nenhumAcesso(null)).toBe(true);
  });
  it('reconhece quem tem pelo menos um', () => {
    expect(nenhumAcesso({ ...vazio(), raio_x: true })).toBe(false);
  });
});

describe('decidirAcesso', () => {
  it('e-mail não verificado é barrado antes de qualquer consulta', () => {
    const r = decidirAcesso({ emailVerificado: false, acessos: { app_basico: true } });
    expect(r.estado).toBe('nao-verificado');
    expect(r.acessos.app_basico).toBe(false);
  });

  it('com compra ativa, entra', () => {
    const r = decidirAcesso({ emailVerificado: true, acessos: { app_basico: true } });
    expect(r.estado).toBe('ok');
    expect(r.origem).toBe('nuvem');
  });

  it('sem compra nenhuma, vai para a tela de acesso pendente', () => {
    const r = decidirAcesso({ emailVerificado: true, acessos: {} });
    expect(r.estado).toBe('sem-compra');
  });

  it('offline com cache válido continua usando o app', () => {
    const r = decidirAcesso({
      emailVerificado: true, erro: true, cache: { ...vazio(), app_basico: true },
    });
    expect(r.estado).toBe('ok');
    expect(r.origem).toBe('cache');
  });

  it('offline sem cache pede para reconectar, em vez de dizer "não comprou"', () => {
    const r = decidirAcesso({ emailVerificado: true, erro: true, cache: null });
    expect(r.estado).toBe('offline');
  });

  it('offline com cache vazio não inventa acesso', () => {
    const r = decidirAcesso({ emailVerificado: true, erro: true, cache: vazio() });
    expect(r.estado).toBe('offline');
  });

  it('só o Raio-X já basta para entrar (mas o app em si fica fechado)', () => {
    const r = decidirAcesso({ emailVerificado: true, acessos: { raio_x: true } });
    expect(r.estado).toBe('ok');
    expect(r.acessos.app_basico).toBe(false);
  });
});

describe('cache de acessos', () => {
  beforeEach(() => {
    const loja = new Map();
    globalThis.localStorage = {
      getItem: k => (loja.has(k) ? loja.get(k) : null),
      setItem: (k, v) => loja.set(k, String(v)),
      removeItem: k => loja.delete(k),
    };
  });

  it('grava e lê o cache do mesmo e-mail', () => {
    gravarCache('Cliente@Exemplo.Test', { app_basico: true });
    expect(lerCache('cliente@exemplo.test').app_basico).toBe(true);
  });

  it('não devolve o cache de OUTRO e-mail', () => {
    gravarCache('a@x.test', { app_basico: true });
    expect(lerCache('b@x.test')).toBeNull();
  });

  it('cache velho é descartado', () => {
    gravarCache('c@x.test', { app_basico: true });
    const bruto = JSON.parse(localStorage.getItem('mbAcessosCache'));
    bruto.em = Date.now() - 31 * 24 * 60 * 60 * 1000;
    localStorage.setItem('mbAcessosCache', JSON.stringify(bruto));
    expect(lerCache('c@x.test')).toBeNull();
  });

  it('limparCache apaga de verdade (usado no logout)', () => {
    gravarCache('d@x.test', { app_basico: true });
    limparCache();
    expect(lerCache('d@x.test')).toBeNull();
  });

  it('não usa o prefixo mb_, para o cloud.js não sincronizar isto', () => {
    gravarCache('e@x.test', { app_basico: true });
    expect(localStorage.getItem('mb_acessos')).toBeNull();
    expect(localStorage.getItem('mbAcessosCache')).toBeTruthy();
  });

  it('cache corrompido não derruba o app', () => {
    localStorage.setItem('mbAcessosCache', 'isso não é json');
    expect(lerCache('f@x.test')).toBeNull();
  });
});

describe('buscarAcessos', () => {
  const firestoreFalso = (respostas) => ({
    collection: (c) => ({
      doc: (id) => ({
        get: async () => {
          const r = respostas[`${c}/${id}`];
          if (r instanceof Error) throw r;
          return { exists: !!r, data: () => r };
        },
      }),
    }),
  });

  it('lê o documento novo de entitlements', async () => {
    const r = await buscarAcessos({
      firestore: firestoreFalso({ 'entitlements/a@x.test': { metodo: true } }),
      email: 'A@X.test',
    });
    expect(r.acessos.metodo).toBe(true);
    expect(r.erro).toBe(false);
  });

  it('cai no legado liberados quando ainda não houve backfill', async () => {
    const r = await buscarAcessos({
      firestore: firestoreFalso({ 'liberados/b@x.test': { liberado: true } }),
      email: 'b@x.test',
    });
    expect(r.acessos.app_basico).toBe(true);
    expect(r.legado).toBe(true);
  });

  it('sem documento em nenhuma das duas, devolve tudo falso sem erro', async () => {
    const r = await buscarAcessos({ firestore: firestoreFalso({}), email: 'c@x.test' });
    expect(r.acessos).toEqual(vazio());
    expect(r.erro).toBe(false);
  });

  it('falha de rede marca erro, para a tela decidir pelo cache', async () => {
    const r = await buscarAcessos({
      firestore: firestoreFalso({ 'entitlements/d@x.test': new Error('offline') }),
      email: 'd@x.test',
    });
    expect(r.erro).toBe(true);
  });

  it('recusa das Rules devolve o código, para a tela renovar o token', async () => {
    const recusa = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    const r = await buscarAcessos({
      firestore: firestoreFalso({ 'entitlements/e@x.test': recusa }),
      email: 'e@x.test',
    });
    expect(r.erro).toBe(true);
    expect(r.codigo).toBe('permission-denied');
  });

  it('e-mail vazio não consulta nada', async () => {
    const r = await buscarAcessos({ firestore: firestoreFalso({}), email: '' });
    expect(r.acessos).toEqual(vazio());
  });
});
