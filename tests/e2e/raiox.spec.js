// Raio-X da Fatura, a página pública.
// Cobre: análise sem login (prévia), relatório completo com acesso, card de
// compartilhamento, mapeamento manual e a promessa de privacidade.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { criarUsuario, entrarNoApp, fecharApp } from './helpers.js';

test.afterAll(fecharApp);

const fixture = (nome) =>
  fs.readFileSync(path.join(import.meta.dirname, '../fixtures/bancos', nome), 'utf8');

const arquivo = (nome) => ({
  name: nome,
  mimeType: nome.endsWith('.ofx') ? 'application/x-ofx' : 'text/csv',
  buffer: Buffer.from(fixture(nome)),
});

async function enviar(page, nome) {
  await page.goto('/raio-x/?emu=1');
  await page.locator('#arquivo').setInputFiles(arquivo(nome));
  await page.locator('#etapa-resultado').waitFor({ state: 'visible' });
}

test.describe('prévia sem login', () => {
  test('abre sem pedir login nenhum', async ({ page }) => {
    await page.goto('/raio-x/?emu=1');
    await expect(page.locator('#etapa-envio h1')).toContainText('Descubra em 2 minutos');
    await expect(page.locator('#auth-overlay')).toHaveCount(0);
  });

  test('deixa a promessa de privacidade bem visível', async ({ page }) => {
    await page.goto('/raio-x/?emu=1');
    const selo = page.locator('.selo-privacidade');
    await expect(selo).toBeVisible();
    await expect(selo).toContainText('não sai do seu aparelho');
    await expect(selo).toContainText('nunca vemos seus lançamentos');
  });

  test('lista os bancos suportados', async ({ page }) => {
    await page.goto('/raio-x/?emu=1');
    for (const b of ['Nubank', 'Inter', 'Itaú']) {
      await expect(page.locator('.chip-banco', { hasText: b })).toBeVisible();
    }
  });

  test('analisa a fatura e mostra os totais', async ({ page }) => {
    await enviar(page, 'nubank-cartao-3meses.csv');
    await expect(page.locator('#res-titulo')).toContainText('Encontramos dinheiro vazando');
    await expect(page.locator('#res-anual')).toContainText('R$');
    await expect(page.locator('#res-numeros .num')).toHaveCount(3);
    await expect(page.locator('#res-numeros')).toContainText('Assinaturas');
    await expect(page.locator('#res-numeros')).toContainText('Parcelas a vencer');
    await expect(page.locator('#res-numeros')).toContainText('Juros e tarifas');
  });

  test('sem acesso, o relatório detalhado fica trancado', async ({ page }) => {
    await enviar(page, 'nubank-cartao-3meses.csv');
    await expect(page.locator('#res-tranca')).toBeVisible();
    await expect(page.locator('#res-completo')).toBeHidden();
    await expect(page.locator('.trancado-capa')).toContainText('itens detalhados');
  });

  test('a prévia não mostra nome de estabelecimento nenhum', async ({ page }) => {
    await enviar(page, 'nubank-cartao-3meses.csv');
    // O texto visível da seção de resultado não pode conter os estabelecimentos.
    const visivel = await page.locator('#etapa-resultado').innerText();
    for (const nome of ['Netflix', 'Spotify', 'Smart Fit', 'Supermercado', 'Padaria', 'Sofa']) {
      expect(visivel).not.toContain(nome);
    }
  });

  test('avisa quando o arquivo tem um mês só, em vez de prometer precisão', async ({ page }) => {
    await enviar(page, 'nubank-cartao.csv');
    await expect(page.locator('#box-aviso-meses')).toBeVisible();
    await expect(page.locator('#txt-aviso-meses')).toContainText('um mês só');
  });

  test('com vários meses, não mostra esse aviso', async ({ page }) => {
    await enviar(page, 'nubank-cartao-3meses.csv');
    await expect(page.locator('#box-aviso-meses')).toBeHidden();
  });

  test('funciona com extrato OFX, não só CSV', async ({ page }) => {
    await enviar(page, 'inter-extrato.ofx');
    await expect(page.locator('#res-sub')).toContainText('Inter');
  });

  test('arquivo que não é extrato mostra erro claro e deixa tentar de novo', async ({ page }) => {
    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles({
      name: 'foto.csv', mimeType: 'text/csv', buffer: Buffer.from('isso aqui não é extrato de nada'),
    });
    await expect(page.locator('#box-erro')).toBeVisible();
    await expect(page.locator('#etapa-envio')).toBeVisible();
  });

  test('dá para analisar outro arquivo sem recarregar a página', async ({ page }) => {
    await enviar(page, 'nubank-cartao-3meses.csv');
    await page.locator('#btn-outro').click();
    await expect(page.locator('#etapa-envio')).toBeVisible();
    await page.locator('#arquivo').setInputFiles(arquivo('itau-extrato.csv'));
    await expect(page.locator('#etapa-resultado')).toBeVisible();
  });
});

test.describe('banco não reconhecido → mapeamento manual', () => {
  test('pede as três colunas e analisa depois de informadas', async ({ page }) => {
    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('banco-desconhecido.csv'));

    await expect(page.locator('#etapa-mapa')).toBeVisible();
    await expect(page.locator('#tabela-amostra th').first()).toContainText('Dt Mov');

    await page.locator('#col-data').selectOption({ label: 'Dt Mov' });
    await page.locator('#col-desc').selectOption({ label: 'Hist' });
    await page.locator('#col-valor').selectOption({ label: 'Mont' });
    await page.locator('#btn-mapa').click();

    await expect(page.locator('#etapa-resultado')).toBeVisible();
    await expect(page.locator('#res-sub')).toContainText('3 lançamentos');
  });

  test('mostra uma amostra do arquivo para a pessoa saber o que escolher', async ({ page }) => {
    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('banco-desconhecido.csv'));
    await expect(page.locator('#tabela-amostra tbody tr')).toHaveCount(3);
  });
});

test.describe('relatório completo com acesso', () => {
  test('quem comprou o Raio-X vê os itens com nome e valor', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['raio_x'] });
    await entrarNoApp(page, email);

    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('nubank-cartao-3meses.csv'));
    await page.locator('#etapa-resultado').waitFor({ state: 'visible' });

    await expect(page.locator('#res-completo')).toBeVisible();
    await expect(page.locator('#res-tranca')).toBeHidden();

    const texto = await page.locator('#res-completo').innerText();
    expect(texto).toContain('Netflix');
    expect(texto).toContain('Spotify');
    expect(texto).toContain('Sofa');
  });

  test('mostra as cinco seções do relatório', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['raio_x'] });
    await entrarNoApp(page, email);
    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('nubank-cartao-3meses.csv'));
    await page.locator('#res-completo').waitFor({ state: 'visible' });

    const texto = await page.locator('#res-completo').innerText();
    for (const titulo of ['Assinaturas e cobranças recorrentes', 'Compras parceladas',
      'Juros, IOF, encargos e tarifas', 'Para onde o dinheiro foi', 'Onde você mais gastou',
      'De onde sai o corte']) {
      expect(texto).toContain(titulo);
    }
  });

  test('distingue assinatura confirmada de provável', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['raio_x'] });
    await entrarNoApp(page, email);
    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('nubank-cartao-3meses.csv'));
    await page.locator('#res-completo').waitFor({ state: 'visible' });

    await expect(page.locator('#res-completo .selo-alta').first()).toContainText('confirmada');
    await expect(page.locator('#res-completo .selo-media').first()).toContainText('provável');
  });

  test('mostra quantas parcelas faltam e quanto ainda falta pagar', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['raio_x'] });
    await entrarNoApp(page, email);
    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('nubank-cartao-3meses.csv'));
    await page.locator('#res-completo').waitFor({ state: 'visible' });

    const secaoParcelas = page.locator('#res-completo section', { hasText: 'Compras parceladas' });
    const linha = secaoParcelas.locator('.linha', { hasText: 'Sofa' });
    await expect(linha).toContainText('parcela 3 de 10');
    await expect(linha).toContainText('faltam 7');
    await expect(linha).toContainText('R$ 1.329,30');
  });

  test('quem comprou só o app NÃO vê o relatório completo', async ({ page }) => {
    const { email } = await criarUsuario({ acessos: ['app_basico'] });
    await entrarNoApp(page, email);
    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('nubank-cartao-3meses.csv'));
    await page.locator('#etapa-resultado').waitFor({ state: 'visible' });
    await expect(page.locator('#res-tranca')).toBeVisible();
  });

  test('o botão de importar aparece só para quem tem o app', async ({ page }) => {
    const semApp = await criarUsuario({ acessos: ['raio_x'] });
    await entrarNoApp(page, semApp.email);
    await page.goto('/raio-x/?emu=1');
    await page.locator('#arquivo').setInputFiles(arquivo('nubank-cartao-3meses.csv'));
    await page.locator('#etapa-resultado').waitFor({ state: 'visible' });
    await expect(page.locator('#btn-importar')).toBeHidden();
  });
});

test.describe('card de compartilhamento', () => {
  test('é desenhado e dá para baixar como imagem', async ({ page }) => {
    await enviar(page, 'nubank-cartao-3meses.csv');
    const canvas = page.locator('#card-canvas');
    await expect(canvas).toBeVisible();

    // Confirma que algo foi realmente pintado (não um canvas em branco).
    const temPixel = await page.evaluate(() => {
      const cv = document.getElementById('card-canvas');
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) return true;
      return false;
    });
    expect(temPixel).toBe(true);

    const download = page.waitForEvent('download');
    await page.locator('#btn-baixar-card').click();
    const arq = await download;
    expect(arq.suggestedFilename()).toBe('meu-raio-x.png');
  });

  test('o texto do card não tem dado sensível', async ({ page }) => {
    await enviar(page, 'nubank-cartao-3meses.csv');
    const card = await page.evaluate(() => JSON.stringify(window.MB_RAIOX.relatorio.card));
    for (const proibido of ['Netflix', 'Spotify', 'Smart Fit', 'Supermercado', 'Padaria',
      'Sofa', 'Uber', 'Nubank', '2026-']) {
      expect(card).not.toContain(proibido);
    }
  });

  test('a seção explica que o card é anônimo', async ({ page }) => {
    await enviar(page, 'nubank-cartao-3meses.csv');
    await expect(page.locator('text=Sem nome de estabelecimento')).toBeVisible();
  });
});

test.describe('privacidade de verdade', () => {
  test('nenhuma requisição de rede carrega o conteúdo do arquivo', async ({ page }) => {
    const corpos = [];
    page.on('request', (req) => {
      const d = req.postData();
      if (d) corpos.push(d);
    });

    await enviar(page, 'nubank-cartao-3meses.csv');

    // Nada do conteúdo da fatura pode aparecer em corpo de requisição.
    const tudo = corpos.join('\n');
    for (const trecho of ['Netflix', 'Spotify', 'Supermercado Bom Preco', 'Sofa Loja Movel']) {
      expect(tudo).not.toContain(trecho);
    }
  });

  test('a análise funciona com a rede desligada', async ({ page, context }) => {
    // Esta é a prova que a própria página promete ao cliente.
    await page.goto('/raio-x/?emu=1');
    await page.waitForLoadState('networkidle');
    await context.setOffline(true);

    await page.locator('#arquivo').setInputFiles(arquivo('nubank-cartao-3meses.csv'));
    await expect(page.locator('#etapa-resultado')).toBeVisible();
    await expect(page.locator('#res-anual')).toContainText('R$');

    await context.setOffline(false);
  });

  test('o Pixel não carrega enquanto o ID não estiver configurado', async ({ page }) => {
    const pedidosFacebook = [];
    page.on('request', r => {
      if (/facebook|fbevents|connect\.facebook/i.test(r.url())) pedidosFacebook.push(r.url());
    });
    await enviar(page, 'nubank-cartao-3meses.csv');
    expect(pedidosFacebook).toEqual([]);
    expect(await page.evaluate(() => typeof window.fbq)).toBe('undefined');
  });
});
