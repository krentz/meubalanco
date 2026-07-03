// ── Webhook da Hotmart (Etapa 3) ──────────────────────────────────────────────
// Recebe o POST da Hotmart a cada evento de compra, valida a origem pelo Hottok
// e marca/desmarca o e-mail do comprador como liberado no Firestore.
//
// Coleção: liberados/{email}  →  { email, liberado: bool, status, updatedAt, ... }
//
// O Hottok é guardado como secret (não fica no código):
//   firebase functions:secrets:set HOTMART_HOTTOK

const { onRequest, onCall } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();

const HOTMART_HOTTOK = defineSecret('HOTMART_HOTTOK');

// Eventos que LIBERAM o acesso.
const APPROVED = new Set([
  'PURCHASE_APPROVED', 'PURCHASE_COMPLETE', 'APPROVED', 'COMPLETE', 'COMPLETED'
]);
// Eventos que REVOGAM o acesso (reembolso, chargeback, cancelamento, assinatura cancelada).
const REVOKED = new Set([
  'PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK', 'PURCHASE_CANCELED', 'PURCHASE_CANCELLED',
  'REFUNDED', 'CHARGEBACK', 'CANCELED', 'CANCELLED', 'SUBSCRIPTION_CANCELLATION'
]);

// Extrai o e-mail do comprador cobrindo os formatos de payload da Hotmart (v1 e v2).
function extractEmail(body) {
  const candidates = [
    body?.data?.buyer?.email,
    body?.data?.subscriber?.email,
    body?.buyer?.email,
    body?.email,
    body?.subscriber_email
  ];
  const email = candidates.find(e => typeof e === 'string' && e.includes('@'));
  return email ? email.toLowerCase().trim() : null;
}

// Extrai o status/evento da compra cobrindo os formatos da Hotmart.
function extractStatus(body) {
  const raw = body?.event || body?.data?.purchase?.status || body?.status || body?.data?.status || '';
  return String(raw).toUpperCase().trim();
}

exports.hotmartWebhook = onRequest(
  { secrets: [HOTMART_HOTTOK], region: 'southamerica-east1', cors: false },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }

    // 1. Valida a origem: o Hottok deve bater com o secret.
    const expected = HOTMART_HOTTOK.value();
    const received =
      req.get('X-Hotmart-Hottok') ||
      req.get('X-HOTMART-HOTTOK') ||
      req.query.hottok ||
      req.body?.hottok;

    if (!expected || received !== expected) {
      logger.warn('Webhook rejeitado: hottok inválido ou ausente.');
      res.status(401).send('Unauthorized');
      return;
    }

    // 2. Interpreta o payload.
    const body = req.body || {};
    const email = extractEmail(body);
    const status = extractStatus(body);

    if (!email) {
      logger.error('Webhook sem e-mail de comprador identificável.', { status });
      res.status(400).send('No buyer email');
      return;
    }

    let liberado;
    if (APPROVED.has(status)) liberado = true;
    else if (REVOKED.has(status)) liberado = false;
    else {
      // Status desconhecido: não altera liberação, mas registra pra ajustarmos depois.
      logger.info('Status não mapeado (ignorado para liberação).', { email, status });
      res.status(200).send('OK (status não mapeado)');
      return;
    }

    // 3. Grava a liberação. (Admin SDK ignora as Security Rules.)
    await db.collection('liberados').doc(email).set({
      email,
      liberado,
      status,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });

    logger.info('Liberação atualizada.', { email, liberado, status });
    res.status(200).send('OK');
  }
);

// ── Verificação de liberação (usada pela tela de login, ANTES de autenticar) ──
// As Security Rules bloqueiam a leitura anônima da coleção 'liberados'. Esta
// callable pública recebe { email } e devolve só { liberado: bool } — não expõe
// o documento inteiro nem permite listar. Serve pra orientar quem já comprou mas
// ainda não criou conta ("seu acesso está liberado, só falta cadastrar").
exports.verificarLiberacao = onCall(
  { region: 'southamerica-east1' },
  async (req) => {
    const email = String(req.data?.email || '').toLowerCase().trim();
    if (!email || !email.includes('@')) return { liberado: false };
    const doc = await db.collection('liberados').doc(email).get();
    return { liberado: doc.exists && doc.data().liberado === true };
  }
);
