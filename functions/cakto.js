// ── Adaptador da Cakto ───────────────────────────────────────────────────────
// Traduz o webhook da Cakto para o evento interno que o webhook-core.js aplica.
// A regra de acesso (idempotência, revogação que falha fechada, índice de
// transações, pendências) continua num lugar só: aplicarEvento().
//
// Formato que a Cakto manda (POST, JSON):
//   { secret, event, data: { id, refId, status, paidAt, ...,
//       customer: { email, ... }, product: { id, name, ... }, offer: { id, ... } } }
//
// Diferenças que importam em relação à Hotmart:
//   • O segredo vem no CORPO (campo `secret`), não em header.
//   • Não há id de evento no envelope: a chave de idempotência é
//     `<id do pedido>__<evento>` (ver chaveEvento no webhook-core).
//   • A Cakto considera entregue QUALQUER resposta, então não reenvia em erro.
//     O que não puder ser concluído fica em `webhook_pendencias` — confira lá.

const { PRODUTOS } = require('./produtos');

// Eventos da Cakto (custom_id), conforme a documentação de webhooks.
const EVENTOS_CAKTO_LIBERAM = ['purchase_approved'];
const EVENTOS_CAKTO_REVOGAM = ['refund', 'chargeback', 'subscription_canceled'];
// Recebidos sem mexer em acesso. Listados para que um evento NOVO da Cakto
// apareça como "não mapeado" (e vire pendência) em vez de passar despercebido.
const EVENTOS_CAKTO_IGNORADOS = [
  'pix_gerado', 'boleto_gerado', 'picpay_gerado', 'openfinance_nubank_gerado',
  'checkout_abandonment', 'initiate_checkout', 'purchase_refused',
  'subscription_created', 'subscription_renewal_refused',
];

/** 'liberar' | 'revogar' | 'ignorar' | 'desconhecido' */
function classificarEventoCakto(evento) {
  const e = String(evento || '').toLowerCase().trim();
  if (!e) return 'desconhecido';
  if (EVENTOS_CAKTO_LIBERAM.includes(e)) return 'liberar';
  if (EVENTOS_CAKTO_REVOGAM.includes(e)) return 'revogar';
  if (EVENTOS_CAKTO_IGNORADOS.includes(e)) return 'ignorar';
  return 'desconhecido';
}

/**
 * Qual produto do produtos.js o pedido da Cakto representa. Mesma regra de
 * precedência da Hotmart: par produto+oferta, depois oferta, depois produto.
 * A oferta vem antes porque um mesmo produto pode ter ofertas com preços
 * diferentes (ex.: preço cheio e preço de upsell) — todas liberam o mesmo.
 */
function identificarProdutoCakto({ produtoId, ofertaId }) {
  const norm = (v) => (v == null ? null : String(v).trim().toLowerCase());
  const pid = norm(produtoId);
  const oid = norm(ofertaId);
  const casa = (lista, valor) => !!valor && (lista || []).some(x => norm(x) === valor);

  for (const p of PRODUTOS) if (casa(p.caktoProdutoIds, pid) && casa(p.caktoOfertaIds, oid)) return p;
  for (const p of PRODUTOS) if (casa(p.caktoOfertaIds, oid)) return p;
  for (const p of PRODUTOS) if (casa(p.caktoProdutoIds, pid)) return p;
  return null;
}

const pegar = (obj, caminho) =>
  caminho.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

/**
 * Momento do pagamento, em ms — só para LIBERAÇÃO.
 *
 * Revogação não recebe timestamp de propósito: o webhook-core descarta evento
 * "mais antigo que o já aplicado", e um reembolso descartado por data mal
 * preenchida deixaria acesso pago para sempre. Sem timestamp, a revogação
 * sempre vale. A proteção contra uma compra reenviada ressuscitar o acesso já
 * vem da idempotência: a chave `<pedido>__purchase_approved` é a mesma.
 */
function timestampLiberacao(data) {
  for (const campo of ['paidAt', 'approvedAt', 'createdAt']) {
    const t = Date.parse(pegar(data, campo));
    if (Number.isFinite(t) && t > 0) return t;
  }
  return null;
}

/** Corpo da Cakto → evento interno do webhook-core. */
function normalizarCakto(body) {
  const b = body || {};
  const data = b.data || {};
  const evento = String(b.event || '').toLowerCase().trim();
  const classe = classificarEventoCakto(evento);

  const emailBruto = pegar(data, 'customer.email') ?? pegar(data, 'email');
  const email = typeof emailBruto === 'string' && emailBruto.includes('@')
    ? emailBruto.toLowerCase().trim() : null;

  const produtoId = pegar(data, 'product.id') ?? null;
  const ofertaId = pegar(data, 'offer.id') ?? null;
  const pedido = pegar(data, 'id') ?? pegar(data, 'refId') ?? null;

  return {
    evento,
    classe,
    email,
    idEvento: pedido == null ? null : String(pedido).trim(),
    origemId: pedido == null ? null : 'pedido',
    produtoId,
    ofertaCodigo: ofertaId,
    transacao: pedido == null ? null : String(pedido).trim(),
    timestampEvento: classe === 'liberar' ? timestampLiberacao(data) : null,
    produto: identificarProdutoCakto({ produtoId, ofertaId }),
  };
}

module.exports = {
  EVENTOS_CAKTO_LIBERAM, EVENTOS_CAKTO_REVOGAM, EVENTOS_CAKTO_IGNORADOS,
  classificarEventoCakto, identificarProdutoCakto, normalizarCakto,
};
