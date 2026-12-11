// Firestore Security Rules contra o emulador.
// Objetivo: provar que burlar a tela pelo DevTools NÃO funciona. Cada teste
// fala direto com o Firestore, sem passar pela interface — é exatamente o que
// alguém faria no console do navegador.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, collectionGroup, getDocs, query,
} from 'firebase/firestore';

const PROJETO = 'demo-meubalanco';
const ADMIN = 'krentz.rafael@gmail.com';
let env;

const raiz = path.join(import.meta.dirname, '../..');

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJETO,
    firestore: {
      rules: fs.readFileSync(path.join(raiz, 'firestore.rules'), 'utf8'),
      host: '127.0.0.1', port: 8080,
    },
  });
});

afterAll(async () => { if (env) await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

/** Contexto de um usuário logado, com e-mail verificado por padrão. */
function usuario(uid, email, { verificado = true } = {}) {
  return env.authenticatedContext(uid, { email, email_verified: verificado });
}

/** Semeia o doc de acessos como o webhook faria (Admin SDK ignora as rules). */
async function darAcesso(email, acessos) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = { email: email.toLowerCase() };
    for (const a of ['app_basico', 'raio_x', 'metodo', 'diagnostico']) d[a] = acessos.includes(a);
    await setDoc(doc(ctx.firestore(), 'entitlements', email.toLowerCase()), d);
  });
}

async function semear(caminho, dados) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), caminho), dados);
  });
}

const dadosDoMes = { json: '[{"tipo":"e","descricao":"Salário","valor":5000}]', updatedAt: 1 };

describe('ninguém sem login acessa nada', () => {
  it('visitante anônimo não lê dados de usuário', async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'users/alguem/data/mb_2026_0')));
  });

  it('visitante anônimo não grava dados de usuário', async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(db, 'users/alguem/data/mb_2026_0'), dadosDoMes));
  });

  it('visitante anônimo não lê a coleção de acessos', async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'entitlements/cliente@exemplo.test')));
  });
});

describe('a dívida do SEGURANCA.md: gravar exige acesso comprado', () => {
  it('logado SEM compra não consegue gravar — é isto que o DevTools não burla', async () => {
    const email = 'sem-compra@exemplo.test';
    const db = usuario('uid-sem', email).firestore();
    await assertFails(setDoc(doc(db, 'users/uid-sem/data/mb_2026_0'), dadosDoMes));
  });

  it('logado SEM compra não grava nem criando o doc de acessos na mão', async () => {
    const email = 'esperto@exemplo.test';
    const ctx = usuario('uid-esperto', email);
    const db = ctx.firestore();
    // Tentativa óbvia: me auto-libero e depois gravo.
    await assertFails(setDoc(doc(db, 'entitlements', email), { app_basico: true }));
    await assertFails(setDoc(doc(db, 'users/uid-esperto/data/mb_2026_0'), dadosDoMes));
  });

  it('logado SEM compra não grava nem usando a coleção legada liberados', async () => {
    const email = 'legado-esperto@exemplo.test';
    const db = usuario('uid-le', email).firestore();
    await assertFails(setDoc(doc(db, 'liberados', email), { liberado: true }));
    await assertFails(setDoc(doc(db, 'users/uid-le/data/mb_2026_0'), dadosDoMes));
  });

  it('COM app_basico, grava normalmente', async () => {
    const email = 'cliente@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-ok', email).firestore();
    await assertSucceeds(setDoc(doc(db, 'users/uid-ok/data/mb_2026_0'), dadosDoMes));
  });

  it('perder o acesso (reembolso) impede novas gravações', async () => {
    const email = 'reembolsado@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-reemb', email).firestore();
    await assertSucceeds(setDoc(doc(db, 'users/uid-reemb/data/mb_2026_0'), dadosDoMes));

    await darAcesso(email, []); // webhook de reembolso
    await assertFails(setDoc(doc(db, 'users/uid-reemb/data/mb_2026_1'), dadosDoMes));
  });

  it('mas continua LENDO e exportando o que ela mesma digitou', async () => {
    const email = 'reembolsado2@exemplo.test';
    await semear('users/uid-r2/data/mb_2026_0', dadosDoMes);
    await darAcesso(email, []);
    const db = usuario('uid-r2', email).firestore();
    await assertSucceeds(getDoc(doc(db, 'users/uid-r2/data/mb_2026_0')));
  });
});

describe('isolamento entre usuários', () => {
  it('cliente pagante não lê os dados de outro usuário', async () => {
    await semear('users/vitima/data/mb_2026_0', dadosDoMes);
    const email = 'curioso@exemplo.test';
    await darAcesso(email, ['app_basico', 'metodo', 'raio_x', 'diagnostico']);
    const db = usuario('uid-curioso', email).firestore();
    await assertFails(getDoc(doc(db, 'users/vitima/data/mb_2026_0')));
  });

  it('cliente pagante não grava nos dados de outro usuário', async () => {
    const email = 'curioso2@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-c2', email).firestore();
    await assertFails(setDoc(doc(db, 'users/vitima/data/mb_2026_0'), dadosDoMes));
  });

  it('não lê o documento de acessos de outra pessoa', async () => {
    await darAcesso('outra@exemplo.test', ['metodo']);
    const db = usuario('uid-x', 'eu@exemplo.test').firestore();
    await assertFails(getDoc(doc(db, 'entitlements/outra@exemplo.test')));
  });

  it('lê o próprio documento de acessos (a interface precisa)', async () => {
    const email = 'eu2@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-eu2', email).firestore();
    await assertSucceeds(getDoc(doc(db, 'entitlements', email)));
  });
});

describe('e-mail não verificado não herda compra alheia', () => {
  it('conta não verificada com o e-mail liberado NÃO grava', async () => {
    // Cenário de ataque: sei que fulano@ comprou, crio conta com o e-mail dele
    // e não confirmo. Sem email_verified, as rules recusam.
    const email = 'fulano@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-impostor', email, { verificado: false }).firestore();
    await assertFails(setDoc(doc(db, 'users/uid-impostor/data/mb_2026_0'), dadosDoMes));
  });

  it('conta não verificada não lê o conteúdo pago do Método', async () => {
    const email = 'fulano2@exemplo.test';
    await darAcesso(email, ['metodo']);
    await semear(`users/uid-imp2/metodo/progresso`, { semana: 2 });
    const db = usuario('uid-imp2', email, { verificado: false }).firestore();
    await assertFails(getDoc(doc(db, 'users/uid-imp2/metodo/progresso')));
  });

  it('depois de verificar o e-mail, passa a gravar', async () => {
    const email = 'fulano3@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-verif', email, { verificado: true }).firestore();
    await assertSucceeds(setDoc(doc(db, 'users/uid-verif/data/mb_2026_0'), dadosDoMes));
  });
});

describe('cada acesso abre só o que deve', () => {
  // O Método não entra aqui: desde 11/12/2026 ele vem junto com o app_basico
  // (teste próprio logo abaixo).
  const ALVOS = [
    { nome: 'Raio-X',      caminho: 'raiox/rel1',             exige: 'raio_x' },
    { nome: 'Diagnóstico', caminho: 'diagnosticos/d1',        exige: 'diagnostico' },
  ];

  for (const alvo of ALVOS) {
    it(`${alvo.nome}: quem tem só app_basico não lê nem grava`, async () => {
      const email = `so-app-${alvo.exige}@exemplo.test`;
      await darAcesso(email, ['app_basico']);
      const uid = 'uid-soapp-' + alvo.exige;
      await semear(`users/${uid}/${alvo.caminho}`, { x: 1 });
      const db = usuario(uid, email).firestore();
      await assertFails(getDoc(doc(db, `users/${uid}/${alvo.caminho}`)));
      await assertFails(setDoc(doc(db, `users/${uid}/${alvo.caminho}`), { x: 2 }));
    });

    it(`${alvo.nome}: quem tem ${alvo.exige} lê e grava`, async () => {
      const email = `com-${alvo.exige}@exemplo.test`;
      await darAcesso(email, [alvo.exige]);
      const uid = 'uid-com-' + alvo.exige;
      const db = usuario(uid, email).firestore();
      await assertSucceeds(setDoc(doc(db, `users/${uid}/${alvo.caminho}`), { x: 1 }));
      await assertSucceeds(getDoc(doc(db, `users/${uid}/${alvo.caminho}`)));
    });
  }

  it('Método: quem tem app_basico (Completo) lê e grava o progresso', async () => {
    const email = 'completo-metodo@exemplo.test';
    await darAcesso(email, ['app_basico', 'raio_x']);
    const db = usuario('uid-cm', email).firestore();
    await assertSucceeds(setDoc(doc(db, 'users/uid-cm/metodo/progresso'), { semana: 1 }));
    await assertSucceeds(getDoc(doc(db, 'users/uid-cm/metodo/progresso')));
  });

  it('Método: quem tem só raio_x não lê nem grava', async () => {
    const email = 'so-raiox-metodo@exemplo.test';
    await darAcesso(email, ['raio_x']);
    await semear('users/uid-srm/metodo/progresso', { x: 1 });
    const db = usuario('uid-srm', email).firestore();
    await assertFails(getDoc(doc(db, 'users/uid-srm/metodo/progresso')));
    await assertFails(setDoc(doc(db, 'users/uid-srm/metodo/progresso'), { x: 2 }));
  });

  it('Método: quem tem só metodo lê e grava', async () => {
    const email = 'so-metodo@exemplo.test';
    await darAcesso(email, ['metodo']);
    const db = usuario('uid-sm', email).firestore();
    await assertSucceeds(setDoc(doc(db, 'users/uid-sm/metodo/progresso'), { x: 1 }));
    await assertSucceeds(getDoc(doc(db, 'users/uid-sm/metodo/progresso')));
  });

  it('comprar o Raio-X NÃO dá acesso ao app (é a porta de entrada)', async () => {
    const email = 'so-raiox@exemplo.test';
    await darAcesso(email, ['raio_x']);
    const db = usuario('uid-sr', email).firestore();
    await assertFails(setDoc(doc(db, 'users/uid-sr/data/mb_2026_0'), dadosDoMes));
  });

  it('comprar o Método dá acesso ao app também', async () => {
    // O webhook grava app_basico junto, conforme functions/produtos.js.
    const email = 'metodo-completo@exemplo.test';
    await darAcesso(email, ['metodo', 'app_basico']);
    const db = usuario('uid-mc', email).firestore();
    await assertSucceeds(setDoc(doc(db, 'users/uid-mc/data/mb_2026_0'), dadosDoMes));
    await assertSucceeds(setDoc(doc(db, 'users/uid-mc/metodo/progresso'), { semana: 1 }));
  });

  it('quem não tem nada não lê nenhum conteúdo pago', async () => {
    const email = 'nada@exemplo.test';
    await darAcesso(email, []);
    const db = usuario('uid-nada', email).firestore();
    for (const c of ['metodo/progresso', 'raiox/rel1', 'diagnosticos/d1']) {
      await assertFails(getDoc(doc(db, `users/uid-nada/${c}`)));
    }
  });

  it('sem documento de acessos nenhum (nunca comprou), tudo é negado', async () => {
    const db = usuario('uid-inex', 'inexistente@exemplo.test').firestore();
    await assertFails(setDoc(doc(db, 'users/uid-inex/data/mb_2026_0'), dadosDoMes));
    await assertFails(getDoc(doc(db, 'users/uid-inex/metodo/progresso')));
  });
});

describe('configuração do próprio usuário', () => {
  it('o dono grava as próprias regras de categorização', async () => {
    const email = 'cfg@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-cfg', email).firestore();
    await assertSucceeds(setDoc(doc(db, 'users/uid-cfg/config/categorias'), { regras: [] }));
  });

  it('outra pessoa não mexe na configuração alheia', async () => {
    const email = 'cfg2@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-cfg2', email).firestore();
    await assertFails(setDoc(doc(db, 'users/uid-outro/config/categorias'), { regras: [] }));
  });
});

describe('diagnóstico e área administrativa', () => {
  it('o admin lê o diagnóstico de qualquer cliente', async () => {
    await semear('users/uid-cli/diagnosticos/d1', { status: 'enviado', criadoEm: 1 });
    const db = usuario('uid-admin', ADMIN).firestore();
    await assertSucceeds(getDoc(doc(db, 'users/uid-cli/diagnosticos/d1')));
  });

  it('o admin lista todos os diagnósticos por grupo de coleção', async () => {
    await semear('users/uid-a/diagnosticos/d1', { status: 'enviado', criadoEm: 1 });
    await semear('users/uid-b/diagnosticos/d2', { status: 'enviado', criadoEm: 2 });
    const db = usuario('uid-admin', ADMIN).firestore();
    const snap = await assertSucceeds(getDocs(query(collectionGroup(db, 'diagnosticos'))));
    expect(snap.size).toBe(2);
  });

  it('cliente pagante NÃO lista os diagnósticos dos outros', async () => {
    await semear('users/uid-a/diagnosticos/d1', { status: 'enviado' });
    const email = 'cli-diag@exemplo.test';
    await darAcesso(email, ['diagnostico']);
    const db = usuario('uid-cli-diag', email).firestore();
    await assertFails(getDocs(query(collectionGroup(db, 'diagnosticos'))));
  });

  it('admin com e-mail não verificado não é admin', async () => {
    await semear('users/uid-cli/diagnosticos/d1', { status: 'enviado' });
    const db = usuario('uid-fake-admin', ADMIN, { verificado: false }).firestore();
    await assertFails(getDoc(doc(db, 'users/uid-cli/diagnosticos/d1')));
  });

  it('ninguém apaga diagnóstico — é registro de serviço prestado', async () => {
    const email = 'diag-del@exemplo.test';
    await darAcesso(email, ['diagnostico']);
    await semear('users/uid-dd/diagnosticos/d1', { status: 'enviado' });
    const db = usuario('uid-dd', email).firestore();
    await assertFails(deleteDoc(doc(db, 'users/uid-dd/diagnosticos/d1')));

    const dbAdmin = usuario('uid-admin', ADMIN).firestore();
    await assertFails(deleteDoc(doc(dbAdmin, 'users/uid-dd/diagnosticos/d1')));
  });

  it('o admin atualiza o status do diagnóstico', async () => {
    await semear('users/uid-cli2/diagnosticos/d1', { status: 'enviado' });
    const db = usuario('uid-admin', ADMIN).firestore();
    await assertSucceeds(updateDoc(doc(db, 'users/uid-cli2/diagnosticos/d1'), { status: 'concluido' }));
  });
});

describe('ninguém se auto-libera', () => {
  it('nem o admin grava em entitlements pelo cliente', async () => {
    const db = usuario('uid-admin', ADMIN).firestore();
    await assertFails(setDoc(doc(db, 'entitlements/qualquer@exemplo.test'), { metodo: true }));
  });

  it('não dá para alterar o próprio documento de acessos', async () => {
    const email = 'auto@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-auto', email).firestore();
    await assertFails(updateDoc(doc(db, 'entitlements', email), { metodo: true }));
    await assertFails(deleteDoc(doc(db, 'entitlements', email)));
  });

  it('o registro de eventos do webhook é invisível ao cliente', async () => {
    await semear('webhook_eventos/evt1', { evento: 'PURCHASE_APPROVED' });
    const db = usuario('uid-admin', ADMIN).firestore();
    await assertFails(getDoc(doc(db, 'webhook_eventos/evt1')));
    await assertFails(setDoc(doc(db, 'webhook_eventos/evt2'), { x: 1 }));
  });

  it('coleções fora do modelo são negadas por padrão', async () => {
    const email = 'qualquer@exemplo.test';
    await darAcesso(email, ['app_basico', 'metodo', 'raio_x', 'diagnostico']);
    const db = usuario('uid-q', email).firestore();
    await assertFails(setDoc(doc(db, 'coisa_nova/x'), { a: 1 }));
    await assertFails(getDoc(doc(db, 'coisa_nova/x')));
    await assertFails(setDoc(doc(db, 'users/uid-q/inventada/x'), { a: 1 }));
  });
});

describe('maiúsculas no e-mail não quebram o acesso', () => {
  it('token com e-mail em maiúsculas casa com o doc em minúsculas', async () => {
    // A Hotmart manda o e-mail como a pessoa digitou; o webhook grava minúsculo.
    const email = 'Maiuscula@Exemplo.Test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-maiusc', email).firestore();
    await assertSucceeds(setDoc(doc(db, 'users/uid-maiusc/data/mb_2026_0'), dadosDoMes));
  });
});

describe('achados da revisão independente', () => {
  it('conta NÃO verificada não lê o entitlement de terceiro', async () => {
    // Furo real: o cadastro por e-mail/senha é aberto. Alguém criava conta com
    // o e-mail da vítima, não confirmava nada, e lia o documento dela — o que
    // ela comprou, os ids de transação da Hotmart e o histórico inteiro.
    // Não dava acesso ao conteúdo pago, mas vazava dado de compra de terceiro.
    const email = 'vitima-entitlement@exemplo.test';
    await darAcesso(email, ['metodo', 'diagnostico']);
    const db = usuario('uid-impostor-ent', email, { verificado: false }).firestore();
    await assertFails(getDoc(doc(db, 'entitlements', email)));
  });

  it('conta verificada lê o próprio entitlement normalmente', async () => {
    const email = 'dono-entitlement@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-dono-ent', email, { verificado: true }).firestore();
    await assertSucceeds(getDoc(doc(db, 'entitlements', email)));
  });

  it('o mesmo vale para a coleção legada liberados', async () => {
    const email = 'vitima-legado@exemplo.test';
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'liberados', email), { email, liberado: true });
    });
    const naoVerif = usuario('uid-nv-leg', email, { verificado: false }).firestore();
    await assertFails(getDoc(doc(naoVerif, 'liberados', email)));

    const verif = usuario('uid-v-leg', email, { verificado: true }).firestore();
    await assertSucceeds(getDoc(doc(verif, 'liberados', email)));
  });

  it('config/ NÃO é escrita livre: exige o app liberado', async () => {
    // Era a única superfície de escrita do banco sem exigir compra. Qualquer
    // conta recém-criada podia gravar em laço e gerar custo — e a
    // categorização automática é funcionalidade paga.
    const email = 'sem-compra-config@exemplo.test';
    await darAcesso(email, []);
    const db = usuario('uid-cfg-sem', email).firestore();
    await assertFails(setDoc(doc(db, 'users/uid-cfg-sem/config/categorias'), { regras: [] }));
  });

  it('com o app liberado, grava a configuração', async () => {
    const email = 'com-app-config@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-cfg-com', email).firestore();
    await assertSucceeds(setDoc(doc(db, 'users/uid-cfg-com/config/categorias'), { regras: [] }));
  });

  it('config/ limita a QUANTIDADE DE CAMPOS (as Rules não medem bytes)', async () => {
    // Aprendizado: `request.resource.data.size()` conta campos, não bytes.
    // Uma regra "< 100000" parecia limitar tamanho e não limitava nada.
    const email = 'config-gigante@exemplo.test';
    await darAcesso(email, ['app_basico']);
    const db = usuario('uid-cfg-big', email).firestore();

    const muitosCampos = {};
    for (let i = 0; i < 30; i++) muitosCampos['campo' + i] = i;
    await assertFails(setDoc(doc(db, 'users/uid-cfg-big/config/categorias'), muitosCampos));

    // Um documento de formato normal passa.
    await assertSucceeds(setDoc(doc(db, 'users/uid-cfg-big/config/categorias'),
      { regras: [{ categoria: 'Lazer', termos: ['acai'] }] }));
  });

  it('ler a própria configuração não exige compra ativa (igual aos lançamentos)', async () => {
    const email = 'config-leitura@exemplo.test';
    await semear('users/uid-cfg-ler/config/categorias', { regras: [] });
    await darAcesso(email, []);
    const db = usuario('uid-cfg-ler', email).firestore();
    await assertSucceeds(getDoc(doc(db, 'users/uid-cfg-ler/config/categorias')));
  });

  it('as coleções internas do webhook são invisíveis até para o admin', async () => {
    await semear('webhook_transacoes/TRX1', { email: 'alguem@exemplo.test', produto: 'metodo' });
    await semear('webhook_pendencias/P1', { motivo: 'evento-nao-mapeado' });
    const db = usuario('uid-admin', ADMIN).firestore();
    // webhook_transacoes mapearia transação → e-mail de qualquer comprador.
    await assertFails(getDoc(doc(db, 'webhook_transacoes/TRX1')));
    await assertFails(getDoc(doc(db, 'webhook_pendencias/P1')));
    await assertFails(setDoc(doc(db, 'webhook_transacoes/TRX2'), { email: 'x' }));
  });
});
