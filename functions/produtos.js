// ╔══════════════════════════════════════════════════════════════════════════════
// ║  MAPEAMENTO PRODUTO VENDIDO → ACESSOS  (autoridade do SERVIDOR)
// ║
// ║  Este arquivo decide o que cada compra libera. Fica no servidor de propósito:
// ║  o cliente não pode ser a autoridade sobre quem comprou o quê. O js/config.js
// ║  (navegador) tem preços e links; quem manda sobre acesso é aqui.
// ║
// ║  COMO PREENCHER: em cada produto da Hotmart, use `produtoIds` (o id numérico
// ║  que aparece em data.product.id do webhook) e/ou `ofertaCodigos` (o código da
// ║  oferta, em data.purchase.offer.code). Funciona dos dois jeitos, então tanto
// ║  faz criar 3 produtos separados ou 1 produto com 3 ofertas.
// ║
// ║  CAKTO: `caktoProdutoIds` (o id do produto, que aparece na URL do painel e em
// ║  data.product.id do webhook) e/ou `caktoOfertaIds` (o código da oferta, que
// ║  é a primeira parte do link pay.cakto.com.br/<oferta>_<checkout>). Todas as
// ║  ofertas de um mesmo produto (preço cheio, preço de upsell) liberam o mesmo.
// ╚══════════════════════════════════════════════════════════════════════════════

const ACESSOS = ['app_basico', 'raio_x', 'metodo', 'diagnostico'];

const PRODUTOS = [
  {
    // O produto vendido hoje: app + Raio-X da Fatura juntos, na Cakto.
    chave: 'completo',
    nome: 'Meu Balanço Completo (app + Raio-X)',
    produtoIds: [],
    ofertaCodigos: [],
    caktoProdutoIds: ['08d7ae3b-0e22-4ba9-9c34-85661afdca90'],
    // 3fnmyy9 = preço cheio (R$ 47) · cfoh852 = preço especial de upsell (R$ 37)
    // 3diijn4 = diferença para quem comprou Raio-X ou Método avulso (R$ 20). Não precisa estar
    // na lista: o caktoProdutoIds acima já libera qualquer oferta deste produto.
    caktoOfertaIds: ['3fnmyy9', 'cfoh852'],
    acessos: ['app_basico', 'raio_x'],
  },
  {
    chave: 'app_basico',
    nome: 'Meu Balanço (app)',
    // Produto que já existe e já vendeu.
    produtoIds: ['O106585271M', '106585271', 5886707],
    ofertaCodigos: [],
    caktoProdutoIds: [],
    caktoOfertaIds: [],
    acessos: ['app_basico'],
  },
  {
    chave: 'raio_x',
    nome: 'Raio-X da Fatura',
    produtoIds: [],            // ← preencher com o id do produto na Hotmart
    ofertaCodigos: ['raiox'],  // ← ou o código da oferta
    caktoProdutoIds: [],
    caktoOfertaIds: [],
    acessos: ['raio_x'],
  },
  {
    chave: 'metodo',
    nome: 'Método 30 dias',
    produtoIds: [],
    ofertaCodigos: ['metodo'],
    caktoProdutoIds: [],
    caktoOfertaIds: [],
    // O Método inclui o app, conforme a escada de produtos.
    acessos: ['metodo', 'app_basico'],
  },
  {
    chave: 'diagnostico',
    nome: 'Diagnóstico com especialista',
    produtoIds: [],
    ofertaCodigos: ['diagnostico'],
    caktoProdutoIds: [],
    caktoOfertaIds: [],
    // Se você decidir que o Diagnóstico também dá o app, acrescente
    // 'app_basico' aqui. Só isso.
    acessos: ['diagnostico'],
  },
];

// ── Eventos da Hotmart (nomes conforme a API 2.0.0) ──────────────────────────
// Confirmados na documentação oficial de webhooks de compra.
const EVENTOS_LIBERAM = [
  'PURCHASE_APPROVED',   // pagamento aprovado
  'PURCHASE_COMPLETE',   // compra concluída (fim da garantia)
];

const EVENTOS_REVOGAM = [
  'PURCHASE_REFUNDED',   // reembolso
  'PURCHASE_CHARGEBACK', // chargeback no cartão
  'PURCHASE_PROTEST',    // contestação — revoga por precaução
  'PURCHASE_CANCELED',   // compra cancelada
  'SUBSCRIPTION_CANCELLATION', // assinatura cancelada
];

// Recebidos e registrados, mas que NÃO mudam acesso. Listados explicitamente
// para que um evento novo da Hotmart apareça no log como "não mapeado" em vez
// de ser confundido com um destes.
const EVENTOS_IGNORADOS = [
  'PURCHASE_BILLET_PRINTED',      // boleto gerado, ainda não pago
  'PURCHASE_DELAYED',             // pagamento atrasado
  'PURCHASE_EXPIRED',             // boleto venceu sem pagamento
  'PURCHASE_OUT_OF_SHOPPING_CART',// carrinho abandonado
  'SWITCH_PLAN',                  // troca de plano
  'UPDATE_SUBSCRIPTION_CHARGE_DATE',
  'CLUB_FIRST_ACCESS',
  'CLUB_MODULE_COMPLETED',
];

// Aliases dos nomes curtos que a versão anterior deste webhook aceitava. Ficam
// aqui para nenhuma integração já configurada parar de funcionar.
const ALIAS_LIBERAM = ['APPROVED', 'COMPLETE', 'COMPLETED'];
const ALIAS_REVOGAM = ['REFUNDED', 'CHARGEBACK', 'CANCELED', 'CANCELLED', 'PURCHASE_CANCELLED'];

/**
 * Qual produto o payload representa. Devolve null quando não reconhece — e
 * então o webhook NÃO libera nada, em vez de chutar o produto mais provável.
 *
 * ORDEM IMPORTA, e é por isso que ela é explícita aqui:
 *   1. par (produto + oferta) — o mais específico que existe;
 *   2. só a oferta;
 *   3. só o id do produto.
 *
 * A oferta vem ANTES do id do produto de propósito. Se você criar as três
 * ofertas sob o produto que já existe (O106585271M, hoje mapeado em
 * `app_basico`), casar pelo id do produto primeiro identificaria TODA compra
 * como `app_basico`: quem pagasse o Método não receberia o acesso `metodo`, e
 * — pior — um reembolso do Método derrubaria o acesso ao app de quem comprou o
 * app separadamente. Com a oferta tendo precedência, "3 produtos" e "1 produto
 * com 3 ofertas" funcionam de verdade, como o cabeçalho deste arquivo promete.
 */
function identificarProduto({ produtoId, ofertaCodigo }) {
  const pid = produtoId == null ? null : String(produtoId).trim().toLowerCase();
  const oid = ofertaCodigo == null ? null : String(ofertaCodigo).trim().toLowerCase();
  const casa = (lista, valor) =>
    !!valor && lista.some(x => String(x).trim().toLowerCase() === valor);

  // 1. Produto E oferta batendo no mesmo item.
  for (const p of PRODUTOS) {
    if (casa(p.produtoIds, pid) && casa(p.ofertaCodigos, oid)) return p;
  }
  // 2. Oferta (mais específica que o produto).
  for (const p of PRODUTOS) {
    if (casa(p.ofertaCodigos, oid)) return p;
  }
  // 3. Id do produto.
  for (const p of PRODUTOS) {
    if (casa(p.produtoIds, pid)) return p;
  }
  return null;
}

/** 'liberar' | 'revogar' | 'ignorar' | 'desconhecido' */
function classificarEvento(evento) {
  const e = String(evento || '').toUpperCase().trim();
  if (!e) return 'desconhecido';
  if (EVENTOS_LIBERAM.includes(e) || ALIAS_LIBERAM.includes(e)) return 'liberar';
  if (EVENTOS_REVOGAM.includes(e) || ALIAS_REVOGAM.includes(e)) return 'revogar';
  if (EVENTOS_IGNORADOS.includes(e)) return 'ignorar';
  return 'desconhecido';
}

module.exports = {
  ACESSOS, PRODUTOS,
  EVENTOS_LIBERAM, EVENTOS_REVOGAM, EVENTOS_IGNORADOS,
  identificarProduto, classificarEvento,
};
