// Importação de extrato dentro do app: prévia, duplicados, parcelas futuras.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { criarUsuario, entrarNoApp, lancar, lerChave, irParaMes, fecharApp } from './helpers.js';

test.afterAll(fecharApp);

const fixture = (nome) =>
  fs.readFileSync(path.join(import.meta.dirname, '../fixtures/bancos', nome), 'utf8');
const arquivo = (nome) => ({
  name: nome,
  mimeType: nome.endsWith('.ofx') ? 'application/x-ofx' : 'text/csv',
  buffer: Buffer.from(fixture(nome)),
});

async function abrirImportacao(page) {
  await page.locator('#nav-importar').click();
  await expect(page.locator('#ov-imp')).toBeVisible();
}

async function importar(page, nome, { parcelas = true } = {}) {
  await abrirImportacao(page);
  await page.locator('#imp-arquivo').setInputFiles(arquivo(nome));
  // A opção de parcelas só existe depois da prévia aparecer.
  await expect(page.locator('#imp-passo-previa')).toBeVisible();
  if (!parcelas) {
    await page.locator('#imp-parcelas').uncheck();
    // Desmarcar reprocessa o arquivo; espera o resumo ser remontado.
    await expect(page.locator('#imp-resumo')).not.toContainText('parcelas futuras');
  }
}

test.describe('importar extrato', () => {
  test('mostra a prévia antes de gravar qualquer coisa', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'nubank-conta.csv', { parcelas: false });

    await expect(page.locator('#imp-resumo')).toContainText('Nubank');
    await expect(page.locator('#imp-resumo')).toContainText('7 lançamentos novos');
    // Nada foi gravado ainda.
    expect(await lerChave(page, 'mb_2026_2')).toBeNull();
  });

  test('importa de verdade só ao confirmar', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'nubank-conta.csv', { parcelas: false });
    await page.locator('#imp-confirmar').click();
    await expect(page.locator('#ov-imp')).toBeHidden();

    const salvos = await lerChave(page, 'mb_2026_2');
    expect(salvos).toHaveLength(7);
    expect(salvos[0]).toMatchObject({ fonte: 'importacao' });
  });

  test('cancelar não grava nada', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'nubank-conta.csv', { parcelas: false });
    await page.locator('#imp-cancelar').click();
    await expect(page.locator('#ov-imp')).toBeHidden();
    expect(await lerChave(page, 'mb_2026_2')).toBeNull();
  });

  test('os valores aparecem no mês certo depois de importar', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'nubank-conta.csv', { parcelas: false });
    await page.locator('#imp-confirmar').click();

    await irParaMes(page, { ano: 2026, mes: 2 });
    // 5000 + 800 de entradas
    await expect(page.locator('#tot-ent')).toHaveText('R$ 5.800,00');
    await expect(page.locator('.lanc-item')).toHaveCount(7);
  });

  test('reimportar o mesmo arquivo não duplica', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'nubank-conta.csv', { parcelas: false });
    await page.locator('#imp-confirmar').click();
    await expect(page.locator('#ov-imp')).toBeHidden();

    await importar(page, 'nubank-conta.csv', { parcelas: false });
    await expect(page.locator('#imp-resumo')).toContainText('0 lançamentos novos');
    await expect(page.locator('#imp-resumo')).toContainText('7 já existiam');
    await expect(page.locator('#imp-confirmar')).toBeDisabled();
  });

  test('projeta as parcelas futuras nos meses seguintes', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'nubank-cartao.csv');

    await expect(page.locator('#imp-resumo')).toContainText('parcelas futuras projetadas');
    await page.locator('#imp-confirmar').click();

    // Abril deve ter a parcela 4/10 do Mercado Livre.
    await irParaMes(page, { ano: 2026, mes: 3 });
    await expect(page.locator('.lanc-item', { hasText: 'Mercado Livre 4/10' })).toBeVisible();
  });

  test('dá para desligar a projeção de parcelas', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'nubank-cartao.csv', { parcelas: false });
    await expect(page.locator('#imp-resumo')).not.toContainText('parcelas futuras');
    await page.locator('#imp-confirmar').click();

    await irParaMes(page, { ano: 2026, mes: 3 });
    await expect(page.locator('.lanc-item', { hasText: 'Mercado Livre' })).toHaveCount(0);
  });

  test('dá para escolher quais meses importar', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'nubank-cartao.csv');

    // Desmarca todos menos o primeiro mês.
    const checks = page.locator('.imp-chk');
    const total = await checks.count();
    for (let i = 1; i < total; i++) await checks.nth(i).uncheck();
    await page.locator('#imp-confirmar').click();

    expect(await lerChave(page, 'mb_2026_2')).not.toBeNull();
    expect(await lerChave(page, 'mb_2026_3')).toBeNull();
  });

  test('importa OFX', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'itau-extrato.ofx', { parcelas: false });
    await page.locator('#imp-confirmar').click();
    expect(await lerChave(page, 'mb_2026_2')).toHaveLength(7);
  });

  test('pede mapeamento manual para banco desconhecido e funciona depois', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await abrirImportacao(page);
    await page.locator('#imp-arquivo').setInputFiles(arquivo('banco-desconhecido.csv'));

    await expect(page.locator('#imp-passo-mapa')).toBeVisible();
    await page.locator('#imp-col-data').selectOption({ label: 'Dt Mov' });
    await page.locator('#imp-col-desc').selectOption({ label: 'Hist' });
    await page.locator('#imp-col-valor').selectOption({ label: 'Mont' });
    await page.locator('#imp-btn-mapa').click();

    await expect(page.locator('#imp-passo-previa')).toBeVisible();
    await page.locator('#imp-confirmar').click();
    expect(await lerChave(page, 'mb_2026_2')).toHaveLength(3);
  });

  test('arquivo inválido mostra erro sem fechar o modal', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await abrirImportacao(page);
    await page.locator('#imp-arquivo').setInputFiles({
      name: 'ruim.csv', mimeType: 'text/csv', buffer: Buffer.from('nada de útil aqui'),
    });
    await expect(page.locator('#imp-erro')).toBeVisible();
    await expect(page.locator('#ov-imp')).toBeVisible();
  });

  test('não mistura com o que já existe: soma, não substitui', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await irParaMes(page, { ano: 2026, mes: 2 });
    await lancar(page, { tipo: 'entrada', valor: 1234, descricao: 'Lançado à mão' });

    await importar(page, 'nubank-conta.csv', { parcelas: false });
    await page.locator('#imp-confirmar').click();

    await expect(page.locator('.lanc-item', { hasText: 'Lançado à mão' })).toBeVisible();
    await expect(page.locator('.lanc-item')).toHaveCount(8);
  });

  test('os lançamentos importados sincronizam com a nuvem', async ({ page, browser }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await importar(page, 'nubank-conta.csv', { parcelas: false });
    await page.locator('#imp-confirmar').click();
    await page.waitForTimeout(1200);

    const outro = await browser.newContext();
    const page2 = await outro.newPage();
    await entrarNoApp(page2, email);
    await irParaMes(page2, { ano: 2026, mes: 2 });
    await expect(page2.locator('.lanc-item')).toHaveCount(7);
    await outro.close();
  });
});

test.describe('importação vinda do Raio-X', () => {
  test('leva as transações do Raio-X para o app sem passar pela URL', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico', 'raio_x'] });
    await entrarNoApp(page, email);

    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('nubank-conta.csv'));
    await page.locator('#etapa-resultado').waitFor({ state: 'visible' });
    await expect(page.locator('#btn-importar')).toBeVisible();

    await page.locator('#btn-importar').click();
    await page.waitForURL(/\/(\?importar=1)?$/);
    await expect(page.locator('#ov-imp')).toBeVisible();
    await expect(page.locator('#imp-passo-previa')).toBeVisible();

    await page.locator('#imp-confirmar').click();
    expect(await lerChave(page, 'mb_2026_2')).toHaveLength(7);
  });

  test('a URL não carrega dado financeiro nenhum', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico', 'raio_x'] });
    await entrarNoApp(page, email);
    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('nubank-conta.csv'));
    await page.locator('#etapa-resultado').waitFor({ state: 'visible' });
    await page.locator('#btn-importar').click();
    await page.waitForURL(/\/(\?importar=1)?$/);

    const url = page.url();
    expect(url).not.toContain('NETFLIX');
    expect(url).not.toContain('5000');
    expect(url.length).toBeLessThan(120);
  });
});
