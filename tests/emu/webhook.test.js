// Webhook da Hotmart contra o Firestore Emulator.
// Cobre: compra aprovada, reembolso, chargeback, evento repetido, token
// inválido, produto não mapeado e o caso que mais dói — reembolsar um produto
// sem derrubar o acesso aos outros.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { processarWebhook, recalcularAcessos, tokensIguais, chaveEvento, extrairEmail, extrairIdEvento, extrairProdutoOferta, extrairTimestampEvento } from '../../functions/webhook-core.js';
import { classificarEvento, identificarProduto } from '../../functions/produtos.js';

process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';

const HOTTOK = 'hottok-de-teste-abc123';
const PROJETO = 'demo-webhook';
let app, db;

beforeAll(() => {
  app = initializeApp({ projectId: PROJETO }, 'webhook-test');
  db = getFirestore(app);
});
afterAll(async () => { if (app) await deleteApp(app); });

beforeEach(async () => {
  for (const col of ['entitlements', 'webhook_eventos', 'webhook_transacoes', 'webhook_pendencias']) {
    const snap = await db.collection(col).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
  }
});

/** Payload no formato da Hotmart 2.0.0. */
function payload({
  evento = 'PURCHASE_APPROVED',
  email = 'comprador@exemplo.test',
  id = 'evt-' + Math.random().toString(36).slice(2),
  produtoId = 'O106585271M',
  ofertaCodigo = null,
  transacao = 'HP1234567890',
} = {}) {
  return {
    id,
    creation_date: 1774000000000,
    event: evento,
    version: '2.0.0',
    data: {
      product: { id: produtoId, name: 'Meu Balanço' },
      buyer: { email, name: 'Comprador Exemplo' },
      purchase: {
        transaction: transacao,
        status: evento.replace('PURCHASE_', ''),
        ...(ofertaCodigo ? { offer: { code: ofertaCodigo } } : {}),
      },
    },
  };
}

const chamar = (body, { hottok = HOTTOK, headers = null } = {}) =>
  processarWebhook(
    { headers: headers || { 'x-hotmart-hottok': hottok }, body },
    { db, hottokEsperado: HOTTOK, FieldValue }
  );

const acessos = async (email) => {
  const d = await db.collection('entitlements').doc(email.toLowerCase()).get();
  return d.exists ? d.data() : null;
};

describe('validação do token', () => {
  it('recusa com 401 quando o hottok está errado', async () => {
    const r = await chamar(payload(), { hottok: 'errado' });
    expect(r.status).toBe(401);
    expect(r.acao).toBe('token-invalido');
    expect(await acessos('comprador@exemplo.test')).toBeNull();
  });

  it('recusa quando o hottok não vem', async () => {
    const r = await chamar(payload(), { headers: {} });
    expect(r.status).toBe(401);
  });

  it('recusa um hottok que é prefixo do correto', async () => {
    const r = await chamar(payload(), { hottok: HOTTOK.slice(0, -3) });
    expect(r.status).toBe(401);
  });

  it('aceita o header com qualquer combinação de maiúsculas', async () => {
    const r = await chamar(payload(), { headers: { 'X-HOTMART-HOTTOK': HOTTOK } });
    expect(r.status).toBe(200);
    expect(r.acao).toBe('liberou');
  });

  it('RECUSA o hottok por query string: a URL completa vai para os logs', async () => {
    // Aceitar ?hottok=... gravava o segredo em texto claro em todo log de
    // requisição do Cloud Run. Com o hottok em mãos, qualquer pessoa forja
    // uma liberação — então o canal foi fechado.
    const r = await processarWebhook(
      { headers: {}, query: { hottok: HOTTOK }, body: payload() },
      { db, hottokEsperado: HOTTOK, FieldValue }
    );
    expect(r.status).toBe(401);
  });

  it('aceita o hottok pelo corpo, que não vai para o log de URL', async () => {
    const r = await chamar({ ...payload(), hottok: HOTTOK }, { headers: {} });
    expect(r.status).toBe(200);
  });

  it('se o servidor não tem o secret configurado, recusa tudo', async () => {
    const r = await processarWebhook(
      { headers: { 'x-hotmart-hottok': HOTTOK }, body: payload() },
      { db, hottokEsperado: '', FieldValue }
    );
    expect(r.status).toBe(500);
    expect(r.acao).toBe('erro-config');
  });

  it('a comparação de token é em tempo constante e não aceita tipo errado', () => {
    expect(tokensIguais('abc', 'abc')).toBe(true);
    expect(tokensIguais('abc', 'abd')).toBe(false);
    expect(tokensIguais('abc', null)).toBe(false);
    expect(tokensIguais(undefined, 'abc')).toBe(false);
    expect(tokensIguais(' abc ', 'abc')).toBe(true); // espaço em volta é tolerado
  });
});

describe('compra aprovada', () => {
  it('libera o acesso do produto comprado', async () => {
    const r = await chamar(payload({ email: 'novo@exemplo.test' }));
    expect(r.status).toBe(200);
    expect(r.acao).toBe('liberou');
    const d = await acessos('novo@exemplo.test');
    expect(d.app_basico).toBe(true);
    expect(d.raio_x).toBe(false);
    expect(d.metodo).toBe(false);
    expect(d.diagnostico).toBe(false);
  });

  it('normaliza o e-mail para minúsculas', async () => {
    await chamar(payload({ email: 'Maiuscula@Exemplo.Test' }));
    const d = await acessos('maiuscula@exemplo.test');
    expect(d).not.toBeNull();
    expect(d.email).toBe('maiuscula@exemplo.test');
  });

  it('PURCHASE_COMPLETE também libera', async () => {
    const r = await chamar(payload({ evento: 'PURCHASE_COMPLETE', email: 'completo@exemplo.test' }));
    expect(r.acao).toBe('liberou');
    expect((await acessos('completo@exemplo.test')).app_basico).toBe(true);
  });

  it('o Método libera o app também', async () => {
    await chamar(payload({ email: 'met@exemplo.test', produtoId: null, ofertaCodigo: 'metodo' }));
    const d = await acessos('met@exemplo.test');
    expect(d.metodo).toBe(true);
    expect(d.app_basico).toBe(true);
  });

  it('o Raio-X NÃO libera o app', async () => {
    await chamar(payload({ email: 'rx@exemplo.test', produtoId: null, ofertaCodigo: 'raiox' }));
    const d = await acessos('rx@exemplo.test');
    expect(d.raio_x).toBe(true);
    expect(d.app_basico).toBe(false);
  });

  it('registra o histórico do que aconteceu', async () => {
    await chamar(payload({ email: 'hist@exemplo.test' }));
    const d = await acessos('hist@exemplo.test');
    expect(d.historico).toHaveLength(1);
    expect(d.historico[0]).toMatchObject({ evento: 'PURCHASE_APPROVED', produto: 'app_basico', acao: 'liberou' });
    expect(d.historico[0].transacao).toBe('HP1234567890');
  });

  it('aceita os nomes curtos antigos, para integração já configurada não parar', async () => {
    const r = await chamar({ ...payload({ email: 'legado@exemplo.test' }), event: 'APPROVED' });
    expect(r.acao).toBe('liberou');
  });
});

describe('reembolso, chargeback e cancelamento', () => {
  const casos = ['PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK', 'PURCHASE_PROTEST', 'PURCHASE_CANCELED', 'SUBSCRIPTION_CANCELLATION'];

  for (const evento of casos) {
    it(`${evento} revoga o acesso`, async () => {
      const email = `rev-${evento.toLowerCase()}@exemplo.test`;
      await chamar(payload({ email, id: 'compra-' + evento }));
      expect((await acessos(email)).app_basico).toBe(true);

      const r = await chamar(payload({ email, evento, id: 'revoga-' + evento }));
      expect(r.acao).toBe('revogou');
      expect((await acessos(email)).app_basico).toBe(false);
    });
  }

  it('revogar um produto NÃO derruba o acesso aos outros', async () => {
    const email = 'multi@exemplo.test';
    await chamar(payload({ email, id: 'c1', produtoId: null, ofertaCodigo: 'raiox' }));
    await chamar(payload({ email, id: 'c2', produtoId: null, ofertaCodigo: 'metodo' }));
    let d = await acessos(email);
    expect([d.raio_x, d.metodo, d.app_basico]).toEqual([true, true, true]);

    // Reembolsa só o Raio-X.
    await chamar(payload({ email, id: 'r1', evento: 'PURCHASE_REFUNDED', produtoId: null, ofertaCodigo: 'raiox' }));
    d = await acessos(email);
    expect(d.raio_x).toBe(false);
    expect(d.metodo).toBe(true);
    expect(d.app_basico).toBe(true); // continua, porque vem do Método
  });

  it('revogar o Método tira o app se o app veio só dele', async () => {
    const email = 'so-metodo@exemplo.test';
    await chamar(payload({ email, id: 'm1', produtoId: null, ofertaCodigo: 'metodo' }));
    expect((await acessos(email)).app_basico).toBe(true);
    await chamar(payload({ email, id: 'm2', evento: 'PURCHASE_REFUNDED', produtoId: null, ofertaCodigo: 'metodo' }));
    expect((await acessos(email)).app_basico).toBe(false);
  });

  it('mas o app continua se também foi comprado separado', async () => {
    const email = 'app-e-metodo@exemplo.test';
    await chamar(payload({ email, id: 'a1' }));                                             // app
    await chamar(payload({ email, id: 'a2', produtoId: null, ofertaCodigo: 'metodo' }));    // método
    await chamar(payload({ email, id: 'a3', evento: 'PURCHASE_REFUNDED', produtoId: null, ofertaCodigo: 'metodo' }));
    const d = await acessos(email);
    expect(d.metodo).toBe(false);
    expect(d.app_basico).toBe(true);
  });

  it('reembolso de quem nunca comprou não cria acesso do nada', async () => {
    const email = 'nunca@exemplo.test';
    await chamar(payload({ email, evento: 'PURCHASE_REFUNDED' }));
    const d = await acessos(email);
    expect(d.app_basico).toBe(false);
  });
});

describe('idempotência', () => {
  it('o mesmo evento reenviado é processado uma vez só', async () => {
    const body = payload({ email: 'idem@exemplo.test', id: 'evt-fixo-1' });
    const r1 = await chamar(body);
    const r2 = await chamar(body);
    const r3 = await chamar(body);
    expect(r1.acao).toBe('liberou');
    expect(r2.acao).toBe('repetido');
    expect(r3.acao).toBe('repetido');
    expect(r2.status).toBe(200); // 200: se devolvesse erro, a Hotmart reenviaria para sempre

    const d = await acessos('idem@exemplo.test');
    expect(d.historico).toHaveLength(1); // não duplicou o histórico
  });

  it('reenvio de reembolso não "desrevoga" por acidente', async () => {
    const email = 'idem2@exemplo.test';
    await chamar(payload({ email, id: 'compra-x' }));
    const reembolso = payload({ email, evento: 'PURCHASE_REFUNDED', id: 'reemb-x' });
    await chamar(reembolso);
    await chamar(reembolso);
    expect((await acessos(email)).app_basico).toBe(false);
  });

  it('eventos diferentes do mesmo comprador são processados os dois', async () => {
    const email = 'dois@exemplo.test';
    const r1 = await chamar(payload({ email, id: 'e1' }));
    const r2 = await chamar(payload({ email, id: 'e2', evento: 'PURCHASE_REFUNDED' }));
    expect(r1.acao).toBe('liberou');
    expect(r2.acao).toBe('revogou');
  });

  it('grava o registro do evento processado, com a chave id+evento', async () => {
    await chamar(payload({ email: 'reg@exemplo.test', id: 'evt-reg-1' }));
    const d = await db.collection('webhook_eventos').doc('evt-reg-1__PURCHASE_APPROVED').get();
    expect(d.exists).toBe(true);
    expect(d.data()).toMatchObject({
      evento: 'PURCHASE_APPROVED', idEvento: 'evt-reg-1', origemId: 'envelope',
    });
    // E o mesmo id com OUTRO evento é um registro diferente.
    const outro = await db.collection('webhook_eventos').doc('evt-reg-1__PURCHASE_REFUNDED').get();
    expect(outro.exists).toBe(false);
  });

  it('sem id de evento, cai no id da transação e ainda é idempotente', async () => {
    const body = payload({ email: 'sem-id@exemplo.test', transacao: 'TRX-UNICA-1' });
    delete body.id;
    const r1 = await chamar(body);
    const r2 = await chamar(body);
    expect(r1.acao).toBe('liberou');
    expect(r2.acao).toBe('repetido');
  });

  it('REEMBOLSO NÃO é confundido com repetição da compra (mesma transação)', async () => {
    // Este é o bug mais grave que a revisão encontrou. `transaction` é o MESMO
    // valor no PURCHASE_APPROVED e no PURCHASE_REFUNDED. Com a transação como
    // chave de idempotência, o reembolso era respondido com 200 "já
    // processado" e NENHUM acesso era revogado — e a Hotmart, recebendo 200,
    // nunca reenviava. Cliente reembolsado com acesso vitalício, em silêncio.
    const email = 'reembolso-mesma-trx@exemplo.test';
    const trx = 'HP-MESMA-TRANSACAO';

    const compra = payload({ email, transacao: trx });
    delete compra.id;                        // força o fallback para a transação
    expect((await chamar(compra)).acao).toBe('liberou');
    expect((await acessos(email)).app_basico).toBe(true);

    const reembolso = payload({ email, evento: 'PURCHASE_REFUNDED', transacao: trx });
    delete reembolso.id;
    const r = await chamar(reembolso);
    expect(r.acao).toBe('revogou');
    expect((await acessos(email)).app_basico).toBe(false);
  });

  it('a chave de idempotência inclui o evento', () => {
    expect(chaveEvento('HP123', 'PURCHASE_APPROVED'))
      .not.toBe(chaveEvento('HP123', 'PURCHASE_REFUNDED'));
    expect(chaveEvento('HP123', 'PURCHASE_APPROVED'))
      .toBe(chaveEvento('HP123', 'PURCHASE_APPROVED'));
    expect(chaveEvento(null, 'PURCHASE_APPROVED')).toBeNull();
  });
});

describe('payloads problemáticos', () => {
  it('sem e-mail do comprador devolve 400 e não grava nada', async () => {
    const body = payload();
    delete body.data.buyer;
    const r = await chamar(body);
    expect(r.status).toBe(400);
    expect(r.acao).toBe('sem-email');
  });

  it('produto não mapeado não libera nada e avisa', async () => {
    const r = await chamar(payload({ email: 'desconhecido@exemplo.test', produtoId: 'PRODUTO-QUE-NAO-EXISTE' }));
    expect(r.status).toBe(200);
    expect(r.acao).toBe('produto-nao-mapeado');
    expect(await acessos('desconhecido@exemplo.test')).toBeNull();
  });

  it('evento sem efeito em acesso é aceito sem mexer em nada', async () => {
    for (const evento of ['PURCHASE_BILLET_PRINTED', 'PURCHASE_DELAYED', 'PURCHASE_EXPIRED', 'SWITCH_PLAN']) {
      const r = await chamar(payload({ email: 'ign@exemplo.test', evento }));
      expect(r.acao).toBe('ignorado');
    }
    expect(await acessos('ign@exemplo.test')).toBeNull();
  });

  it('evento novo que a Hotmart inventar é registrado como não mapeado, sem erro', async () => {
    const r = await chamar(payload({ email: 'futuro@exemplo.test', evento: 'EVENTO_DO_FUTURO' }));
    expect(r.status).toBe(200);
    expect(r.acao).toBe('nao-mapeado');
    expect(await acessos('futuro@exemplo.test')).toBeNull();
  });

  it('corpo vazio não derruba a função', async () => {
    const r = await chamar({});
    expect(r.status).toBe(200);
    expect(r.acao).toBe('nao-mapeado');
  });

  it('acha o e-mail no formato de assinatura (subscriber)', async () => {
    const body = {
      id: 'sub-1', event: 'SUBSCRIPTION_CANCELLATION',
      data: { product: { id: 'O106585271M' }, subscriber: { email: 'assinante@exemplo.test' } },
    };
    const r = await chamar(body);
    expect(r.acao).toBe('revogou');
  });

  it('lê produto e oferta dos caminhos documentados da Hotmart', () => {
    const p = extrairProdutoOferta(payload({ produtoId: '123', ofertaCodigo: 'abc' }));
    expect(p).toMatchObject({ produtoId: '123', ofertaCodigo: 'abc', transacao: 'HP1234567890' });
  });
});

describe('funções puras de apoio', () => {
  it('recalcularAcessos é a união dos produtos ATIVOS', () => {
    expect(recalcularAcessos({
      raio_x: { ativo: true, acessos: ['raio_x'] },
      metodo: { ativo: false, acessos: ['metodo', 'app_basico'] },
    })).toEqual({ app_basico: false, raio_x: true, metodo: false, diagnostico: false });
  });

  it('recalcularAcessos ignora acesso que não existe no sistema', () => {
    expect(recalcularAcessos({ x: { ativo: true, acessos: ['inventado'] } }))
      .toEqual({ app_basico: false, raio_x: false, metodo: false, diagnostico: false });
  });

  it('recalcularAcessos com entrada vazia devolve tudo falso', () => {
    expect(recalcularAcessos(null)).toEqual({ app_basico: false, raio_x: false, metodo: false, diagnostico: false });
  });

  it('classificarEvento cobre os nomes reais da API 2.0.0', () => {
    expect(classificarEvento('PURCHASE_APPROVED')).toBe('liberar');
    expect(classificarEvento('PURCHASE_CHARGEBACK')).toBe('revogar');
    expect(classificarEvento('PURCHASE_BILLET_PRINTED')).toBe('ignorar');
    expect(classificarEvento('QUALQUER_COISA')).toBe('desconhecido');
    expect(classificarEvento('')).toBe('desconhecido');
    expect(classificarEvento('purchase_approved')).toBe('liberar'); // caixa não importa
  });

  it('identificarProduto não chuta quando não reconhece', () => {
    expect(identificarProduto({ produtoId: 'nada', ofertaCodigo: 'nada' })).toBeNull();
    expect(identificarProduto({})).toBeNull();
  });

  it('extrairEmail aceita os formatos de payload da Hotmart', () => {
    expect(extrairEmail({ data: { buyer: { email: 'A@B.COM' } } })).toBe('a@b.com');
    expect(extrairEmail({ data: { subscriber: { email: 'x@y.com' } } })).toBe('x@y.com');
    expect(extrairEmail({ email: 'z@w.com' })).toBe('z@w.com');
    expect(extrairEmail({ data: { buyer: { email: 'sem-arroba' } } })).toBeNull();
    expect(extrairEmail({})).toBeNull();
  });

  it('extrairIdEvento prefere o id do envelope e diz de onde veio', () => {
    expect(extrairIdEvento({ id: 'env-1', data: { purchase: { transaction: 'trx-1' } } }))
      .toEqual({ id: 'env-1', origem: 'envelope' });
    expect(extrairIdEvento({ data: { purchase: { transaction: 'trx-1' } } }))
      .toEqual({ id: 'trx-1', origem: 'transacao' });
    expect(extrairIdEvento({})).toEqual({ id: null, origem: null });
  });

  it('extrairTimestampEvento lê o creation_date do envelope', () => {
    expect(extrairTimestampEvento({ creation_date: 1774000000000 })).toBe(1774000000000);
    expect(extrairTimestampEvento({ data: { purchase: { order_date: 1773000000000 } } })).toBe(1773000000000);
    expect(extrairTimestampEvento({})).toBeNull();
    expect(extrairTimestampEvento({ creation_date: 'xx' })).toBeNull();
  });
});

describe('ordem dos eventos (achado da revisão: último a chegar ganhava)', () => {
  it('APPROVED reenviado DEPOIS do reembolso não ressuscita o acesso', async () => {
    // Cenário real: o APPROVED falha na primeira entrega (timeout, cold start)
    // e entra na fila de reenvio. O REFUNDED é entregue e processado primeiro.
    // Horas depois a Hotmart reenvia o APPROVED. Sem noção de ordem, o acesso
    // voltava a ficar ativo PERMANENTEMENTE, sem evento futuro para corrigir.
    const email = 'fora-de-ordem@exemplo.test';

    const reembolso = payload({
      email, evento: 'PURCHASE_REFUNDED', id: 'ev-reemb', transacao: 'TRX-FO',
    });
    reembolso.creation_date = 2_000_000_000_000;
    expect((await chamar(reembolso)).acao).toBe('revogou');
    expect((await acessos(email)).app_basico).toBe(false);

    const compraAtrasada = payload({ email, id: 'ev-compra', transacao: 'TRX-FO' });
    compraAtrasada.creation_date = 1_000_000_000_000; // mais ANTIGO
    const r = await chamar(compraAtrasada);
    expect(r.acao).toBe('fora-de-ordem');
    expect((await acessos(email)).app_basico).toBe(false);
  });

  it('evento mais novo é aplicado normalmente', async () => {
    const email = 'ordem-ok@exemplo.test';
    const compra = payload({ email, id: 'c1', transacao: 'TRX-OK' });
    compra.creation_date = 1_000_000_000_000;
    await chamar(compra);

    const reembolso = payload({ email, evento: 'PURCHASE_REFUNDED', id: 'r1', transacao: 'TRX-OK' });
    reembolso.creation_date = 2_000_000_000_000;
    expect((await chamar(reembolso)).acao).toBe('revogou');
    expect((await acessos(email)).app_basico).toBe(false);
  });

  it('sem creation_date, aplica na ordem de chegada (comportamento antigo)', async () => {
    const email = 'sem-data@exemplo.test';
    const compra = payload({ email, id: 'c2' });
    delete compra.creation_date;
    await chamar(compra);
    expect((await acessos(email)).app_basico).toBe(true);
  });
});

describe('revogação falha FECHADA (achado da revisão: 200 mudo mantinha acesso)', () => {
  it('reembolso com produto não reconhecido NÃO devolve 200 silencioso', async () => {
    // Antes: produto desconhecido num reembolso devolvia 200 "nenhum acesso
    // alterado". A Hotmart não reenviava e o reembolsado ficava com acesso.
    const r = await chamar(payload({
      email: 'reemb-sem-produto@exemplo.test', evento: 'PURCHASE_REFUNDED',
      produtoId: 'PRODUTO-INEXISTENTE', transacao: 'TRX-DESCONHECIDA',
    }));
    expect(r.status).toBe(500);           // 500 faz a Hotmart reenviar
    expect(r.acao).toBe('revogacao-nao-resolvida');
  });

  it('e registra a pendência para alguém olhar', async () => {
    await chamar(payload({
      email: 'pend@exemplo.test', evento: 'PURCHASE_REFUNDED',
      produtoId: 'OUTRO-INEXISTENTE', transacao: 'TRX-PEND',
    }));
    const snap = await db.collection('webhook_pendencias').get();
    const motivos = snap.docs.map(d => d.data().motivo);
    expect(motivos).toContain('revogacao-sem-produto');
  });

  it('LIBERAÇÃO com produto desconhecido continua falhando fechada e calada', async () => {
    // Assimetria proposital: não liberar é seguro, não revogar não é.
    const r = await chamar(payload({
      email: 'lib-desconhecido@exemplo.test', produtoId: 'NAO-EXISTE',
    }));
    expect(r.status).toBe(200);
    expect(r.acao).toBe('produto-nao-mapeado');
    expect(await acessos('lib-desconhecido@exemplo.test')).toBeNull();
  });

  it('reembolso sem produto se resolve pelo índice da transação', async () => {
    // A compra registrou transação → (e-mail, produto). O reembolso chega sem
    // offer code (payloads de reembolso da Hotmart variam), e ainda assim
    // conseguimos revogar o produto certo.
    const email = 'por-transacao@exemplo.test';
    await chamar(payload({ email, id: 'c-trx', produtoId: null, ofertaCodigo: 'metodo', transacao: 'TRX-IDX' }));
    expect((await acessos(email)).metodo).toBe(true);

    const reembolso = payload({ email, evento: 'PURCHASE_REFUNDED', id: 'r-trx', transacao: 'TRX-IDX' });
    reembolso.data.product = {};        // sem id de produto
    delete reembolso.data.purchase.offer;
    const r = await chamar(reembolso);
    expect(r.acao).toBe('revogou');
    expect((await acessos(email)).metodo).toBe(false);
  });

  it('evento desconhecido continua 200, mas agora deixa rastro', async () => {
    const r = await chamar(payload({ email: 'novo-evento@exemplo.test', evento: 'EVENTO_INEDITO' }));
    expect(r.status).toBe(200);
    expect(r.acao).toBe('nao-mapeado');
    const snap = await db.collection('webhook_pendencias').get();
    expect(snap.docs.some(d => d.data().motivo === 'evento-nao-mapeado')).toBe(true);
  });
});

describe('divergência de e-mail entre compra e reembolso', () => {
  it('revoga no documento CERTO quando o reembolso vem com outro e-mail', async () => {
    // Compra pelo buyer, reembolso pelo subscriber. Antes, o reembolso gravava
    // ativo:false num documento novo e vazio do outro e-mail, devolvia
    // "revogou", e o acesso original ficava intacto.
    const comprador = 'comprador-original@exemplo.test';
    await chamar(payload({ email: comprador, id: 'c-div', transacao: 'TRX-DIV' }));
    expect((await acessos(comprador)).app_basico).toBe(true);

    const reembolso = payload({
      email: 'outro-email@exemplo.test', evento: 'PURCHASE_REFUNDED',
      id: 'r-div', transacao: 'TRX-DIV',
    });
    const r = await chamar(reembolso);
    expect(r.acao).toBe('revogou');
    expect(r.email).toBe(comprador);                        // seguiu a transação
    expect((await acessos(comprador)).app_basico).toBe(false);
  });
});

describe('mapeamento: 1 produto com 3 ofertas', () => {
  it('a oferta tem precedência sobre o id do produto', async () => {
    // Com as ofertas sob o produto do app (já mapeado em app_basico), casar
    // pelo id do produto primeiro identificava TODA compra como app_basico:
    // quem pagasse o Método não receberia `metodo`, e um reembolso do Método
    // derrubaria o app de quem comprou o app separado.
    const email = 'oferta-sob-produto@exemplo.test';
    const r = await chamar(payload({
      email, id: 'of-1', produtoId: 'O106585271M', ofertaCodigo: 'metodo',
    }));
    expect(r.produto).toBe('metodo');
    const d = await acessos(email);
    expect(d.metodo).toBe(true);
    expect(d.app_basico).toBe(true);     // o Método inclui o app
  });

  it('sem oferta, o id do produto ainda vale', async () => {
    const r = await chamar(payload({ email: 'so-produto@exemplo.test', id: 'of-2' }));
    expect(r.produto).toBe('app_basico');
  });
});

describe('mapeamento atual vale para quem já comprou', () => {
  it('recalcularAcessos usa o config ATUAL, não a cópia gravada no evento', () => {
    // Se amanhã o Diagnóstico passar a incluir app_basico, quem já comprou tem
    // de ganhar o acesso sem backfill. A cópia antiga dizia só ['diagnostico'].
    const flags = recalcularAcessos({
      metodo: { ativo: true, acessos: ['metodo'] },   // cópia desatualizada
    });
    expect(flags.metodo).toBe(true);
    expect(flags.app_basico).toBe(true);              // veio do config atual
  });

  it('produto que saiu do config cai na cópia gravada', () => {
    const flags = recalcularAcessos({
      produto_extinto: { ativo: true, acessos: ['raio_x'] },
    });
    expect(flags.raio_x).toBe(true);
  });
});
