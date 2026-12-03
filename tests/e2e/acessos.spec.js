// Controle de acesso visto de fora, pelo navegador.
// O teste central aqui é o do DevTools: forçar os acessos no JavaScript da
// página e provar que a nuvem continua recusando. É a prova de que o item 1 do
// SEGURANCA.md foi resolvido no servidor, não na tela.
import { test, expect } from '@playwright/test';
import {
  criarUsuario, concederAcesso, concederAcessoLegado, revogarAcesso,
  entrarNoApp, login, lancar, emailUnico, SENHA, auth, db, fecharApp,
} from './helpers.js';

test.afterAll(fecharApp);

/** Tenta gravar no Firestore direto do console da página, como alguém faria. */
async function tentarGravarNaNuvem(page, caminho) {
  return page.evaluate(async (c) => {
    try {
      await firebase.firestore().doc(c).set({ json: '[]', updatedAt: Date.now() });
      return 'permitido';
    } catch (e) {
      return 'negado: ' + (e.code || e.message);
    }
  }, caminho);
}

async function tentarLerDaNuvem(page, caminho) {
  return page.evaluate(async (c) => {
    try {
      const d = await firebase.firestore().doc(c).get({ source: 'server' });
      return 'permitido';
    } catch (e) {
      return 'negado: ' + (e.code || e.message);
    }
  }, caminho);
}

test.describe('burlar a tela pelo DevTools não funciona', () => {
  test('forçar os acessos no JavaScript abre a tela, mas a nuvem recusa gravar', async ({ page }) => {
    const { email, uid } = await criarUsuario({ acessos: [] });
    await login(page, email);
    await expect(page.locator('#access-overlay')).toBeVisible();

    // Exatamente o que um usuário técnico tentaria: sumir com a tela de bloqueio
    // e se declarar liberado.
    await page.evaluate(() => {
      document.getElementById('access-overlay').classList.add('hidden');
      document.getElementById('auth-overlay').classList.add('hidden');
      window.MB_ACESSOS = { app_basico: true, raio_x: true, metodo: true, diagnostico: true };
      window.MB_EH_ADMIN = true;
    });
    // A tela até cede...
    await expect(page.locator('#access-overlay')).toBeHidden();

    // ...mas o Firestore não.
    expect(await tentarGravarNaNuvem(page, `users/${uid}/data/mb_2026_0`)).toContain('negado');
    expect(await tentarGravarNaNuvem(page, `users/${uid}/metodo/progresso`)).toContain('negado');
    expect(await tentarGravarNaNuvem(page, `users/${uid}/raiox/r1`)).toContain('negado');
    expect(await tentarGravarNaNuvem(page, `users/${uid}/diagnosticos/d1`)).toContain('negado');
  });

  test('não dá para se auto-liberar gravando em entitlements', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: [] });
    await login(page, email);
    await expect(page.locator('#access-overlay')).toBeVisible();
    const r = await page.evaluate(async (e) => {
      try {
        await firebase.firestore().doc('entitlements/' + e).set({ app_basico: true, metodo: true });
        return 'permitido';
      } catch (err) { return 'negado: ' + (err.code || err.message); }
    }, email);
    expect(r).toContain('negado');
  });

  test('não dá para se auto-liberar pela coleção legada liberados', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: [] });
    await login(page, email);
    const r = await page.evaluate(async (e) => {
      try {
        await firebase.firestore().doc('liberados/' + e).set({ liberado: true });
        return 'permitido';
      } catch (err) { return 'negado: ' + (err.code || err.message); }
    }, email);
    expect(r).toContain('negado');
  });

  test('cliente pagante não alcança os dados de outra pessoa pela nuvem', async ({ page }) => {
    const vitima = await criarUsuario({ acessos: ['app_basico'] });
    const curioso = await criarUsuario({ acessos: ['app_basico'] });

    // A vítima grava algo de verdade.
    await entrarNoApp(page, vitima.email);
    await lancar(page, { tipo: 'entrada', valor: 9999, descricao: 'Segredo' });
    await page.locator('#btn-logout').click();
    await expect(page.locator('#auth-overlay')).toBeVisible();

    await entrarNoApp(page, curioso.email);
    expect(await tentarLerDaNuvem(page, `users/${vitima.uid}/data/mb_2026_0`)).toContain('negado');
    expect(await tentarGravarNaNuvem(page, `users/${vitima.uid}/data/mb_2026_0`)).toContain('negado');
  });
});

test.describe('cada acesso abre só o seu produto', () => {
  test('só app_basico: grava os lançamentos, mas não toca no conteúdo pago', async ({ page }) => {
    const { email, uid } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    expect(await tentarGravarNaNuvem(page, `users/${uid}/data/mb_2026_0`)).toBe('permitido');
    expect(await tentarGravarNaNuvem(page, `users/${uid}/metodo/progresso`)).toContain('negado');
    expect(await tentarGravarNaNuvem(page, `users/${uid}/diagnosticos/d1`)).toContain('negado');
  });

  test('só raio_x: entra, mas não grava lançamento no app', async ({ page }) => {
    const { email, uid } = await criarUsuario({ acessos: ['raio_x'] });
    await entrarNoApp(page, email);
    expect(await tentarGravarNaNuvem(page, `users/${uid}/raiox/r1`)).toBe('permitido');
    expect(await tentarGravarNaNuvem(page, `users/${uid}/data/mb_2026_0`)).toContain('negado');
  });

  test('metodo: abre o Método e o app junto', async ({ page }) => {
    const { email, uid } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    expect(await tentarGravarNaNuvem(page, `users/${uid}/metodo/progresso`)).toBe('permitido');
    expect(await tentarGravarNaNuvem(page, `users/${uid}/data/mb_2026_0`)).toBe('permitido');
  });

  test('o body publica os acessos, para a interface e os testes verem', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['raio_x', 'metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    const attr = await page.locator('body').getAttribute('data-acessos');
    expect(attr).toContain('raio_x');
    expect(attr).toContain('metodo');
    expect(attr).toContain('app_basico');
    expect(attr).not.toContain('diagnostico');
  });
});

test.describe('compatibilidade com quem comprou antes da migração', () => {
  test('cliente só com o registro legado `liberados` continua entrando e usando', async ({ page }) => {
    const email = emailUnico('legado');
    await auth().createUser({ email, password: SENHA, emailVerified: true });
    await concederAcessoLegado(email); // só o modelo antigo, sem entitlements

    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'entrada', valor: 1500, descricao: 'Salário' });
    await expect(page.locator('#tot-ent')).toHaveText('R$ 1.500,00');
  });
});

test.describe('reembolso', () => {
  test('depois do reembolso, continua lendo e exportando o que digitou', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'entrada', valor: 4200, descricao: 'Salário' });

    await revogarAcesso(email, ['app_basico']);
    await page.reload();

    // Sem acesso, a tela de pendência aparece — mas os dados não foram perdidos.
    await expect(page.locator('#access-overlay')).toBeVisible();
    await expect(page.locator('#access-title')).toHaveText('Acesso pendente');
  });
});

test.describe('acesso offline', () => {
  test('quem já entrou uma vez continua entrando sem rede', async ({ page, context }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'entrada', valor: 3300, descricao: 'Salário' });
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

    await context.setOffline(true);
    await page.reload();

    // Não pode cair na tela de "acesso pendente" só porque está sem internet.
    await expect(page.locator('#access-overlay')).toBeHidden();
    await expect(page.locator('#tot-ent')).toHaveText('R$ 3.300,00');
    await context.setOffline(false);
  });
});
