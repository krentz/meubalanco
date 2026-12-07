// Diagnóstico: questionário, resumo, PDF, status e área administrativa.
import { test, expect } from '@playwright/test';
import {
  criarUsuario, entrarNoApp, emailUnico, SENHA, auth, concederAcesso,
  EMAIL_ADMIN, fecharApp,
} from './helpers.js';
import { PRODUTOS } from '../../js/config.js';

test.afterAll(fecharApp);

async function abrirDiagnostico(page) {
  await page.locator('#nav-diagnostico').click();
  await expect(page.locator('#view-diagnostico')).toBeVisible();
}

const RESPOSTAS = {
  rendaLiquida: '6000', rendaVariavel: '0', rendaConjuge: '0',
  custoFixo: '3000', custoVariavel: '900', dependentes: '1',
  reservaAtual: '1500', aporteMensal: '400',
  objetivoPrincipal: 'Quitar o cartão em 12 meses',
  prazoObjetivo: '12',
  maiorDificuldade: 'Gasto sem perceber no cartão',
  jaTentou: 'Planilha, mas abandonei',
};

async function preencher(page, respostas = RESPOSTAS) {
  for (const [campo, valor] of Object.entries(respostas)) {
    const inp = page.locator(`#d-${campo}`);
    await inp.fill(String(valor));
    await inp.blur();
  }
}

async function adicionarDivida(page, { nome, saldo, juros, parcela }) {
  await page.locator('#diag-add-divida').click();
  const item = page.locator('#diag-dividas .divida-item').last();
  await item.locator('.dd-nome').fill(nome);
  await item.locator('.dd-saldo').fill(String(saldo));
  await item.locator('.dd-juros').fill(String(juros));
  await item.locator('.dd-parcela').fill(String(parcela));
  await item.locator('.dd-parcela').blur();
}

test.describe('acesso ao Diagnóstico', () => {
  // Segue o js/config.js: à venda → a aba vira convite; fora da vitrine
  // (`ativo: false`) → a aba nem aparece para quem não comprou.
  test('quem não comprou vê o convite, ou nem vê a aba se está fora da vitrine', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    if (PRODUTOS.diagnostico.ativo === false) {
      await expect(page.locator('#nav-diagnostico')).toBeHidden();
      // A aba do Método segue a mesma regra de vitrine.
      if (PRODUTOS.metodo.ativo === false) await expect(page.locator('#nav-metodo')).toBeHidden();
      else await expect(page.locator('#nav-metodo')).toBeVisible();
    } else {
      await abrirDiagnostico(page);
      await expect(page.locator('#view-diagnostico .venda')).toBeVisible();
    }
    await expect(page.locator('#diag-form')).toHaveCount(0);
  });

  test('quem comprou vê a aba, mesmo com o Diagnóstico fora da vitrine', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico', 'diagnostico'] });
    await entrarNoApp(page, email);
    await expect(page.locator('#nav-diagnostico')).toBeVisible();
  });

  test('quem comprou vê o questionário', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await expect(page.locator('#diag-form')).toBeVisible();
    for (const secao of ['Renda', 'Custos', 'Reserva', 'Objetivos', 'Dívidas']) {
      await expect(page.locator('.caixa-rot', { hasText: secao }).first()).toBeVisible();
    }
  });
});

test.describe('questionário', () => {
  test('começa em 0% e bloqueia o envio', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await expect(page.locator('#diag-enviar')).toBeDisabled();
    await expect(page.locator('#diag-pdf')).toBeDisabled();
    await expect(page.locator('#view-diagnostico')).toContainText('0%');
  });

  test('preencher tudo libera o envio e mostra o retrato', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await preencher(page);

    await expect(page.locator('#diag-enviar')).toBeEnabled();
    const resumo = page.locator('#diag-resumo');
    await expect(resumo).toContainText('R$ 6.000,00');   // renda
    await expect(resumo).toContainText('R$ 3.900,00');   // custo total
    await expect(resumo).toContainText('R$ 9.000,00');   // meta de reserva
  });

  test('as respostas sobrevivem a recarregar', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await preencher(page);

    await page.reload();
    await page.locator('#nav-diagnostico').click();
    await expect(page.locator('#d-rendaLiquida')).toHaveValue('6000');
    await expect(page.locator('#d-objetivoPrincipal')).toHaveValue('Quitar o cartão em 12 meses');
  });

  test('dívidas entram na conta e o plano aparece', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await preencher(page);
    await adicionarDivida(page, { nome: 'Cartão', saldo: 4000, juros: 12, parcela: 300 });

    const resumo = page.locator('#diag-resumo');
    await expect(resumo).toContainText('Dívida total');
    await expect(resumo).toContainText('R$ 4.000,00');
    await expect(resumo).toContainText('Parcelas de dívida');
  });

  test('aponta os pontos de atenção graves', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await preencher(page, { ...RESPOSTAS, reservaAtual: '0' });
    await adicionarDivida(page, { nome: 'Rotativo', saldo: 9000, juros: 14, parcela: 400 });

    const resumo = page.locator('#diag-resumo');
    await expect(resumo).toContainText('Pontos de atenção');
    await expect(resumo).toContainText('Dívida de juro muito alto');
    await expect(resumo).toContainText('Sem reserva de emergência');
  });

  test('dá para remover uma dívida', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await preencher(page);
    await adicionarDivida(page, { nome: 'Cartão', saldo: 4000, juros: 12, parcela: 300 });
    await expect(page.locator('#diag-dividas .divida-item')).toHaveCount(1);

    await page.locator('[data-remover="0"]').click();
    await expect(page.locator('#diag-dividas .divida-item')).toHaveCount(0);
  });

  test('NÃO mostra passo de agendamento, porque não está configurado', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await preencher(page);
    await page.locator('#diag-enviar').click();
    await expect(page.locator('#view-diagnostico')).not.toContainText('Agendar a conversa');
  });
});

test.describe('envio e status', () => {
  test('enviar muda o status para em análise', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await expect(page.locator('.status-selo')).toContainText('Em preenchimento');

    await preencher(page);
    await page.locator('#diag-enviar').click();
    await expect(page.locator('.status-selo')).toContainText('em análise');
    await expect(page.locator('#view-diagnostico')).toContainText('Recebemos suas respostas');
  });

  test('o status sobrevive a recarregar', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await preencher(page);
    await page.locator('#diag-enviar').click();
    await expect(page.locator('.status-selo')).toContainText('em análise');

    await page.reload();
    await page.locator('#nav-diagnostico').click();
    await expect(page.locator('.status-selo')).toContainText('em análise');
  });

  test('o questionário vai para a nuvem', async ({ page, browser }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await preencher(page);
    await page.locator('#diag-enviar').click();
    await page.waitForTimeout(1200);

    const outro = await browser.newContext();
    const page2 = await outro.newPage();
    await entrarNoApp(page2, email);
    await page2.locator('#nav-diagnostico').click();
    await expect(page2.locator('#d-rendaLiquida')).toHaveValue('6000');
    await expect(page2.locator('.status-selo')).toContainText('em análise');
    await outro.close();
  });
});

test.describe('PDF do diagnóstico', () => {
  test('monta o documento com as seções que o especialista precisa', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await abrirDiagnostico(page);
    await preencher(page);
    await adicionarDivida(page, { nome: 'Cartão', saldo: 4000, juros: 12, parcela: 300 });

    // window.print abre diálogo nativo; substituímos para inspecionar o HTML.
    await page.evaluate(() => {
      window.__htmlImpresso = null;
      window.print = () => { window.__htmlImpresso = document.getElementById('print-area').innerHTML; };
    });
    await page.locator('#diag-pdf').click();
    await page.waitForFunction(() => window.__htmlImpresso !== null);

    const html = await page.evaluate(() => window.__htmlImpresso);
    for (const secao of ['Diagnóstico financeiro', 'Situação em números', 'Renda e custos',
      'Dívidas', 'Simulação de quitação', 'Reserva de emergência', 'O que a pessoa disse']) {
      expect(html).toContain(secao);
    }
    expect(html).toContain('R$ 6.000,00');
    expect(html).toContain('Quitar o cartão em 12 meses');
    expect(html).toContain(email);
    expect(html).toContain('CVM');
  });
});

test.describe('área administrativa', () => {
  test('quem não é admin é barrado', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, email);
    await page.goto('/admin/?emu=1');
    await expect(page.locator('#admin-negado')).toBeVisible();
    await expect(page.locator('#admin-conteudo')).toBeHidden();
  });

  test('visitante sem login é barrado', async ({ page }) => {
    await page.goto('/admin/?emu=1');
    await expect(page.locator('#admin-negado')).toBeVisible();
  });

  test('o admin vê os diagnósticos e consegue baixar o PDF', async ({ page, browser }) => {
    // Cliente preenche e envia.
    const cliente = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, cliente.email);
    await abrirDiagnostico(page);
    await preencher(page);
    await adicionarDivida(page, { nome: 'Cartão', saldo: 9000, juros: 14, parcela: 400 });
    await page.locator('#diag-enviar').click();
    await expect(page.locator('.status-selo')).toContainText('em análise');
    await page.waitForTimeout(1200);

    // Admin entra.
    await auth().createUser({ email: EMAIL_ADMIN, password: SENHA, emailVerified: true })
      .catch(() => {}); // pode já existir de outro teste
    const ctxAdmin = await browser.newContext();
    const pa = await ctxAdmin.newPage();
    await entrarNoApp(pa, EMAIL_ADMIN);
    await pa.goto('/admin/?emu=1');

    await expect(pa.locator('#admin-conteudo')).toBeVisible();
    const cartao = pa.locator('.diag', { hasText: cliente.email });
    await expect(cartao).toBeVisible();
    await expect(cartao).toContainText('R$ 6.000,00');
    await expect(cartao).toContainText('Dívida de juro muito alto');

    // PDF
    await pa.evaluate(() => {
      window.__htmlImpresso = null;
      window.print = () => { window.__htmlImpresso = document.getElementById('print-area').innerHTML; };
    });
    await cartao.locator('[data-pdf]').click();
    await pa.waitForFunction(() => window.__htmlImpresso !== null);
    const html = await pa.evaluate(() => window.__htmlImpresso);
    expect(html).toContain('Diagnóstico financeiro');
    expect(html).toContain(cliente.email);

    await ctxAdmin.close();
  });

  test('o admin marca como concluído e o cliente vê a mudança', async ({ page, browser }) => {
    const cliente = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, cliente.email);
    await abrirDiagnostico(page);
    await preencher(page);
    await page.locator('#diag-enviar').click();
    await page.waitForTimeout(1200);

    await auth().createUser({ email: EMAIL_ADMIN, password: SENHA, emailVerified: true }).catch(() => {});
    const ctxAdmin = await browser.newContext();
    const pa = await ctxAdmin.newPage();
    await entrarNoApp(pa, EMAIL_ADMIN);
    await pa.goto('/admin/?emu=1');

    const cartao = pa.locator('.diag', { hasText: cliente.email });
    await cartao.locator('[data-concluir]').click();
    await expect(cartao.locator('.selo')).toContainText('Concluído');
    await ctxAdmin.close();

    // Cliente recarrega e vê o status novo.
    const outro = await browser.newContext();
    const pc = await outro.newPage();
    await entrarNoApp(pc, cliente.email);
    await pc.locator('#nav-diagnostico').click();
    await expect(pc.locator('.status-selo')).toContainText('Concluído');
    await outro.close();
  });

  test('o filtro separa o que está em análise', async ({ page, browser }) => {
    const cliente = await criarUsuario({ acessos: ['diagnostico'] });
    await entrarNoApp(page, cliente.email);
    await abrirDiagnostico(page);
    await preencher(page);
    await page.locator('#diag-enviar').click();
    await page.waitForTimeout(1200);

    await auth().createUser({ email: EMAIL_ADMIN, password: SENHA, emailVerified: true }).catch(() => {});
    const ctxAdmin = await browser.newContext();
    const pa = await ctxAdmin.newPage();
    await entrarNoApp(pa, EMAIL_ADMIN);
    await pa.goto('/admin/?emu=1');

    await pa.locator('.filtro[data-filtro="enviado"]').click();
    await expect(pa.locator('.diag', { hasText: cliente.email })).toBeVisible();

    await pa.locator('.filtro[data-filtro="concluido"]').click();
    await expect(pa.locator('.diag', { hasText: cliente.email })).toHaveCount(0);
    await ctxAdmin.close();
  });
});
