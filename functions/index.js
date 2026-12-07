// ── Cloud Functions do Meu Balanço ───────────────────────────────────────────
// A lógica do webhook vive em webhook-core.js (testável sem HTTP). Aqui fica só
// a casca: receber a requisição, chamar o núcleo, responder e registrar o log.
//
// Os segredos não ficam no código:
//   firebase functions:secrets:set CAKTO_WEBHOOK_SECRET   (Cakto — a que vende hoje)
//   firebase functions:secrets:set HOTMART_HOTTOK         (Hotmart — legado)

const { onRequest, onCall } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');

const { processarWebhook, processarWebhookCakto, COL_ENTITLEMENTS } = require('./webhook-core');
const { ACESSOS } = require('./produtos');

admin.initializeApp();
const db = admin.firestore();

const HOTMART_HOTTOK = defineSecret('HOTMART_HOTTOK');
const CAKTO_WEBHOOK_SECRET = defineSecret('CAKTO_WEBHOOK_SECRET');
const REGIAO = 'southamerica-east1';

exports.hotmartWebhook = onRequest(
  { secrets: [HOTMART_HOTTOK], region: REGIAO, cors: false, maxInstances: 10 },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }

    let r;
    try {
      r = await processarWebhook(
        // `query` não é repassada de propósito: o hottok deixou de ser aceito
        // por query string, porque a URL completa vai para os logs do Cloud Run.
        { headers: req.headers, body: req.body },
        {
          db,
          hottokEsperado: HOTMART_HOTTOK.value(),
          FieldValue: admin.firestore.FieldValue,
        }
      );
    } catch (e) {
      // 500 de propósito: a Hotmart reenvia, e a idempotência cuida de repetição.
      logger.error('Webhook falhou.', { erro: e && e.message });
      res.status(500).send('Internal Error');
      return;
    }

    // Nunca logar o payload inteiro nem o token: o payload tem dados pessoais.
    registrarResultado('Hotmart', r);

    res.status(r.status).send(r.corpo);
  }
);

// ── Webhook da Cakto ─────────────────────────────────────────────────────────
// URL: https://southamerica-east1-meu-balanco-bbedd.cloudfunctions.net/caktoWebhook
// Na Cakto: Integrações → Webhooks, só o produto Meu Balanço, eventos Compra
// aprovada, Reembolso e Chargeback, e a mesma chave secreta do secret acima.
//
// A Cakto trata QUALQUER resposta como entregue e não reenvia. Por isso o que
// não fecha (produto não mapeado, reembolso sem dono) vira registro em
// webhook_pendencias, e o log avisa com nível warn.
exports.caktoWebhook = onRequest(
  { secrets: [CAKTO_WEBHOOK_SECRET], region: REGIAO, cors: false, maxInstances: 10 },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }

    let r;
    try {
      r = await processarWebhookCakto(
        { body: req.body },
        {
          db,
          segredoEsperado: CAKTO_WEBHOOK_SECRET.value(),
          FieldValue: admin.firestore.FieldValue,
        }
      );
    } catch (e) {
      logger.error('Webhook Cakto falhou — confira o pedido no painel da Cakto.', { erro: e && e.message });
      res.status(500).send('Internal Error');
      return;
    }

    registrarResultado('Cakto', r);
    res.status(r.status).send(r.corpo);
  }
);

/** Log sem dado pessoal nem segredo, com warn no que precisa de olho humano. */
function registrarResultado(origem, r) {
  const log = {
    acao: r.acao, evento: r.evento, produto: r.produto,
    email: r.email ? mascarar(r.email) : undefined,
    idEvento: r.idEvento,
  };
  const precisaAtencao = ['produto-nao-mapeado', 'nao-mapeado',
    'revogacao-nao-resolvida', 'fora-de-ordem'];
  if (r.status >= 400 || precisaAtencao.includes(r.acao)) {
    logger.warn(`Webhook ${origem}: atenção — confira webhook_pendencias.`, log);
  } else {
    logger.info(`Webhook ${origem} processado.`, log);
  }
}

/** Esconde o miolo do e-mail no log: jo***@gmail.com */
function mascarar(email) {
  const [u, d] = String(email).split('@');
  if (!d) return '***';
  return `${u.slice(0, 2)}***@${d}`;
}

// ── Consulta de acesso ANTES de autenticar ───────────────────────────────────
// Usada só na tela de login, para orientar quem comprou e ainda não criou conta.
// Devolve um booleano genérico `temAlgumAcesso` em vez de dizer QUAL produto:
// é uma função pública, e detalhar o que um e-mail comprou é vazamento
// desnecessário (item 3 do SEGURANCA.md).
exports.verificarLiberacao = onCall(
  {
    region: REGIAO,
    // Ligue quando o App Check estiver em enforce (ver SEGURANCA.md item 2 e
    // APP_CHECK em js/config.js). Com `false`, o App Check é opcional.
    enforceAppCheck: false,
  },
  async (req) => {
    const email = String(req.data && req.data.email || '').toLowerCase().trim();
    if (!email || !email.includes('@') || email.length > 200) {
      return { liberado: false, temAlgumAcesso: false };
    }

    const doc = await db.collection(COL_ENTITLEMENTS).doc(email).get();
    const d = doc.exists ? (doc.data() || {}) : {};
    const temAlgumAcesso = ACESSOS.some(a => d[a] === true);

    // `liberado` mantido com o nome antigo para não quebrar cliente em cache.
    return { liberado: temAlgumAcesso, temAlgumAcesso };
  }
);

// Nota: não existe callable para "meus acessos". O cliente logado lê
// entitlements/{seu-email} direto, porque as Rules já permitem — uma Function a
// mais seria superfície exposta sem ganho. Ver js/lib/entitlements.js.
