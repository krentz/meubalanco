// ── Núcleo dos webhooks de venda (Hotmart e Cakto) ──────────────────────────
// Separado de index.js para ser testável: recebe headers, corpo e um `db`, e
// devolve { status, corpo, acao }. Sem nada de HTTP aqui dentro.
//
// Cada plataforma tem só a sua porta de entrada (validar o segredo e traduzir
// o corpo): processarWebhook (Hotmart) e processarWebhookCakto (cakto.js faz a
// tradução). As duas chamam aplicarEvento(), onde mora TODA a regra de acesso.
//
// PRINCÍPIO QUE GOVERNA ESTE ARQUIVO: as duas direções têm risco assimétrico.
//   • Falhar ao LIBERAR  → cliente sem acesso. Ele reclama, você conserta.
//   • Falhar ao REVOGAR  → reembolsado com acesso vitalício, e ninguém descobre.
// Por isso liberação falha fechada e silenciosa, enquanto revogação que não
// pode ser concluída NUNCA devolve 200: devolve erro para a Hotmart reenviar e
// registra pendência para alguém olhar.

const crypto = require('crypto');
const { ACESSOS, PRODUTOS, identificarProduto, classificarEvento } = require('./produtos');
const { normalizarCakto } = require('./cakto');

const COL_ENTITLEMENTS = 'entitlements';
const COL_EVENTOS = 'webhook_eventos';
const COL_TRANSACOES = 'webhook_transacoes';
const COL_PENDENCIAS = 'webhook_pendencias';
const MAX_HISTORICO = 50;

/** Comparação que não vaza o tamanho do acerto pelo tempo de resposta. */
function tokensIguais(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a.trim()).digest();
  const hb = crypto.createHash('sha256').update(b.trim()).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Lê o hottok do header ou do corpo.
 *
 * NÃO aceita por query string de propósito: o Cloud Functions/Cloud Run
 * registra a URL completa nos logs de requisição, então um hottok em
 * `?hottok=...` fica gravado em texto claro em todo log do projeto — e com o
 * hottok em mãos qualquer pessoa forja uma liberação.
 */
function extrairHottok({ headers = {}, body = {} }) {
  const h = {};
  for (const [k, v] of Object.entries(headers)) h[String(k).toLowerCase()] = v;
  return h['x-hotmart-hottok'] || body.hottok || null;
}

/** Caminha por um objeto sem explodir em caminho inexistente. */
const pegar = (obj, caminho) =>
  caminho.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

function extrairEmail(body) {
  const candidatos = [
    'data.buyer.email', 'data.subscriber.email', 'data.subscription.subscriber.email',
    'buyer.email', 'email', 'subscriber_email',
  ].map(c => pegar(body, c));
  const email = candidatos.find(e => typeof e === 'string' && e.includes('@'));
  return email ? email.toLowerCase().trim() : null;
}

function extrairEvento(body) {
  const bruto = pegar(body, 'event') || pegar(body, 'data.purchase.status') ||
                pegar(body, 'status') || pegar(body, 'data.status') || '';
  return String(bruto).toUpperCase().trim();
}

/**
 * Identificador do EVENTO (não da compra).
 *
 * CUIDADO: `data.purchase.transaction` é o MESMO valor no PURCHASE_APPROVED e
 * no PURCHASE_REFUNDED da mesma compra. Usá-lo cru como chave de idempotência
 * fazia o reembolso ser descartado como "evento repetido" — o cliente ficava
 * com acesso para sempre e a Hotmart recebia 200, então nunca reenviava.
 * Por isso a chave sempre carrega o nome do evento junto (ver chaveEvento).
 */
function extrairIdEvento(body) {
  const doEnvelope = pegar(body, 'id') || pegar(body, 'event_id');
  if (doEnvelope) return { id: String(doEnvelope).trim(), origem: 'envelope' };
  const daTransacao = pegar(body, 'data.purchase.transaction') || pegar(body, 'transaction');
  if (daTransacao) return { id: String(daTransacao).trim(), origem: 'transacao' };
  return { id: null, origem: null };
}

/** Chave de idempotência: identifica o evento, não a compra. */
function chaveEvento(idEvento, evento) {
  if (!idEvento) return null;
  return `${idEvento}__${evento}`;
}

/**
 * Momento em que a Hotmart gerou o evento, em ms. Serve para descartar evento
 * fora de ordem: sem isso, um PURCHASE_APPROVED reenviado DEPOIS de um
 * reembolso já processado ressuscitaria o acesso permanentemente.
 */
function extrairTimestampEvento(body) {
  const candidatos = [
    pegar(body, 'creation_date'),
    pegar(body, 'data.purchase.order_date'),
    pegar(body, 'data.purchase.approved_date'),
  ];
  for (const c of candidatos) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function extrairProdutoOferta(body) {
  return {
    produtoId: pegar(body, 'data.product.id') ?? pegar(body, 'data.product.ucode') ??
               pegar(body, 'prod') ?? pegar(body, 'product_id') ?? null,
    ofertaCodigo: pegar(body, 'data.purchase.offer.code') ??
                  pegar(body, 'data.offer.code') ?? pegar(body, 'off') ?? null,
    transacao: pegar(body, 'data.purchase.transaction') ?? pegar(body, 'transaction') ?? null,
  };
}

/**
 * Recalcula os booleanos de acesso a partir dos produtos ativos.
 *
 * Consulta o mapeamento ATUAL em produtos.js em vez de confiar na cópia que
 * ficou gravada no evento. Assim, acrescentar um acesso a um produto (ex.: dar
 * `app_basico` a quem compra o Diagnóstico) passa a valer para quem já comprou,
 * sem precisar de backfill. Cai na cópia gravada se o produto saiu do config.
 */
function recalcularAcessos(produtos) {
  const flags = {};
  for (const a of ACESSOS) flags[a] = false;

  for (const [chave, p] of Object.entries(produtos || {})) {
    if (!p || p.ativo !== true) continue;
    const atual = PRODUTOS.find(x => x.chave === chave);
    const acessos = (atual && atual.acessos) || p.acessos || [];
    for (const a of acessos) {
      if (ACESSOS.includes(a)) flags[a] = true;
    }
  }
  return flags;
}

/**
 * Processa um webhook.
 * @param {object} req   { headers, body }
 * @param {object} deps  { db, hottokEsperado, agora, FieldValue }
 */
async function processarWebhook(req, { db, hottokEsperado, agora = () => new Date(), FieldValue }) {
  const { headers = {}, body = {} } = req || {};

  // 1. Token. Sem token configurado, o webhook recusa tudo — nunca abre sozinho.
  if (!hottokEsperado) {
    return { status: 500, corpo: 'Webhook sem HOTMART_HOTTOK configurado.', acao: 'erro-config' };
  }
  const recebido = extrairHottok({ headers, body });
  if (!recebido || !tokensIguais(recebido, hottokEsperado)) {
    return { status: 401, corpo: 'Unauthorized', acao: 'token-invalido' };
  }

  // 2. Interpretação: formato da Hotmart → evento interno.
  const evento = extrairEvento(body);
  const { id: idEvento, origem: origemId } = extrairIdEvento(body);
  const { produtoId, ofertaCodigo, transacao } = extrairProdutoOferta(body);
  return aplicarEvento({
    evento,
    classe: classificarEvento(evento),
    email: extrairEmail(body),
    idEvento, origemId, produtoId, ofertaCodigo, transacao,
    timestampEvento: extrairTimestampEvento(body),
    produto: identificarProduto({ produtoId, ofertaCodigo }),
  }, { db, agora, FieldValue });
}

/**
 * Processa um webhook da Cakto.
 *
 * A Cakto manda o segredo no corpo (`secret`). Sem segredo configurado no
 * servidor, recusa tudo — o webhook nunca abre sozinho.
 *
 * @param {object} req   { body }
 * @param {object} deps  { db, segredoEsperado, agora, FieldValue }
 */
async function processarWebhookCakto(req, { db, segredoEsperado, agora = () => new Date(), FieldValue }) {
  const { body = {} } = req || {};

  if (!segredoEsperado) {
    return { status: 500, corpo: 'Webhook sem CAKTO_WEBHOOK_SECRET configurado.', acao: 'erro-config' };
  }
  const recebido = body && typeof body.secret === 'string' ? body.secret : null;
  if (!recebido || !tokensIguais(recebido, segredoEsperado)) {
    return { status: 401, corpo: 'Unauthorized', acao: 'token-invalido' };
  }

  return aplicarEvento(normalizarCakto(body), { db, agora, FieldValue });
}

/**
 * Aplica um evento JÁ INTERPRETADO, venha da Hotmart ou da Cakto.
 *
 * @param {object} ev { evento, classe ('liberar'|'revogar'|'ignorar'|'desconhecido'),
 *   email, idEvento, origemId, produtoId, ofertaCodigo, transacao,
 *   timestampEvento, produto (item de PRODUTOS ou null) }
 * @param {object} deps { db, agora, FieldValue }
 */
async function aplicarEvento(ev, { db, agora = () => new Date(), FieldValue }) {
  const {
    evento, classe, email, idEvento, origemId,
    produtoId, ofertaCodigo, transacao, timestampEvento,
  } = ev;

  if (classe === 'ignorar') {
    return { status: 200, corpo: 'OK (evento sem efeito em acesso)', acao: 'ignorado', evento };
  }

  if (classe === 'desconhecido') {
    // 200 para não entrar em loop de reenvio infinito — MAS registra pendência.
    // A lista de eventos é fixa e a plataforma pode criar nomes novos; se um deles
    // for de cancelamento, engolir calado significa acesso pago mantido.
    await registrarPendencia(db, FieldValue, agora, {
      motivo: 'evento-nao-mapeado', evento, email, transacao, produtoId, ofertaCodigo, idEvento,
    });
    return { status: 200, corpo: 'OK (evento não mapeado — registrado para revisão)', acao: 'nao-mapeado', evento };
  }

  if (!email) {
    return { status: 400, corpo: 'No buyer email', acao: 'sem-email', evento };
  }

  const liberar = classe === 'liberar';
  let produto = ev.produto || null;

  // 3. Produto desconhecido: as duas direções recebem tratamento diferente.
  if (!produto) {
    if (liberar) {
      // Não chutamos qual produto é: liberar errado dá acesso de graça.
      await registrarPendencia(db, FieldValue, agora, {
        motivo: 'produto-nao-mapeado-liberacao', evento, email, transacao, produtoId, ofertaCodigo, idEvento,
      });
      return {
        status: 200,
        corpo: 'OK (produto não mapeado — nenhum acesso alterado)',
        acao: 'produto-nao-mapeado', evento, email, produtoId, ofertaCodigo,
      };
    }

    // REVOGAÇÃO sem produto reconhecido. Devolver 200 aqui deixaria o
    // reembolsado com acesso e a Hotmart nunca reenviaria. Tenta resolver pela
    // transação e, se não der, devolve erro para ser reenviado (a Hotmart
    // reenvia; a Cakto não, e aí a pendência registrada é o que avisa).
    const porTransacao = await resolverPorTransacao(db, transacao);
    if (!porTransacao) {
      await registrarPendencia(db, FieldValue, agora, {
        motivo: 'revogacao-sem-produto', evento, email, transacao, produtoId, ofertaCodigo, idEvento,
      });
      return {
        status: 500,
        corpo: 'Revogação sem produto identificável — registrada como pendência para reenvio.',
        acao: 'revogacao-nao-resolvida', evento, email, transacao,
      };
    }
    produto = PRODUTOS.find(p => p.chave === porTransacao.produto) || null;
    if (!produto) {
      await registrarPendencia(db, FieldValue, agora, {
        motivo: 'revogacao-produto-fora-do-config', evento, email, transacao, idEvento,
        produtoRegistrado: porTransacao.produto,
      });
      return {
        status: 500, corpo: 'Produto da transação não está no mapeamento atual.',
        acao: 'revogacao-nao-resolvida', evento, email, transacao,
      };
    }
  }

  // 4. E-mail de destino. Numa revogação, o e-mail do payload pode divergir do
  // usado na compra (buyer × subscriber, ou troca de e-mail na Hotmart). Nesse
  // caso gravaríamos `ativo:false` num documento novo e vazio, devolvendo
  // "revogou" com o acesso original intacto. A transação é a âncora confiável.
  let emailDestino = email;
  if (!liberar && transacao) {
    const porTransacao = await resolverPorTransacao(db, transacao);
    if (porTransacao && porTransacao.email && porTransacao.email !== email) {
      emailDestino = porTransacao.email;
    }
  }

  // 5. Idempotência + gravação, numa transação só.
  const chave = chaveEvento(idEvento, evento);
  const refEnt = db.collection(COL_ENTITLEMENTS).doc(emailDestino);
  const refEvt = chave ? db.collection(COL_EVENTOS).doc(chave) : null;
  const refTrx = transacao ? db.collection(COL_TRANSACOES).doc(String(transacao)) : null;

  const resultado = await db.runTransaction(async (tx) => {
    if (refEvt) {
      const jaVisto = await tx.get(refEvt);
      if (jaVisto.exists) return { repetido: true };
    }

    const atual = await tx.get(refEnt);
    const dados = atual.exists ? (atual.data() || {}) : {};
    const produtos = { ...(dados.produtos || {}) };
    const anterior = produtos[produto.chave];

    // Evento fora de ordem: nunca deixa um evento antigo sobrescrever um novo.
    if (anterior && timestampEvento && anterior.eventoEm && timestampEvento < anterior.eventoEm) {
      return { foraDeOrdem: true, aplicado: anterior.ativo };
    }

    produtos[produto.chave] = {
      ativo: liberar,
      acessos: produto.acessos,
      nome: produto.nome,
      ultimoEvento: evento,
      atualizadoEm: agora().toISOString(),
      ...(timestampEvento ? { eventoEm: timestampEvento } : {}),
      ...(transacao ? { transacao: String(transacao) } : {}),
    };

    const flags = recalcularAcessos(produtos);

    const historico = [
      {
        evento, produto: produto.chave, acao: liberar ? 'liberou' : 'revogou',
        em: agora().toISOString(),
        ...(idEvento ? { idEvento: String(idEvento) } : {}),
        ...(transacao ? { transacao: String(transacao) } : {}),
      },
      ...(Array.isArray(dados.historico) ? dados.historico : []),
    ].slice(0, MAX_HISTORICO);

    tx.set(refEnt, {
      email: emailDestino,
      ...flags,
      produtos,
      historico,
      atualizadoEm: FieldValue ? FieldValue.serverTimestamp() : agora().toISOString(),
    }, { merge: true });

    if (refEvt) {
      tx.set(refEvt, {
        chave, idEvento: idEvento ? String(idEvento) : null, origemId,
        evento, email: emailDestino, produto: produto.chave,
        processadoEm: FieldValue ? FieldValue.serverTimestamp() : agora().toISOString(),
      });
    }

    // Índice transação → (e-mail, produto). É o que permite achar o
    // entitlement certo num reembolso cujo e-mail ou produto venha diferente.
    if (refTrx && liberar) {
      tx.set(refTrx, {
        transacao: String(transacao), email: emailDestino, produto: produto.chave,
        atualizadoEm: FieldValue ? FieldValue.serverTimestamp() : agora().toISOString(),
      }, { merge: true });
    }

    return { repetido: false, flags };
  });

  if (resultado.repetido) {
    return { status: 200, corpo: 'OK (evento repetido, já processado)', acao: 'repetido', evento, email: emailDestino, idEvento };
  }
  if (resultado.foraDeOrdem) {
    return {
      status: 200, corpo: 'OK (evento mais antigo que o já aplicado — ignorado)',
      acao: 'fora-de-ordem', evento, email: emailDestino, idEvento,
    };
  }

  return {
    status: 200,
    corpo: 'OK',
    acao: liberar ? 'liberou' : 'revogou',
    evento, email: emailDestino, produto: produto.chave, acessos: resultado.flags, idEvento,
  };
}

/** Consulta o índice transação → (e-mail, produto). */
async function resolverPorTransacao(db, transacao) {
  if (!transacao) return null;
  try {
    const doc = await db.collection(COL_TRANSACOES).doc(String(transacao)).get();
    return doc.exists ? (doc.data() || null) : null;
  } catch (e) { return null; }
}

/**
 * Registra algo que precisa de olho humano. É o contrapeso de todo 200 que o
 * webhook devolve sem alterar acesso: sem isto, o dono só descobriria por
 * reclamação de cliente.
 */
async function registrarPendencia(db, FieldValue, agora, dados) {
  try {
    await db.collection(COL_PENDENCIAS).add({
      ...Object.fromEntries(Object.entries(dados).filter(([, v]) => v != null)),
      criadoEm: FieldValue ? FieldValue.serverTimestamp() : agora().toISOString(),
      resolvido: false,
    });
  } catch (e) {
    // Não derruba o processamento por falha de log.
  }
}

module.exports = {
  processarWebhook, processarWebhookCakto, aplicarEvento,
  recalcularAcessos, tokensIguais, chaveEvento,
  extrairEmail, extrairEvento, extrairIdEvento, extrairProdutoOferta, extrairHottok,
  extrairTimestampEvento,
  COL_ENTITLEMENTS, COL_EVENTOS, COL_TRANSACOES, COL_PENDENCIAS,
};
