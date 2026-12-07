// Webhook da Cakto contra o Firestore Emulator.
// Mesmo núcleo da Hotmart (aplicarEvento), outra porta de entrada: o segredo
// vem no corpo, o id de idempotência é o pedido, e a Cakto NÃO reenvia em erro
// — então o que não fecha precisa virar pendência.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { processarWebhookCakto, processarWebhook } from '../../functions/webhook-core.js';
import { classificarEventoCakto, identificarProdutoCakto, normalizarCakto } from '../../functions/cakto.js';

process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';

const SEGREDO = 'segredo-cakto-de-teste-123';
const PRODUTO_COMPLETO = '08d7ae3b-0e22-4ba9-9c34-85661afdca90';
const OFERTA_COMPLETO = '3fnmyy9';
let app, db;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-webhook' }, 'webhook-cakto-test');
  db = getFirestore(app);
});
afterAll(async () => { if (app) await deleteApp(app); });

beforeEach(async () => {
  for (const col of ['entitlements', 'webhook_eventos', 'webhook_transacoes', 'webhook_pendencias']) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
  }
});

/** Payload no formato da Cakto (pagamento único). */
function payload({
  evento = 'purchase_approved',
  email = 'comprador@exemplo.test',
  pedido = 'ped-' + Math.random().toString(36).slice(2),
  produtoId = PRODUTO_COMPLETO,
  ofertaId = OFERTA_COMPLETO,
  secret = SEGREDO,
  semSegredo = false,
  paidAt = '2026-12-10T10:00:00-03:00',
} = {}) {
  return {
    ...(semSegredo ? {} : { secret }),
    event: evento,
    data: {
      id: pedido,
      refId: 'REF' + pedido.slice(-5),
      customer: { name: 'Comprador Exemplo', email, phone: '5551999999999' },
      ...(produtoId ? { product: { id: produtoId, name: 'Meu Balanço' } } : {}),
      ...(ofertaId ? { offer: { id: ofertaId, name: 'Meu Balanço', price: 47 } } : {}),
      status: evento === 'purchase_approved' ? 'paid' : evento,
      ...(paidAt ? { paidAt } : {}),
      amount: 47,
    },
  };
}

const chamar = (body, segredoEsperado = SEGREDO) =>
  processarWebhookCakto({ body }, { db, segredoEsperado, FieldValue });

const acessos = async (email) => {
  const d = await db.collection('entitlements').doc(email.toLowerCase()).get();
  return d.exists ? d.data() : null;
};
const pendencias = async () => (await db.collection('webhook_pendencias').get()).docs.map(d => d.data());

describe('Cakto: segredo', () => {
  it('recusa com 401 quando o segredo está errado', async () => {
    const r = await chamar(payload({ secret: 'errado' }));
    expect(r.status).toBe(401);
    expect(r.acao).toBe('token-invalido');
    expect(await acessos('comprador@exemplo.test')).toBeNull();
  });

  it('recusa quando o segredo não vem', async () => {
    const r = await chamar(payload({ semSegredo: true }));
    expect(r.status).toBe(401);
  });

  it('recusa segredo que não é texto', async () => {
    const r = await chamar({ ...payload(), secret: 12345 });
    expect(r.status).toBe(401);
  });

  it('recusa um segredo que é prefixo do correto', async () => {
    const r = await chamar(payload({ secret: SEGREDO.slice(0, -2) }));
    expect(r.status).toBe(401);
  });

  it('sem segredo configurado no servidor, recusa tudo', async () => {
    const r = await chamar(payload(), '');
    expect(r.status).toBe(500);
    expect(r.acao).toBe('erro-config');
  });

  it('o segredo da Cakto não serve como hottok da Hotmart', async () => {
    const r = await processarWebhook(
      { headers: { 'x-hotmart-hottok': SEGREDO }, body: {} },
      { db, hottokEsperado: 'hottok-diferente', FieldValue }
    );
    expect(r.status).toBe(401);
  });
});

describe('Cakto: compra aprovada', () => {
  it('libera o app e o Raio-X juntos, e nada além', async () => {
    const r = await chamar(payload({ email: 'novo@exemplo.test' }));
    expect(r.status).toBe(200);
    expect(r.acao).toBe('liberou');
    expect(r.produto).toBe('completo');
    const d = await acessos('novo@exemplo.test');
    expect(d.app_basico).toBe(true);
    expect(d.raio_x).toBe(true);
    expect(d.metodo).toBe(false);
    expect(d.diagnostico).toBe(false);
  });

  it('normaliza o e-mail para minúsculas e sem espaços', async () => {
    await chamar(payload({ email: '  Maiuscula@Exemplo.Test ' }));
    expect(await acessos('maiuscula@exemplo.test')).not.toBeNull();
  });

  it('oferta nova (ex.: preço de upsell) ainda libera pelo id do produto', async () => {
    const r = await chamar(payload({ email: 'upsell@exemplo.test', ofertaId: 'oferta-upsell-nova' }));
    expect(r.acao).toBe('liberou');
    expect((await acessos('upsell@exemplo.test')).raio_x).toBe(true);
  });

  it('só com o código da oferta, sem id de produto, também libera', async () => {
    const r = await chamar(payload({ email: 'so-oferta@exemplo.test', produtoId: null }));
    expect(r.acao).toBe('liberou');
  });

  it('produto desconhecido NÃO libera nada e deixa pendência', async () => {
    const r = await chamar(payload({ email: 'outro@exemplo.test', produtoId: 'id-de-outro-produto', ofertaId: 'xyz' }));
    expect(r.status).toBe(200);
    expect(r.acao).toBe('produto-nao-mapeado');
    expect(await acessos('outro@exemplo.test')).toBeNull();
    expect((await pendencias()).map(p => p.motivo)).toContain('produto-nao-mapeado-liberacao');
  });

  it('o Desafio 2027 (outro produto da mesma conta) não libera o app', async () => {
    const r = await chamar(payload({ email: 'desafio@exemplo.test', produtoId: 'fcbee5a9-2ad0-4365-840b-458926b0973f', ofertaId: 'kwejqfd' }));
    expect(r.acao).toBe('produto-nao-mapeado');
    expect(await acessos('desafio@exemplo.test')).toBeNull();
  });

  it('grava o evento com a chave pedido + evento', async () => {
    await chamar(payload({ email: 'reg@exemplo.test', pedido: 'ped-reg-1' }));
    const d = await db.collection('webhook_eventos').doc('ped-reg-1__purchase_approved').get();
    expect(d.exists).toBe(true);
    expect(d.data()).toMatchObject({ evento: 'purchase_approved', idEvento: 'ped-reg-1', origemId: 'pedido', produto: 'completo' });
  });

  it('sem e-mail, responde 400 e não grava', async () => {
    const r = await chamar(payload({ email: null }));
    expect(r.status).toBe(400);
    expect(r.acao).toBe('sem-email');
  });
});

describe('Cakto: reembolso e chargeback', () => {
  it('reembolso tira o app e o Raio-X', async () => {
    await chamar(payload({ email: 'r@exemplo.test', pedido: 'ped-r' }));
    const r = await chamar(payload({ email: 'r@exemplo.test', pedido: 'ped-r', evento: 'refund', paidAt: null }));
    expect(r.acao).toBe('revogou');
    const d = await acessos('r@exemplo.test');
    expect(d.app_basico).toBe(false);
    expect(d.raio_x).toBe(false);
  });

  it('chargeback também revoga', async () => {
    await chamar(payload({ email: 'cb@exemplo.test', pedido: 'ped-cb' }));
    const r = await chamar(payload({ email: 'cb@exemplo.test', pedido: 'ped-cb', evento: 'chargeback' }));
    expect(r.acao).toBe('revogou');
    expect((await acessos('cb@exemplo.test')).raio_x).toBe(false);
  });

  it('reembolso vale mesmo quando a data de pagamento vem DEPOIS da compra registrada', async () => {
    // Revogação não usa timestamp: uma data mal preenchida não pode fazer o
    // reembolso ser descartado como "evento antigo".
    await chamar(payload({ email: 'ts@exemplo.test', pedido: 'ped-ts', paidAt: '2026-12-20T10:00:00Z' }));
    const r = await chamar(payload({ email: 'ts@exemplo.test', pedido: 'ped-ts', evento: 'refund', paidAt: '2026-12-01T10:00:00Z' }));
    expect(r.acao).toBe('revogou');
    expect((await acessos('ts@exemplo.test')).app_basico).toBe(false);
  });

  it('a compra reenviada DEPOIS do reembolso não ressuscita o acesso', async () => {
    const compra = payload({ email: 'z@exemplo.test', pedido: 'ped-z' });
    await chamar(compra);
    await chamar(payload({ email: 'z@exemplo.test', pedido: 'ped-z', evento: 'refund' }));
    const r = await chamar(compra);
    expect(r.acao).toBe('repetido');
    expect((await acessos('z@exemplo.test')).app_basico).toBe(false);
  });

  it('evento repetido não grava duas vezes', async () => {
    const body = payload({ email: 'rep@exemplo.test', pedido: 'ped-rep' });
    const r1 = await chamar(body);
    const r2 = await chamar(body);
    expect(r1.acao).toBe('liberou');
    expect(r2.acao).toBe('repetido');
    expect((await acessos('rep@exemplo.test')).historico).toHaveLength(1);
  });

  it('reembolso com OUTRO e-mail revoga no documento da compra, pelo pedido', async () => {
    await chamar(payload({ email: 'original@exemplo.test', pedido: 'ped-mail' }));
    const r = await chamar(payload({ email: 'trocado@exemplo.test', pedido: 'ped-mail', evento: 'refund' }));
    expect(r.acao).toBe('revogou');
    expect((await acessos('original@exemplo.test')).raio_x).toBe(false);
    expect(await acessos('trocado@exemplo.test')).toBeNull();
  });

  it('reembolso sem produto identificável, mas de pedido conhecido, revoga', async () => {
    await chamar(payload({ email: 'semprod@exemplo.test', pedido: 'ped-sp' }));
    const r = await chamar(payload({ email: 'semprod@exemplo.test', pedido: 'ped-sp', evento: 'refund', produtoId: null, ofertaId: null }));
    expect(r.acao).toBe('revogou');
    expect((await acessos('semprod@exemplo.test')).app_basico).toBe(false);
  });

  it('reembolso que não dá para resolver vira 500 e pendência', async () => {
    const r = await chamar(payload({ email: 'x@exemplo.test', pedido: 'ped-desconhecido', evento: 'refund', produtoId: null, ofertaId: null }));
    expect(r.status).toBe(500);
    expect(r.acao).toBe('revogacao-nao-resolvida');
    expect((await pendencias()).map(p => p.motivo)).toContain('revogacao-sem-produto');
  });

  it('reembolsar o Completo não derruba o app de quem também tem o Método', async () => {
    // Método comprado antes (pela Hotmart) já dá o app. Devolver o Completo
    // tira só o Raio-X.
    await db.collection('entitlements').doc('dois@exemplo.test').set({
      email: 'dois@exemplo.test', app_basico: true, raio_x: false, metodo: true, diagnostico: false,
      produtos: { metodo: { ativo: true, acessos: ['metodo', 'app_basico'] } },
    });
    await chamar(payload({ email: 'dois@exemplo.test', pedido: 'ped-dois' }));
    await chamar(payload({ email: 'dois@exemplo.test', pedido: 'ped-dois', evento: 'refund' }));
    const d = await acessos('dois@exemplo.test');
    expect(d.metodo).toBe(true);
    expect(d.app_basico).toBe(true);
    expect(d.raio_x).toBe(false);
  });
});

describe('Cakto: eventos sem efeito e eventos novos', () => {
  it('pix gerado não mexe em acesso', async () => {
    const r = await chamar(payload({ email: 'pix@exemplo.test', evento: 'pix_gerado' }));
    expect(r.acao).toBe('ignorado');
    expect(await acessos('pix@exemplo.test')).toBeNull();
  });

  it('evento que não conhecemos responde 200 e deixa pendência', async () => {
    const r = await chamar(payload({ email: 'novo-evt@exemplo.test', evento: 'evento_inedito' }));
    expect(r.status).toBe(200);
    expect(r.acao).toBe('nao-mapeado');
    expect((await pendencias()).map(p => p.motivo)).toContain('evento-nao-mapeado');
  });
});

describe('Cakto: tradução do payload', () => {
  it('classifica os eventos', () => {
    expect(classificarEventoCakto('purchase_approved')).toBe('liberar');
    expect(classificarEventoCakto('PURCHASE_APPROVED')).toBe('liberar');
    expect(classificarEventoCakto('refund')).toBe('revogar');
    expect(classificarEventoCakto('chargeback')).toBe('revogar');
    expect(classificarEventoCakto('subscription_canceled')).toBe('revogar');
    expect(classificarEventoCakto('pix_gerado')).toBe('ignorar');
    expect(classificarEventoCakto('')).toBe('desconhecido');
    expect(classificarEventoCakto('qualquer_coisa')).toBe('desconhecido');
  });

  it('identifica o produto pela oferta antes do id do produto', () => {
    expect(identificarProdutoCakto({ produtoId: null, ofertaId: '3FNMYY9' }).chave).toBe('completo');
    expect(identificarProdutoCakto({ produtoId: PRODUTO_COMPLETO, ofertaId: null }).chave).toBe('completo');
    expect(identificarProdutoCakto({ produtoId: null, ofertaId: 'cfoh852' }).chave).toBe('completo'); // preço de upsell
    expect(identificarProdutoCakto({ produtoId: 'nada', ofertaId: 'nada' })).toBeNull();
  });

  it('só a liberação carrega timestamp', () => {
    expect(normalizarCakto(payload()).timestampEvento).toBe(Date.parse('2026-12-10T10:00:00-03:00'));
    expect(normalizarCakto(payload({ evento: 'refund' })).timestampEvento).toBeNull();
  });

  it('payload quebrado não explode', () => {
    for (const b of [null, undefined, {}, { data: null }, { event: 5, data: 'x' }]) {
      const n = normalizarCakto(b);
      expect(n.email).toBeNull();
    }
  });
});
