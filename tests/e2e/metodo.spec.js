// Método 30 dias: desbloqueio progressivo, progresso, cálculos e sincronização.
import { test, expect } from '@playwright/test';
import { criarUsuario, entrarNoApp, lancar, fecharApp } from './helpers.js';
import { PRODUTOS } from '../../js/config.js';

test.afterAll(fecharApp);

async function abrirMetodo(page) {
  await page.locator('#nav-metodo').click();
  await expect(page.locator('#view-metodo')).toBeVisible();
}

/** Conclui uma semana marcando todas as tarefas dela. */
async function concluirSemana(page, numero) {
  await page.locator(`[data-semana=\"${numero}\"]`).click();
  const tarefas = page.locator('#metodo-tarefas .tarefa');
  const total = await tarefas.count();
  for (let i = 0; i < total; i++) {
    const t = tarefas.nth(i);
    if (!(await t.locator('.tarefa-check.feita').count())) await t.click();
  }
  await expect(page.locator('#metodo-tarefas .tarefa-check.feita')).toHaveCount(total);
  await page.locator('#metodo-voltar').click();
}

test.describe('acesso ao Método', () => {
  test('quem não comprou vê o convite (ou nem vê a aba, fora da vitrine), nunca o conteúdo', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    if (PRODUTOS.metodo.ativo === false) {
      await expect(page.locator('#nav-metodo')).toBeHidden();
    } else {
      await abrirMetodo(page);
      await expect(page.locator('#view-metodo .venda')).toBeVisible();
      await expect(page.locator('#view-metodo')).toContainText('Método 30 dias');
    }
    await expect(page.locator('.semanas')).toHaveCount(0);
  });

  test('quem comprou vê as quatro semanas', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    await expect(page.locator('.semana')).toHaveCount(4);
    for (const nome of ['Mapear', 'Cortar', 'Reserva', 'Plano']) {
      await expect(page.locator('.semana', { hasText: nome })).toBeVisible();
    }
  });

  test('o conteúdo aparece marcado como rascunho', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    await expect(page.locator('.aviso-revisar').first()).toContainText('rascunho');
  });
});

test.describe('desbloqueio progressivo', () => {
  test('só a semana 1 começa liberada', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);

    await expect(page.locator('[data-semana=\"1\"]')).not.toHaveClass(/travada/);
    for (const n of [2, 3, 4]) {
      await expect(page.locator(`[data-semana=\"${n}\"]`)).toHaveClass(/travada/);
    }
    await expect(page.locator('[data-semana=\"2\"]')).toContainText('Conclua a semana 1');
  });

  test('semana travada é marcada como desabilitada e não abre ao clicar', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);

    const travada = page.locator('[data-semana="3"]');
    // Acessibilidade: leitor de tela e teclado precisam saber que está travada.
    await expect(travada).toHaveAttribute('aria-disabled', 'true');
    await expect(travada).toHaveAttribute('tabindex', '-1');

    // force: true porque o Playwright, corretamente, se recusa a clicar em algo
    // com aria-disabled. Mesmo forçando, a lição não pode abrir.
    await travada.click({ force: true });
    await expect(page.locator('.semana')).toHaveCount(4);
    await expect(page.locator('#metodo-tarefas')).toHaveCount(0);
  });

  test('concluir a semana 1 libera a 2, mas não a 3', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    await concluirSemana(page, 1);

    await expect(page.locator('[data-semana=\"1\"]')).toHaveClass(/concluida/);
    await expect(page.locator('[data-semana=\"2\"]')).not.toHaveClass(/travada/);
    await expect(page.locator('[data-semana=\"3\"]')).toHaveClass(/travada/);
  });

  test('a barra de progresso avança a cada tarefa', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    await expect(page.locator('.prog-pct')).toHaveText('0%');

    await page.locator('[data-semana=\"1\"]').click();
    await page.locator('#metodo-tarefas .tarefa').first().click();
    await page.locator('#metodo-voltar').click();

    await expect(page.locator('.prog-pct')).not.toHaveText('0%');
  });

  test('percorrer as quatro semanas mostra o fechamento', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    for (const n of [1, 2, 3, 4]) await concluirSemana(page, n);

    await expect(page.locator('.prog-pct')).toHaveText('100%');
    await expect(page.locator('#view-metodo')).toContainText('Você terminou as 4 semanas');
  });

  test('desmarcar uma tarefa trava a semana seguinte de novo', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    await concluirSemana(page, 1);
    await expect(page.locator('[data-semana=\"2\"]')).not.toHaveClass(/travada/);

    await page.locator('[data-semana=\"1\"]').click();
    await page.locator('#metodo-tarefas .tarefa').first().click();
    await page.locator('#metodo-voltar').click();
    await expect(page.locator('[data-semana=\"2\"]')).toHaveClass(/travada/);
  });
});

test.describe('resultados calculados com os dados da pessoa', () => {
  test('semana 1 mostra o retrato do mês a partir dos lançamentos', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'entrada', valor: 6000, descricao: 'Salário' });
    await lancar(page, { tipo: 'saida', valor: 1800, descricao: 'Aluguel', recorrente: { tipo: 'fixa' } });
    await lancar(page, { tipo: 'saida', valor: 700, descricao: 'Mercado' });

    await abrirMetodo(page);
    await page.locator('[data-semana=\"1\"]').click();
    const res = page.locator('#metodo-resultado');
    await expect(res).toContainText('R$ 6.000,00');
    await expect(res).toContainText('R$ 2.500,00'); // gasto total
    await expect(res).toContainText('R$ 3.500,00'); // sobra
  });

  test('sem lançamento nenhum, a semana 1 orienta em vez de mostrar zeros', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    await page.locator('[data-semana=\"1\"]').click();
    await expect(page.locator('#metodo-resultado')).toContainText('Ainda não há lançamentos');
  });

  test('semana 2 lista os recorrentes como candidatos a corte e soma o cortado', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await lancar(page, { tipo: 'saida', valor: 55.9, descricao: 'Netflix', recorrente: { tipo: 'fixa' } });
    await lancar(page, { tipo: 'saida', valor: 119.9, descricao: 'Academia', recorrente: { tipo: 'fixa' } });

    await abrirMetodo(page);
    await concluirSemana(page, 1);
    await page.locator('[data-semana=\"2\"]').click();

    const lista = page.locator('#cortes-lista');
    await expect(lista).toContainText('Netflix');
    await expect(lista).toContainText('Academia');

    await lista.locator('.tarefa', { hasText: 'Netflix' }).click();
    await expect(page.locator('#metodo-resultado')).toContainText('R$ 55,90');
    await expect(page.locator('#metodo-resultado')).toContainText('R$ 670,80'); // por ano
  });

  test('semana 3 calcula a meta de reserva e o prazo', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    await concluirSemana(page, 1);
    await concluirSemana(page, 2);
    await page.locator('[data-semana=\"3\"]').click();

    await page.locator('#res-custo').fill('3000');
    await page.locator('#res-custo').blur();
    await page.locator('#res-atual').fill('1500');
    await page.locator('#res-atual').blur();
    await page.locator('#res-aporte').fill('500');
    await page.locator('#res-aporte').blur();

    const res = page.locator('#metodo-resultado');
    await expect(res).toContainText('R$ 9.000,00');  // meta mínima (3 meses)
    await expect(res).toContainText('R$ 18.000,00'); // meta ideal (6 meses)
    await expect(res).toContainText('15 meses');     // (9000-1500)/500
  });

  test('semana 4 compara bola de neve e avalanche', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    for (const n of [1, 2, 3]) await concluirSemana(page, n);
    await page.locator('[data-semana=\"4\"]').click();

    await page.locator('#add-divida').click();
    const item = page.locator('[data-divida="0"]');
    await item.locator('.d-nome').fill('Cartão');
    await item.locator('.d-saldo').fill('5000');
    await item.locator('.d-juros').fill('12');
    await item.locator('.d-parcela').fill('300');
    await item.locator('.d-parcela').blur();

    await page.locator('#plano-aporte').fill('800');
    await page.locator('#plano-aporte').blur();

    const res = page.locator('#metodo-resultado');
    await expect(res).toContainText('Bola de neve');
    await expect(res).toContainText('Avalanche');
    await expect(res).toContainText('Ordem de ataque');
    await expect(res).toContainText('Cartão');
  });

  test('avisa quando a dívida não fecha com o valor informado', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    for (const n of [1, 2, 3]) await concluirSemana(page, n);
    await page.locator('[data-semana=\"4\"]').click();

    await page.locator('#add-divida').click();
    const item = page.locator('[data-divida="0"]');
    await item.locator('.d-nome').fill('Rotativo');
    await item.locator('.d-saldo').fill('20000');
    await item.locator('.d-juros').fill('15');
    await item.locator('.d-parcela').fill('200');
    await item.locator('.d-parcela').blur();

    await expect(page.locator('#metodo-resultado')).toContainText('não chega a ser quitada');
  });
});

test.describe('persistência do progresso', () => {
  test('o progresso sobrevive a recarregar a página', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    await concluirSemana(page, 1);

    await page.reload();
    await page.locator('#nav-metodo').click();
    await expect(page.locator('[data-semana=\"1\"]')).toHaveClass(/concluida/);
  });

  test('o progresso acompanha a pessoa em outro dispositivo', async ({ page, browser }) => {
    const { email } = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    await entrarNoApp(page, email);
    await abrirMetodo(page);
    await concluirSemana(page, 1);
    await page.waitForTimeout(1200);

    const outro = await browser.newContext();
    const page2 = await outro.newPage();
    await entrarNoApp(page2, email);
    await page2.locator('#nav-metodo').click();
    await expect(page2.locator('[data-semana=\"1\"]')).toHaveClass(/concluida/);
    await outro.close();
  });

  test('o progresso de um usuário não vaza para outro no mesmo aparelho', async ({ page }) => {
    const a = await criarUsuario({ acessos: ['metodo', 'app_basico'] });
    const b = await criarUsuario({ acessos: ['metodo', 'app_basico'] });

    await entrarNoApp(page, a.email);
    await abrirMetodo(page);
    await concluirSemana(page, 1);
    await page.locator('#btn-logout').click();
    await expect(page.locator('#auth-overlay')).toBeVisible();

    await entrarNoApp(page, b.email);
    await page.locator('#nav-metodo').click();
    await expect(page.locator('.prog-pct')).toHaveText('0%');
    await expect(page.locator('[data-semana=\"2\"]')).toHaveClass(/travada/);
  });
});
