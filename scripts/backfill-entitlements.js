#!/usr/bin/env node
// ── Migração: liberados → entitlements ───────────────────────────────────────
// A coleção antiga `liberados/{email}` guardava um booleano só. O modelo novo é
// `entitlements/{email}` com um booleano por produto. Este script converte cada
// `liberado: true` em `app_basico: true`, que é o que aquela compra dava.
//
// Seguro de rodar mais de uma vez: não sobrescreve acesso que já exista.
//
// COMO RODAR
//   Contra o emulador (teste, sem risco):
//     FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/backfill-entitlements.js --projeto demo-meubalanco
//   Contra produção (de verdade): precisa de credencial de admin
//     export GOOGLE_APPLICATION_CREDENTIALS=/caminho/chave-service-account.json
//     node scripts/backfill-entitlements.js --projeto meu-balanco-bbedd --confirmar
//
// Sem --confirmar, só mostra o que FARIA (simulação).

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const args = process.argv.slice(2);
const valor = (nome, padrao = null) => {
  const i = args.indexOf(nome);
  return i >= 0 && args[i + 1] ? args[i + 1] : padrao;
};
const projeto = valor('--projeto', process.env.GCLOUD_PROJECT || 'meu-balanco-bbedd');
const confirmar = args.includes('--confirmar');
const noEmulador = !!process.env.FIRESTORE_EMULATOR_HOST;

console.log(`\nBackfill liberados → entitlements`);
console.log(`  projeto : ${projeto}`);
console.log(`  destino : ${noEmulador ? 'EMULADOR (' + process.env.FIRESTORE_EMULATOR_HOST + ')' : 'PRODUÇÃO'}`);
console.log(`  modo    : ${confirmar ? 'GRAVANDO' : 'SIMULAÇÃO (use --confirmar para gravar)'}\n`);

const app = initializeApp(
  noEmulador ? { projectId: projeto } : { projectId: projeto, credential: applicationDefault() }
);
const db = getFirestore(app);

const snap = await db.collection('liberados').get();
if (snap.empty) {
  console.log('Nada em `liberados`. Nenhuma migração necessária.\n');
  process.exit(0);
}

let migrados = 0, pulados = 0, semAcesso = 0;

for (const doc of snap.docs) {
  const email = String(doc.id || '').toLowerCase().trim();
  const dados = doc.data() || {};

  if (dados.liberado !== true) {
    semAcesso += 1;
    console.log(`  –  ${email}  (liberado:${dados.liberado}) → nada a conceder`);
    continue;
  }

  const destino = db.collection('entitlements').doc(email);
  const atual = await destino.get();
  if (atual.exists && atual.data().app_basico === true) {
    pulados += 1;
    console.log(`  =  ${email}  já tem app_basico → mantido como está`);
    continue;
  }

  const payload = {
    email,
    app_basico: true,
    produtos: {
      app_basico: {
        ativo: true,
        acessos: ['app_basico'],
        nome: 'Meu Balanço (app)',
        ultimoEvento: 'MIGRACAO_LIBERADOS',
        atualizadoEm: new Date().toISOString(),
      },
    },
    historico: FieldValue.arrayUnion({
      evento: 'MIGRACAO_LIBERADOS', produto: 'app_basico', acao: 'liberou',
      em: new Date().toISOString(),
    }),
    atualizadoEm: FieldValue.serverTimestamp(),
  };

  if (confirmar) {
    await destino.set(payload, { merge: true });
  }
  migrados += 1;
  console.log(`  ✓  ${email}  → app_basico${confirmar ? '' : ' (simulado)'}`);
}

console.log(`\nResumo: ${migrados} migrados, ${pulados} já ok, ${semAcesso} sem acesso a conceder.`);
if (!confirmar) console.log('Simulação. Rode de novo com --confirmar para gravar.\n');
else console.log('Concluído.\n');
process.exit(0);
