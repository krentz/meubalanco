# Meu Balanço v2 — Relatório de entrega

> **Atualização 07/12/2026: vendas migradas para a Cakto.** O que vale agora:
> - Produto à venda: **Meu Balanço Completo** (app + Raio-X), R$ 47, e oferta
>   de R$ 37 para o upsell depois do Desafio 2027. Mapeado como `completo` em
>   [functions/produtos.js](functions/produtos.js).
> - Webhook novo `caktoWebhook` ([functions/cakto.js](functions/cakto.js) traduz
>   o payload; a regra de acesso continua toda em `aplicarEvento`, no
>   [webhook-core.js](functions/webhook-core.js)). Secret: `CAKTO_WEBHOOK_SECRET`.
> - Testes: [tests/emu/webhook-cakto.test.js](tests/emu/webhook-cakto.test.js).
> - Método 30 dias fora da vitrine até o conteúdo ser revisado.
> - Página de vendas: [completo/index.html](completo/index.html).
> As seções abaixo sobre a Hotmart ficam como histórico.

Escada de três produtos construída sobre o app existente, com controle de acesso
agora verificado no servidor.

> **Nada foi commitado.** Tudo está como alteração não commitada na branch
> `newFeatures`. Revise com `git status` e `git diff`.
> **Nada foi publicado.** Os comandos de deploy estão na seção 4, para você rodar
> depois de revisar.

---

## 1. O que foi construído, por produto

### Raio-X da Fatura — R$ 37 · página pública `/raio-x`

Porta de entrada, sem login. A pessoa envia a fatura ou o extrato e vê em
segundos quanto está vazando.

- **Leitura local, de verdade.** CSV e OFX (1.x SGML e 2.x XML) são lidos e
  analisados dentro do navegador. O arquivo não é enviado a servidor nenhum e
  não é gravado em lugar nenhum. Há um teste automatizado que **desliga a rede**
  e confirma que a análise continua funcionando, e outro que inspeciona todas as
  requisições da página para garantir que nenhum lançamento aparece em corpo de
  requisição.
- **Bancos reconhecidos sozinho:** Nubank (fatura do cartão e extrato da conta),
  Inter (CSV e OFX), Itaú (CSV sem cabeçalho e OFX). Qualquer outro banco cai
  num **mapeamento manual de colunas**, com amostra do arquivo na tela.
- **O relatório mostra:** assinaturas e cobranças recorrentes (com total mensal
  e anual), compras parceladas (com parcelas restantes e quanto ainda falta
  pagar), juros/IOF/encargos/tarifas/anuidade separados por tipo, maiores
  categorias, maiores estabelecimentos, e uma estimativa de corte com as contas
  abertas.
- **Prévia grátis** mostra só os totais. Testes garantem que a prévia não
  contém nenhum nome de estabelecimento nem data exata.
- **Card de compartilhamento** desenhado em canvas e salvo como PNG. Não contém
  nome de estabelecimento, data, nome do banco nem número de conta — verificado
  por teste.
- **Botão de importar** para quem tem o app. As transações passam por
  `sessionStorage`, nunca pela URL.
- **Pixel da Meta** com os três eventos pedidos, **desligado** enquanto o ID
  estiver vazio. Um teste confirma que o script do Facebook nem é carregado.

**Honestidade sobre o bloqueio da prévia:** o relatório é calculado no navegador
a partir do arquivo da própria pessoa. O bloqueio do relatório completo é de
interface — quem abrir o DevTools consegue ver a análise do próprio arquivo.
Isso não expõe nada seu nem de terceiros. O que é inviolável de fora é o que
fica **gravado** no Firestore (seção 5).

### Importação no Meu Balanço

Mesmo leitor do Raio-X, dentro do app, na aba **Importar**.

- Prévia completa antes de gravar: quantos lançamentos novos, quantos já
  existem, em quais meses.
- **Detecção de duplicados** em três níveis: código da transação do banco
  (FITID/identificador), combinação tipo + valor + descrição no mesmo mês, e
  repetição dentro do próprio arquivo. Reimportar o mesmo extrato não duplica
  nada — testado.
- **Parcelas futuras projetadas** nos meses seguintes: "Sofá 3/10" em março cria
  automaticamente as parcelas 4/10 a 10/10 de abril a outubro. Pode ser
  desligado numa caixa de seleção.
- Categoria automática por regras locais, e a pessoa escolhe quais meses importar.

### Método 30 dias — R$ 197 (inclui o app)

Quatro semanas guiadas, cada uma com lição, checklist e um resultado calculado
com os números da própria pessoa.

| Semana | Tema | Resultado calculado |
|---|---|---|
| 1 | Mapear | Retrato do mês: renda, gasto, custo fixo × variável, renda comprometida, maior categoria |
| 2 | Cortar | Lista dos recorrentes como candidatos e soma do que foi cortado, por mês e por ano |
| 3 | Reserva | Meta em **meses de custo fixo** (3 piso / 6 ideal), quanto falta e em quantos meses chega |
| 4 | Plano | Simulação de bola de neve × avalanche, ordem de ataque e diferença em reais |

- Barra de progresso e desbloqueio progressivo: a semana seguinte só abre quando
  todas as tarefas da anterior são marcadas.
- O progresso fica em `users/{uid}/metodo/progresso` e sincroniza entre
  aparelhos.
- **O conteúdo das lições é um primeiro rascunho** e está marcado como tal na
  tela, com um selo "Conteúdo em rascunho". Está em
  [js/lib/conteudo-metodo.js](js/lib/conteudo-metodo.js) — texto e tarefas são
  arrays, dá para editar sem tocar em cálculo nenhum.
- Testes garantem que o conteúdo **não recomenda investimento específico** nem
  promete retorno.

### Diagnóstico com especialista — R$ 397

- Questionário em quatro seções: renda (incluindo parte variável e do cônjuge),
  custos, reserva e objetivos, mais uma lista de dívidas com saldo, juro mensal
  e parcela.
- Barra de completude, validação campo a campo e salvamento automático.
- **Resumo para o especialista** com retrato em números e uma lista de **pontos
  de atenção** ordenada por gravidade: orçamento no vermelho, dívida de juro
  muito alto, dívida que não fecha com o valor disponível, ausência de reserva,
  renda instável, renda muito comprometida, dependentes sem colchão.
- **PDF** gerado no cliente pela impressão nativa, sem biblioteca e sem servidor.
- Status: em preenchimento → enviado (em análise) → concluído.
- **Área admin** em `/admin`: lista todos os diagnósticos, filtra por status,
  baixa o PDF de cada um e marca como concluído.

**O passo de agendamento ficou de fora**, conforme você pediu. A estrutura está
pronta: preencher `AGENDAMENTO.url` em [js/config.js](js/config.js) faz aparecer
o botão de agendar e o status "Conversa agendada", sem mexer em mais nada.

---

## 2. Como você confere em 10 minutos

```bash
npm run setup     # só na primeira vez (instala dependências e o navegador)
npm run serve     # sobe o app com os emuladores em http://127.0.0.1:5055
```

Agora abra **http://127.0.0.1:5055/?emu=1**. O `?emu=1` manda o app falar com os
emuladores locais — sem ele, você bate no Firebase de produção.

Crie a conta de teste e libere os acessos (num segundo terminal):

```bash
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
node --input-type=module -e "
import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
const app = initializeApp({projectId:'demo-meubalanco'},'setup');
const email='krentz.rafael@gmail.com';
await getAuth(app).createUser({email, password:'senha-de-teste-123', emailVerified:true}).catch(()=>{});
await getFirestore(app).collection('entitlements').doc(email).set({
  email, app_basico:true, raio_x:true, metodo:true, diagnostico:true});
console.log('pronto: ' + email + ' / senha-de-teste-123');
process.exit(0);"
```

**Roteiro (±10 min):**

1. **Login e regressão** (2 min) — entre com o e-mail acima. Adicione uma
   entrada de R$ 5.000 e uma saída de R$ 2.000 recorrente fixa. Confira o saldo,
   a barra de renda comprometida, e avance um mês para ver a recorrente aparecer
   sozinha. Volte e exporte um backup JSON.
2. **Raio-X sem login** (2 min) — abra uma aba anônima em
   `http://127.0.0.1:5055/raio-x/?emu=1` e envie
   `tests/fixtures/bancos/nubank-cartao-3meses.csv`. Veja a prévia com os
   totais, o relatório trancado e o card de compartilhamento. Baixe o card e
   confira que não tem nome de loja nenhum.
3. **Raio-X completo** (1 min) — na aba logada, abra `/raio-x/?emu=1` e envie o
   mesmo arquivo. Agora aparecem as assinaturas com nome, as parcelas com
   "faltam 7" e os encargos separados.
4. **Importar** (2 min) — clique em "Importar para o Meu Balanço". A prévia
   abre no app. Confirme e navegue até abril para ver a parcela 4/10 criada
   sozinha. Importe o mesmo arquivo de novo: deve dizer "0 lançamentos novos".
5. **Método** (2 min) — aba Método. Marque as tarefas da semana 1 e veja a
   semana 2 destravar. Na semana 3, preencha custo fixo 3000, guardado 1500,
   aporte 500 → meta mínima R$ 9.000 em 15 meses.
6. **Diagnóstico e admin** (1 min) — aba Diagnóstico, preencha, adicione uma
   dívida de R$ 9.000 a 14% ao mês e veja o ponto de atenção aparecer. Envie e
   gere o PDF. Depois abra `/admin/?emu=1`.
7. **O teste que importa** (30 s) — abra o DevTools em qualquer tela e rode:
   ```js
   window.MB_ACESSOS = {app_basico:true, raio_x:true, metodo:true, diagnostico:true};
   await firebase.firestore().doc(`users/${MB_USER.uid}/data/mb_2026_0`).set({json:'[]'});
   ```
   Com os acessos liberados funciona. Repita com uma conta sem compra: a tela
   até cede, mas o Firestore recusa.

---

## 3. Os testes

Um comando roda tudo:

```bash
npm test
```

**Última execução: 714 testes, todos passando.** (358 unitários + 106 no emulador + 250 ponta a ponta)

| Grupo | Qtde | Comando | O que cobre |
|---|---|---|---|
| Migração de dados | 19 | `npm run test:unit` | Formato legado `t/d/v/c/rid` → atual, idempotência, dados corrompidos, chaves `mb_YYYY_M` |
| Leitores de arquivo | 61 | idem | CSV (delimitador, aspas, BOM, CRLF), valores pt-BR × en-US, datas dd/mm, OFX SGML e XML, os 4 dialetos de banco, mapeamento manual |
| Motor do Raio-X | 78 | idem | Assinaturas (com e sem vários meses), parcelas, encargos por grupo, categorização, estimativa de corte, privacidade da prévia e do card |
| Importação | 39 | idem | Mês correto, três tipos de duplicado, parcelas futuras, virada de ano, aplicação seletiva |
| Método | 68 | idem | Retrato, cortes, reserva, bola de neve × avalanche, dívida impagável, progresso e desbloqueio, restrições de conteúdo |
| Diagnóstico | 47 | idem | Validação, resumo, pontos de atenção, renda instável, fluxo de status, PDF (incluindo escape de HTML) |
| Entitlements (cliente) | 26 | idem | Normalização, decisão de tela, comportamento offline, cache por e-mail |
| Escape de HTML | 20 | idem | Vetores de XSS que chegariam por arquivo importado; texto legítimo preservado |
| **Firestore Rules** | **47** | `npm run test:emu` | Burlar pelo DevTools, isolamento entre usuários, e-mail não verificado, cada acesso abre só o seu produto, admin, auto-liberação, leitura de entitlement de terceiro, escrita em `config/` |
| **Webhook Hotmart** | **59** | idem | Token (prefixo, tempo constante, recusa por query string), compra, reembolso, chargeback, protesto, cancelamento, evento repetido, **reembolso com a mesma transação da compra**, **evento fora de ordem**, **revogação falhando fechada**, divergência de e-mail, precedência de oferta, payloads quebrados |
| **Ponta a ponta** | **250** | `npm run test:e2e` | 125 cenários × celular e desktop |

Os E2E (125 cenários) cobrem: regressão completa do app que já existia (login,
lançamentos, recorrentes, exportar, importar backup, sincronização, offline),
controle de acesso visto do navegador, Raio-X público e completo, importação,
Método, Diagnóstico com área admin, **importação de uma fatura forjada com
payloads de XSS**, e **a CSP bloqueando exfiltração sem quebrar o app**.

**CI:** [.github/workflows/ci.yml](.github/workflows/ci.yml) roda os três grupos
a cada push e pull request. Nenhum teste está pulado ou marcado para ignorar.

---

## 4. O que configurar e como publicar

### Na Hotmart

Crie **três produtos novos** (ou três ofertas do mesmo produto — os dois
funcionam):

| Produto | Preço | Libera |
|---|---|---|
| Raio-X da Fatura | R$ 37 | `raio_x` |
| Método 30 dias | R$ 197 | `metodo` + `app_basico` |
| Diagnóstico com especialista | R$ 397 | `diagnostico` |

O app de R$ 27 (`O106585271M`) já está mapeado e continua funcionando.

> **Lançamento (04/12): só Raio-X e Método.** O Diagnóstico está fora da
> vitrine (`PRODUTOS.diagnostico.ativo = false` em [js/config.js](js/config.js)):
> a aba dele some para quem não comprou, e o resto do código, das Rules e do
> webhook continua lá, pronto para ligar. Não precisa criar o produto dele na
> Hotmart agora.

**Depois de criar, preencha dois arquivos:**

1. [functions/produtos.js](functions/produtos.js) — o id de cada produto em
   `produtoIds` e/ou o código da oferta em `ofertaCodigos`. **É aqui que o
   servidor decide o que cada compra libera.**
2. [js/config.js](js/config.js) — o link de checkout de cada produto em
   `checkoutUrl`. Enquanto estiver vazio, o app mostra "link de compra ainda não
   configurado" em vez de um botão quebrado.

**Webhook** (Hotmart → Ferramentas → Webhook/Postback), um para cada produto:

- **URL:** `https://southamerica-east1-meu-balanco-bbedd.cloudfunctions.net/hotmartWebhook`
- **Versão:** 2.0.0
- **Eventos a marcar:** `PURCHASE_APPROVED`, `PURCHASE_COMPLETE`,
  `PURCHASE_REFUNDED`, `PURCHASE_CHARGEBACK`, `PURCHASE_PROTEST`,
  `PURCHASE_CANCELED` e, se houver assinatura, `SUBSCRIPTION_CANCELLATION`.
- Copie o **Hottok** e guarde como secret (comando abaixo).

### No Firebase

```bash
# 1. Hottok da Hotmart (só na primeira vez ou ao trocar)
firebase functions:secrets:set HOTMART_HOTTOK

# 2. Migrar os acessos antigos — SIMULE primeiro
node scripts/backfill-entitlements.js --projeto meu-balanco-bbedd
node scripts/backfill-entitlements.js --projeto meu-balanco-bbedd --confirmar

# 3. Publicar — nesta ordem
firebase deploy --only firestore:rules,firestore:indexes
firebase deploy --only functions
firebase deploy --only hosting
```

**O backfill precisa de credencial de admin.** Baixe uma chave de conta de
serviço no Console (Configurações → Contas de serviço → Gerar nova chave) e
exporte `GOOGLE_APPLICATION_CREDENTIALS=/caminho/chave.json` antes de rodar.

**Ordem importa:** publique as Rules **antes** das Functions e do Hosting. Se o
Hosting subir primeiro, o app novo tentaria ler `entitlements` com as Rules
antigas e as pessoas veriam a tela de acesso pendente até a regra chegar.

**Confira depois de publicar:**
```bash
curl -s -o /dev/null -w '%{http_code}\n' https://meubalanco.web.app/tests/unit/migracao.test.js  # 404
curl -s -o /dev/null -w '%{http_code}\n' https://meubalanco.web.app/package.json                  # 404
curl -s -o /dev/null -w '%{http_code}\n' https://meubalanco.web.app/raio-x/                       # 200
```

### Opcional, quando quiser

- **Pixel da Meta:** `PIXEL.id` em [js/config.js](js/config.js). Desligado até lá.
- **App Check** (item 2 do SEGURANCA.md): `APP_CHECK.recaptchaSiteKey` em
  [js/config.js](js/config.js). Registre o app em Firebase Console → App Check
  com reCAPTCHA v3, deixe em **modo monitor alguns dias**, e só depois ative o
  enforce. Ligar o enforce antes de configurar o site key quebra o app.
- **Colocar o Diagnóstico à venda:** `PRODUTOS.diagnostico.ativo = true` e o
  `checkoutUrl` dele em [js/config.js](js/config.js), mais o produto na Hotmart.
- **Agendamento do Diagnóstico:** `AGENDAMENTO.url`.

---

## 5. Segurança — o que mudou

O item 1 do [SEGURANCA.md](SEGURANCA.md) está resolvido, e um pouco além do que
estava escrito lá.

**Antes:** as Rules exigiam só estar logado. Remover a tela de login no DevTools
dava acesso de gravação.

**Agora:** `entitlements/{email}` é a fonte da verdade, gravada **somente** pela
Cloud Function do webhook, e as Rules conferem o acesso por recurso:

| Recurso | Ler | Gravar |
|---|---|---|
| `users/{uid}/data/**` (lançamentos) | dono | dono **+ `app_basico`** |
| `users/{uid}/metodo/**` | dono + `metodo` | idem |
| `users/{uid}/raiox/**` | dono + `raio_x` | idem |
| `users/{uid}/diagnosticos/**` | dono + `diagnostico`, ou admin | idem; **ninguém apaga** |
| `entitlements/{email}` | só o próprio, ou admin | **ninguém** |
| `webhook_eventos/**` | ninguém | ninguém |

Decisões que vale você conhecer:

- **Ler os próprios lançamentos não exige compra ativa.** Quem pede reembolso
  continua conseguindo abrir e exportar o que ele mesmo digitou. Tirar isso
  geraria suporte sem proteger nada nosso. Gravar, sim, exige acesso.
- **E-mail verificado é obrigatório** para qualquer conteúdo pago. Fecha o furo
  de alguém cadastrar o e-mail de compra de outra pessoa. Login Google já vem
  verificado.
- **O webhook é idempotente** pelo `id` do evento da Hotmart, e o token é
  comparado em tempo constante.
- **Reembolso é por produto.** Devolver o Raio-X não derruba o acesso ao Método.
- **`verificarLiberacao` devolve só um booleano genérico**, sem dizer qual
  produto o e-mail comprou (item 3 do SEGURANCA.md).

### Revisão crítica independente

Rodei a revisão com agentes que não escreveram o código, como você pediu — um
no fluxo de pagamento e nas Rules, outro na promessa de privacidade do Raio-X.
Valeu a pena: **o achado mais grave da entrega inteira saiu daí.**

**Do fluxo de pagamento (corrigidos e com teste):**

- **A chave de idempotência podia ser a transação — e reembolso era descartado
  como "repetido".** `transaction` é o **mesmo valor** no `PURCHASE_APPROVED` e
  no `PURCHASE_REFUNDED` da mesma compra. Quando o payload não trazia `id` no
  topo, o reembolso encontrava o registro da compra, respondia
  `200 "já processado"` e **não revogava nada**. A Hotmart, recebendo 200, nunca
  reenviava: cliente reembolsado com acesso vitalício, em silêncio. Pior: um
  teste meu chancelava esse comportamento como correto. A chave agora é
  `id + evento`.
- **Revogação falhava ABERTA.** Produto não reconhecido num reembolso devolvia
  200 e não mexia em nada. As duas direções têm risco assimétrico: falhar ao
  liberar deixa o cliente sem acesso e ele reclama; falhar ao revogar deixa o
  reembolsado com acesso e ninguém descobre. Agora revogação que não dá para
  concluir devolve 500 (a Hotmart reenvia) e grava em `webhook_pendencias`.
- **Evento fora de ordem ressuscitava acesso.** Um `APPROVED` reenviado depois
  de um reembolso já processado reativava o acesso **permanentemente**. Agora o
  `creation_date` do evento é guardado e evento mais antigo é descartado.
- **"1 produto com 3 ofertas" não funcionava**, apesar de eu prometer isso no
  comentário do arquivo. O id do produto tinha precedência sobre o código da
  oferta, então toda compra sob o produto existente era identificada como
  `app_basico` — e um reembolso do Método derrubaria o app de quem comprou o app
  separado. A oferta agora vem primeiro.
- **Divergência de e-mail impedia a revogação.** Compra pelo `buyer`, reembolso
  pelo `subscriber`: gravávamos `ativo:false` num documento novo e vazio e
  devolvíamos "revogou" com o acesso original intacto. Existe agora um índice
  transação → (e-mail, produto), e a transação é a âncora na revogação.
- **Hottok aceito por query string** ia para os logs de requisição do Cloud Run
  em texto claro — e com o hottok se forja qualquer liberação. Canal fechado.
- **Mapeamento congelado no evento:** mudar os acessos de um produto não valia
  para quem já comprou. Agora o recálculo consulta o `produtos.js` atual.

**Das Firestore Rules (corrigidos e com teste):**

- **Ler `entitlements` não exigia e-mail verificado.** Como o cadastro por
  e-mail/senha é aberto, qualquer pessoa criava conta com o e-mail de outra, não
  confirmava nada, e lia o que ela comprou, os ids de transação da Hotmart e o
  histórico. Não dava acesso ao conteúdo pago, mas vazava dado de compra de
  terceiro.
- **`config/` era escrita livre para qualquer conta logada** — a única superfície
  de escrita do banco que não exigia compra. Passou a exigir `app_basico`.

**Da privacidade (corrigidos):**

- **O Pixel levaria um número derivado da fatura da pessoa.** O evento
  `ViewContent` mandava `value: economia.anual` — ou seja, diria à Meta "esta
  pessoa tem R$ X/ano de gordura na fatura", correlacionado ao IP e aos cookies
  dela. Está desligado hoje, mas passaria a valer **sozinho** no instante em que
  você preenchesse o `PIXEL.id`. Parâmetro financeiro removido.
- **"nada é gravado" era literalmente falso:** as transações completas iam para
  o `sessionStorage` ao clicar em "importar para o app", e dois caminhos de erro
  saíam sem limpar. Agora a limpeza acontece antes de interpretar o dado, e
  também ao desistir.
- **Nada impunha a promessa.** Não havia Content-Security-Policy. Agora há, e o
  que importa nela é o `connect-src`: fora da lista branca, **nenhuma requisição
  sai da página**. Há teste que prova isso — tenta exfiltrar por `fetch`, por
  imagem e por `sendBeacon`, e confirma que a CSP bloqueia os três. É o que
  transforma "seu arquivo não sai do aparelho" de intenção em garantia técnica.
  Sendo exato: a CSP precisa de `'unsafe-inline'` em `script-src` porque o app
  usa handlers inline, então ela **não** é defesa contra XSS — a defesa contra
  XSS é o escape. O papel dela é impedir exfiltração.

  **E a CSP quase me custou o login.** A primeira versão bloqueava
  `apis.google.com/js/api.js` e tinha `frame-src 'none'` — as duas coisas que o
  Firebase Auth precisa para o login com Google. Em produção, o botão "Entrar
  com Google" teria parado de funcionar, e eu só descobriria pelo primeiro
  cliente que não conseguisse entrar. O teste "a CSP NÃO quebra o que o app
  precisa" pegou antes do deploy, e ficou na suíte justamente por isso.
- **`window.MB_RAIOX` expunha o relatório inteiro em produção.** Agora só existe
  em modo emulador.
- **`semDadosSensiveis: true` era um literal fingindo ser verificação** — se
  alguém acrescentasse um campo ao card, a flag continuaria dizendo que estava
  tudo limpo. Agora é uma checagem estrutural de verdade: todo texto do card tem
  de casar com um molde conhecido, e campo novo reprova.

**O que a revisão confirmou como sólido:** a comparação do hottok em tempo
constante, a atomicidade da transação do Firestore contra corrida, o
`recalcularAcessos` por produto, o tratamento de `email` nulo nas Rules, a
regra de collection group dos diagnósticos, e o card de compartilhamento — que
"não tem caminho" até vazar nome de estabelecimento, data ou banco.

### Bugs reais encontrados e corrigidos no caminho

Não estavam no escopo, mas apareceram e teriam machucado:

1. **XSS persistente via arquivo importado (o mais grave).** O `render()` do
   [js/app.js](js/app.js) interpolava a descrição e a categoria do lançamento
   direto no `innerHTML`, sem escape — não existia função de escape no arquivo.
   Até agora isso era inofensivo: a descrição só vinha do que **você** digitava
   no seu próprio app. **A importação de extrato que eu construí transformou
   isso num vetor real:** uma fatura forjada com
   `<img src=x onerror="...">` na descrição executaria script na origem do app,
   com acesso ao Firestore e ao token da vítima — e, por ficar **gravado e
   sincronizado**, voltaria a executar em todos os aparelhos dela, a cada abertura.
   Cenário: alguém manda um "extrato" por e-mail ou WhatsApp, a pessoa importa.
   Corrigido com um módulo único de escape ([js/lib/html.js](js/lib/html.js)),
   aplicado no `render()` e no PDF do app. As seis cópias locais de escape que
   existiam espalhadas pelas telas foram consolidadas nesse módulo, para não
   haver duas definições divergindo. Travado por 20 testes unitários e 16 testes
   ponta a ponta que importam uma fatura maliciosa de verdade e verificam que
   nenhum payload executa, que nenhum elemento é injetado, que o texto aparece
   literal, e que `Casas Bahia & Cia` continua legível.
2. **Offline quebrado com query string.** O service worker caía em
   `caches.match(req)` sem fallback. Qualquer URL com `?fbclid=...` — ou seja,
   todo mundo que chegasse de anúncio — teria tela branca ao abrir offline.
   Corrigido com fallback para a casca do app.
3. **Vazamento de dados entre contas no mesmo aparelho.** Ao trocar de usuário,
   o progresso do Método do anterior era empurrado para a conta do novo, porque
   o cache local parecia "mais recente" que o documento vazio. Agora o cache é
   carimbado com o uid e descartado na troca.
4. **`manifest.json` apontando para `/meubalanco/`**, sobra do GitHub Pages.
   Instalar como PWA levava a um caminho inexistente.
5. **Varredura de `localStorage` cega.** Os laços de recorrentes percorriam
   **toda** chave `mb_*` tratando o valor como lista de lançamentos. As chaves
   novas teriam sido sobrescritas.
6. **Detecção de banco com falso positivo**, cabeçalho de CSV lido errado em
   extrato do Inter, decodificação dupla de entidades XML, e inputs sendo
   destruídos enquanto a pessoa preenchia o formulário.

---

## 6. Limitações conhecidas e próxima versão

**Limitações que você precisa saber:**

1. **Os dialetos de banco vieram dos formatos públicos, não de exportações
   reais suas.** Funcionam com as fixtures sintéticas e o mapeamento manual
   cobre o resto, mas eu não vi um arquivo de verdade do Nubank/Inter/Itaú. Se
   você colocar exportações suas em `fixtures-privadas/` (já no `.gitignore`),
   eu endureço a auto-detecção. **É a primeira coisa que eu faria.**
2. **Detecção de assinatura com um mês só é por catálogo**, não por observação.
   A tela diz isso explicitamente e pede 2-3 meses. Não dá para fazer melhor com
   um mês de dados.
3. **O bloqueio da prévia do Raio-X é de interface**, pelo motivo da seção 1.
4. **O conteúdo do Método é rascunho.** Os números estão testados; o texto é meu
   e precisa da sua voz.
5. **Diagnóstico não escala sem o seu tempo** — é o único produto assim.
6. **Dois arquivos de configuração**, não um: `js/config.js` (cliente: preços,
   links, Pixel) e `functions/produtos.js` (servidor: produto → acesso). O
   servidor não pode confiar em config que vem do navegador.
7. **Os tokens de CSS estão duplicados** entre o `<style>` do `index.html` e
   `css/tokens.css`. São ~15 variáveis; unificar exigiria mexer no CSS do app
   original, e eu preferi não arriscar a regressão por cosmética.
8. **Sem teste em Safari/WebKit.** Os E2E rodam em Chromium, celular e desktop.
9. **O entitlement é por produto, não por transação.** Se o mesmo e-mail comprar
   o mesmo produto duas vezes (recompra após reembolso, compra presenteada), o
   reembolso de uma zera o produto e tira o acesso da compra que continua paga.
   Corrigir exige um modelo transação → produto, que é mudança maior. Apontado
   pela revisão independente; com um cliente só por e-mail, não acontece.
10. **`webhook_eventos` cresce para sempre** — não há TTL. Em volume de
    infoproduto isso é irrelevante por anos, mas vale uma política de retenção
    quando escalar.
11. **Doc id de `entitlements` é sensível a maiúscula.** O webhook e o backfill
    sempre gravam minúsculo, mas criar um documento à mão no Console com
    `Fulano@Gmail.com` produz um registro que as Rules nunca encontram — o
    cliente leva `PERMISSION_DENIED` com o entitlement aparentemente correto na
    tela. Falha fechada (quebra, não vaza), mas é um bug de suporte difícil de
    diagnosticar. Sempre grave o e-mail em minúsculas.
12. **Alerta de pendência é passivo.** `webhook_pendencias` registra o que
    precisa de olho humano, mas não manda e-mail nem notificação: você precisa
    olhar a coleção. Um gatilho de alerta é um bom próximo passo.

**Ficou para a próxima:**

- Open Finance (leitura automática de extrato, sem upload)
- Modo casal / multiusuário
- Mais bancos nativos (Bradesco, Santander, BB, Caixa, C6, PicPay)
- Editor de regras de categorização na interface (o motor aceita regras do
  usuário; falta a tela)
- Visão anual comparando meses
- App Check em enforce
- E2E no WebKit
- Notificar o especialista por e-mail quando um diagnóstico chega (hoje você vê
  na área admin)
