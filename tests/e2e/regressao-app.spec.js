// Regressão do app que JÁ EXISTE. Esta suíte não testa nada novo: ela existe
// para provar que login, lançamentos, recorrentes, exportação, importação de
// backup e o funcionamento offline continuam iguais depois das mudanças.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import {
  criarUsuario, entrarNoApp, login, lancar, lerChave, escreverChave,
  irParaMes, emailUnico, SENHA, fecharApp,
} from './helpers.js';

test.afterAll(fecharApp);

const chaveDoMesAtual = () => {
  const d = new Date();
  return `mb_${d.getFullYear()}_${d.getMonth()}`;
};

test.describe('login', () => {
  test('quem tem acesso liberado entra no app', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await expect(page.locator('#auth-user')).toBeVisible();
    await expect(page.locator('.auth-user-name')).toContainText(email);
  });

  test('quem está autenticado mas sem compra vê a tela de acesso pendente', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: [] });
    await login(page, email);
    await expect(page.locator('#access-overlay')).toBeVisible();
    await expect(page.locator('#access-title')).toHaveText('Acesso pendente');
    await expect(page.locator('#btn-access-buy')).toBeVisible();
    // O app em si não pode estar acessível.
    await expect(page.locator('#auth-user')).toBeHidden();
  });

  test('conta de e-mail/senha não verificada é barrada', async ({ page }) => {
    const { email } = await criarUsuario({ verificado: false });
    await login(page, email);
    await expect(page.locator('#access-overlay')).toBeVisible();
    await expect(page.locator('#access-title')).toHaveText('Confirme seu e-mail');
  });

  test('senha errada mostra mensagem amigável, não código do Firebase', async ({ page }) => {
    const { email } = await criarUsuario();
    await page.goto('/?emu=1');
    await page.locator('#email-input').fill(email);
    await page.locator('#pass-input').fill('senha-errada-999');
    await page.locator('#btn-email').click();
    await expect(page.locator('#auth-err')).toContainText('E-mail ou senha incorretos');
  });

  test('cria conta nova e cai na tela de confirmar e-mail', async ({ page }) => {
    const email = emailUnico('novo');
    await page.goto('/?emu=1');
    await page.locator('#link-toggle').click();
    await expect(page.locator('#btn-email')).toHaveText('Criar conta');
    await page.locator('#email-input').fill(email);
    await page.locator('#pass-input').fill(SENHA);
    await page.locator('#btn-email').click();
    await expect(page.locator('#access-overlay')).toBeVisible();
  });

  test('sair volta para a tela de login', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await page.locator('#btn-logout').click();
    await expect(page.locator('#auth-overlay')).toBeVisible();
  });
});

test.describe('lançamentos', () => {
  test('adiciona entrada e saída e calcula saldo e renda comprometida', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);

    await lancar(page, { tipo: 'entrada', valor: 5000, descricao: 'Salário' });
    await lancar(page, { tipo: 'saida', valor: 2000, descricao: 'Aluguel' });

    await expect(page.locator('#tot-ent')).toHaveText('R$ 5.000,00');
    await expect(page.locator('#tot-sai')).toHaveText('R$ 2.000,00');
    await expect(page.locator('#saldo')).toHaveText('R$ 3.000,00');
    await expect(page.locator('#bar-pct')).toHaveText('40%');
    await expect(page.locator('.lanc-item')).toHaveCount(2);
  });

  test('saldo negativo aparece com sinal e a barra trava em 100%', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'entrada', valor: 1000, descricao: 'Salário' });
    await lancar(page, { tipo: 'saida', valor: 1500, descricao: 'Cartão' });
    await expect(page.locator('#saldo')).toHaveText('- R$ 500,00');
    await expect(page.locator('#bar-pct')).toHaveText('100%');
  });

  test('o botão de salvar fica travado até ter valor e descrição', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await page.locator('#open-sai').click();
    await expect(page.locator('#save-sai')).toBeDisabled();
    await page.locator('#sai-val').fill('100');
    await expect(page.locator('#save-sai')).toBeDisabled();
    await page.locator('#sai-desc').fill('Mercado');
    await expect(page.locator('#save-sai')).toBeEnabled();
  });

  test('o chip de sugestão preenche a descrição', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await page.locator('#open-sai').click();
    await page.locator('#chips-sai .chip', { hasText: 'Alimentação' }).click();
    await expect(page.locator('#sai-desc')).toHaveValue('Alimentação');
  });

  test('edita um lançamento existente', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'saida', valor: 100, descricao: 'Luz' });
    await page.locator('.lanc-item .btn-edit').first().click();
    await expect(page.locator('#sai-title')).toContainText('Editar saída');
    await page.locator('#sai-val').fill('180');
    await page.locator('#save-sai').click();
    await expect(page.locator('#tot-sai')).toHaveText('R$ 180,00');
  });

  test('apaga um lançamento', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'saida', valor: 100, descricao: 'Luz' });
    await lancar(page, { tipo: 'saida', valor: 50, descricao: 'Água' });
    await expect(page.locator('.lanc-item')).toHaveCount(2);
    await page.locator('.lanc-item', { hasText: 'Luz' }).locator('.btn-del').click();
    await expect(page.locator('.lanc-item')).toHaveCount(1);
    await expect(page.locator('#tot-sai')).toHaveText('R$ 50,00');
  });

  test('a lista some e aparece o estado vazio quando não há nada no mês', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await expect(page.locator('.empty')).toContainText('Nenhum lançamento ainda');
    await expect(page.locator('#bar-wrap')).toBeHidden();
  });
});

test.describe('recorrentes', () => {
  test('recorrente fixa aparece no mês seguinte com a badge mensal', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'saida', valor: 55.9, descricao: 'Netflix', recorrente: { tipo: 'fixa' } });
    await expect(page.locator('.lanc-item', { hasText: 'Netflix' }).locator('.badge-rec-red')).toContainText('mensal');

    await page.locator('#next').click();
    await expect(page.locator('.lanc-item', { hasText: 'Netflix' })).toBeVisible();
    await expect(page.locator('#tot-sai')).toHaveText('R$ 55,90');

    // E não deve vazar para o passado.
    await page.locator('#prev').click();
    await page.locator('#prev').click();
    await expect(page.locator('.lanc-item', { hasText: 'Netflix' })).toHaveCount(0);
  });

  test('recorrente por N meses conta de trás para frente e expira', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'saida', valor: 200, descricao: 'Curso', recorrente: { tipo: 'meses', meses: 3 } });

    const badge = () => page.locator('.lanc-item', { hasText: 'Curso' }).locator('.badge-rec-red');
    await expect(badge()).toContainText('3m');
    await page.locator('#next').click();
    await expect(badge()).toContainText('2m');
    await page.locator('#next').click();
    await expect(badge()).toContainText('1m');
    // 4º mês: expirou, não deve mais ser injetado.
    await page.locator('#next').click();
    await expect(page.locator('.lanc-item', { hasText: 'Curso' })).toHaveCount(0);
  });

  test('editar a recorrente propaga o novo valor para os meses futuros', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'saida', valor: 100, descricao: 'Academia', recorrente: { tipo: 'fixa' } });
    // materializa o mês seguinte e volta
    await page.locator('#next').click();
    await expect(page.locator('.lanc-item', { hasText: 'Academia' })).toBeVisible();
    await page.locator('#prev').click();

    await page.locator('.lanc-item', { hasText: 'Academia' }).locator('.btn-edit').click();
    await page.locator('#sai-val').fill('150');
    await page.locator('#save-sai').click();
    await expect(page.locator('#tot-sai')).toHaveText('R$ 150,00');

    await page.locator('#next').click();
    await expect(page.locator('#tot-sai')).toHaveText('R$ 150,00');
  });

  test('apagar a recorrente limpa o futuro e mantém o passado sem badge', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    const hoje = new Date();
    const mesAnterior = hoje.getMonth() === 0
      ? { ano: hoje.getFullYear() - 1, mes: 11 }
      : { ano: hoje.getFullYear(), mes: hoje.getMonth() - 1 };

    // Simula histórico: um mês passado já com o lançamento recorrente materializado.
    await lancar(page, { tipo: 'saida', valor: 80, descricao: 'Spotify', recorrente: { tipo: 'fixa' } });
    const rid = (await lerChave(page, 'mb_recorrentes'))[0].id;
    await escreverChave(page, `mb_${mesAnterior.ano}_${mesAnterior.mes}`,
      [{ tipo: 's', descricao: 'Spotify', valor: 80, categoria: 'Spotify', recorrente_id: rid }]);

    await page.locator('.lanc-item', { hasText: 'Spotify' }).locator('.btn-del').click();
    await expect(page.locator('.lanc-item', { hasText: 'Spotify' })).toHaveCount(0);

    // Mês seguinte: não volta a ser injetado (o template foi removido).
    await page.locator('#next').click();
    await expect(page.locator('.lanc-item', { hasText: 'Spotify' })).toHaveCount(0);

    // Mês passado: o lançamento continua lá, mas sem a badge de recorrente.
    await irParaMes(page, mesAnterior);
    const item = page.locator('.lanc-item', { hasText: 'Spotify' });
    await expect(item).toBeVisible();
    await expect(item.locator('.badge-rec-red')).toHaveCount(0);
  });
});

test.describe('exportar e importar', () => {
  test('exporta backup JSON com os lançamentos do mês', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'entrada', valor: 3000, descricao: 'Salário' });

    await page.locator('#open-exp').click();
    const download = page.waitForEvent('download');
    await page.locator('#exp-json').click();
    const arquivo = await download;
    expect(arquivo.suggestedFilename()).toMatch(/^meubalanco_\d{4}_\d{2}\.json$/);

    const conteudo = JSON.parse(fs.readFileSync(await arquivo.path(), 'utf8'));
    expect(conteudo.lancamentos).toHaveLength(1);
    expect(conteudo.lancamentos[0]).toMatchObject({ tipo: 'e', descricao: 'Salário', valor: 3000 });
    expect(conteudo).toHaveProperty('periodo');
  });

  test('exporta planilha Excel', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'saida', valor: 42, descricao: 'Mercado' });
    await page.locator('#open-exp').click();
    const download = page.waitForEvent('download');
    await page.locator('#exp-xlsx').click();
    const arquivo = await download;
    expect(arquivo.suggestedFilename()).toMatch(/\.xlsx$/);
    expect(fs.statSync(await arquivo.path()).size).toBeGreaterThan(1000);
  });

  test('importa backup JSON, inclusive no formato legado t/d/v/c', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);

    await page.locator('#open-exp').click();
    page.once('dialog', d => d.accept()); // alert de "importado com sucesso"
    await page.locator('#import-input').setInputFiles({
      name: 'backup-legado.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({
        periodo: 'Teste', lancamentos: [
          { t: 'e', d: 'Salário antigo', v: '4000', c: 'Salário' },
          { t: 's', d: 'Aluguel antigo', v: '1200', c: 'Casa' },
        ],
      })),
    });

    await expect(page.locator('#tot-ent')).toHaveText('R$ 4.000,00');
    await expect(page.locator('#tot-sai')).toHaveText('R$ 1.200,00');
    // E o que ficou gravado já está no formato novo.
    const salvo = await lerChave(page, chaveDoMesAtual());
    expect(salvo[0]).toMatchObject({ tipo: 'e', descricao: 'Salário antigo', valor: 4000 });
  });

  test('arquivo inválido é recusado com aviso, sem apagar nada', async ({ page }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'entrada', valor: 1000, descricao: 'Salário' });

    await page.locator('#open-exp').click();
    const aviso = new Promise(r => page.once('dialog', d => { r(d.message()); d.accept(); }));
    await page.locator('#import-input').setInputFiles({
      name: 'lixo.json', mimeType: 'application/json', buffer: Buffer.from('isso não é json'),
    });
    expect(await aviso).toContain('Arquivo inválido');
    await page.locator('#cancel-exp').click();
    await expect(page.locator('#tot-ent')).toHaveText('R$ 1.000,00');
  });
});

test.describe('sincronização com a nuvem', () => {
  test('os lançamentos sobem para o Firestore e voltam em outro dispositivo', async ({ page, browser }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'entrada', valor: 7777, descricao: 'Freela' });

    // "Outro dispositivo": contexto novo, localStorage vazio, mesmo usuário.
    const outro = await browser.newContext();
    const page2 = await outro.newPage();
    await entrarNoApp(page2, email);
    await expect(page2.locator('#tot-ent')).toHaveText('R$ 7.777,00');
    await outro.close();
  });

  test('dados locais de antes do login são preservados e enviados à nuvem', async ({ page }) => {
    const { email } = await criarUsuario();
    // Visita sem logar e semeia dados locais (cenário de quem usava o app antes
    // de existir conta).
    await page.goto('/?emu=1');
    await escreverChave(page, chaveDoMesAtual(),
      [{ tipo: 'e', descricao: 'Dado antigo', valor: 1234, categoria: 'Dado antigo' }]);
    await entrarNoApp(page, email);
    await expect(page.locator('#tot-ent')).toHaveText('R$ 1.234,00');
  });

  test('trocar de usuário no mesmo aparelho não mistura os dados', async ({ page }) => {
    const a = await criarUsuario();
    const b = await criarUsuario();
    await entrarNoApp(page, a.email);
    await lancar(page, { tipo: 'entrada', valor: 1111, descricao: 'Do usuário A' });
    await page.locator('#btn-logout').click();
    await expect(page.locator('#auth-overlay')).toBeVisible();

    await entrarNoApp(page, b.email);
    await expect(page.locator('.lanc-item', { hasText: 'Do usuário A' })).toHaveCount(0);
    await expect(page.locator('.empty')).toBeVisible();
  });
});

test.describe('offline', () => {
  test('o app abre e continua utilizável sem rede', async ({ page, context }) => {
    const { email } = await criarUsuario();
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'entrada', valor: 2500, descricao: 'Salário' });
    // Garante que o service worker assumiu o controle antes de cortar a rede.
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => {
      const el = document.getElementById('period-label');
      return el && el.textContent.trim() !== '—';
    });
    await expect(page.locator('#tot-ent')).toHaveText('R$ 2.500,00');

    // E ainda dá para lançar offline.
    await lancar(page, { tipo: 'saida', valor: 300, descricao: 'Mercado offline' });
    await expect(page.locator('#tot-sai')).toHaveText('R$ 300,00');

    // Ao voltar a rede, o que foi feito offline sincroniza.
    await context.setOffline(false);
    await page.waitForTimeout(1500);
    const outro = await page.context().browser().newContext();
    const page2 = await outro.newPage();
    await entrarNoApp(page2, email);
    await expect(page2.locator('.lanc-item', { hasText: 'Mercado offline' })).toBeVisible();
    await outro.close();
  });
});
