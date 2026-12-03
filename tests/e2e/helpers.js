// Utilidades compartilhadas pelos testes E2E.
// Tudo aponta para o Emulator Suite: nenhum teste toca produção.

import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export const PROJETO = 'demo-meubalanco';
export const ACESSOS = ['app_basico', 'raio_x', 'metodo', 'diagnostico'];
export const EMAIL_ADMIN = 'krentz.rafael@gmail.com';

process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';

let app;
function adminApp() {
  if (!app) app = initializeApp({ projectId: PROJETO }, 'e2e-' + process.pid + '-' + Math.random().toString(36).slice(2));
  return app;
}
export const auth = () => getAuth(adminApp());
export const db = () => getFirestore(adminApp());

let contador = 0;
/** E-mail único por teste — permite rodar os workers em paralelo no mesmo emulador. */
export function emailUnico(prefixo = 'cliente') {
  contador += 1;
  return `${prefixo}-${process.pid}-${Date.now().toString(36)}-${contador}@exemplo.test`;
}

export const SENHA = 'senha-de-teste-123';

/**
 * Cria um usuário no Auth emulator e, opcionalmente, concede acessos.
 * `acessos` é a lista de entitlements: ['app_basico'], ['raio_x'], etc.
 * Passar `[]` cria alguém autenticado mas SEM nenhuma compra.
 */
export async function criarUsuario({
  email = emailUnico(),
  senha = SENHA,
  verificado = true,
  acessos = ['app_basico'],
} = {}) {
  const user = await auth().createUser({ email, password: senha, emailVerified: verificado });
  if (acessos.length) await concederAcesso(email, acessos);
  return { email, senha, uid: user.uid };
}

/**
 * Grava os acessos do e-mail do jeito que o webhook da Hotmart grava.
 * Centralizado aqui de propósito: quando o modelo de entitlements evoluir,
 * só este ponto muda — os testes continuam iguais.
 */
export async function concederAcesso(email, acessos) {
  const id = email.toLowerCase();
  const doc = { email: id, atualizadoEm: new Date().toISOString() };
  for (const a of ACESSOS) doc[a] = acessos.includes(a);
  await db().collection('entitlements').doc(id).set(doc, { merge: true });
}

/** Grava no modelo LEGADO `liberados`, para testar a compatibilidade. */
export async function concederAcessoLegado(email) {
  const id = email.toLowerCase();
  await db().collection('liberados').doc(id).set({ email: id, liberado: true });
}

export async function revogarAcesso(email, acessos) {
  const id = email.toLowerCase();
  const doc = {};
  for (const a of acessos) doc[a] = false;
  await db().collection('entitlements').doc(id).set(doc, { merge: true });
}

/** Faz login pelo formulário de e-mail/senha da tela de login. */
export async function login(page, email, senha = SENHA) {
  await page.goto('/?emu=1');
  await page.locator('#email-input').fill(email);
  await page.locator('#pass-input').fill(senha);
  await page.locator('#btn-email').click();
}

/** Login + espera o app estar realmente utilizável (overlay sumiu, mês renderizado). */
export async function entrarNoApp(page, email, senha = SENHA) {
  await login(page, email, senha);
  await esperarAppPronto(page);
}

export async function esperarAppPronto(page) {
  await page.locator('#auth-overlay').waitFor({ state: 'hidden' });
  await page.locator('#access-overlay').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => {
    const el = document.getElementById('period-label');
    return el && el.textContent.trim() !== '—' && el.textContent.trim() !== '';
  });
}

/** Adiciona um lançamento pela interface, como o usuário faria. */
export async function lancar(page, { tipo, valor, descricao, recorrente = null }) {
  const which = tipo === 'entrada' ? 'ent' : 'sai';
  await page.locator(`#open-${which}`).click();
  await page.locator(`#ov-${which}`).waitFor({ state: 'visible' });
  await page.locator(`#${which}-val`).fill(String(valor));
  await page.locator(`#${which}-desc`).fill(descricao);
  if (recorrente) {
    await page.locator(`#tw-${which}`).click();
    if (recorrente.tipo === 'meses') {
      await page.locator(`#rec-opt-meses-${which}`).click();
      const atual = () => page.locator(`#meses-val-${which}`).innerText();
      let guarda = 0;
      while ((await atual()).trim() !== String(recorrente.meses) && guarda < 30) {
        const n = parseInt((await atual()).trim(), 10);
        await page.locator(`#meses-wrap-${which} .step-btn`).nth(n < recorrente.meses ? 1 : 0).click();
        guarda += 1;
      }
    }
  }
  const salvar = page.locator(`#save-${which}`);
  await salvar.waitFor({ state: 'visible' });
  await salvar.click();
  await page.locator(`#ov-${which}`).waitFor({ state: 'hidden' });
}

/** Lê o localStorage do app (fonte síncrona da verdade no cliente). */
export async function lerChave(page, chave) {
  return page.evaluate((k) => {
    const v = localStorage.getItem(k);
    try { return v === null ? null : JSON.parse(v); } catch (e) { return v; }
  }, chave);
}

export async function escreverChave(page, chave, valor) {
  await page.evaluate(([k, v]) => localStorage.setItem(k, v),
    [chave, typeof valor === 'string' ? valor : JSON.stringify(valor)]);
}

/** Navega para um mês específico usando as setas do topo. */
export async function irParaMes(page, { ano, mes }) {
  const alvo = ano * 12 + mes;
  for (let i = 0; i < 60; i++) {
    const atual = await page.evaluate(() => {
      const t = document.getElementById('period-label').textContent.trim();
      const M = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
      const [nome, ano] = t.split(' ');
      return parseInt(ano, 10) * 12 + M.indexOf(nome);
    });
    if (atual === alvo) return;
    await page.locator(atual < alvo ? '#next' : '#prev').click();
  }
  throw new Error('não cheguei no mês ' + ano + '/' + mes);
}

export async function fecharApp() {
  if (app) { await deleteApp(app); app = undefined; }
}
