# Meu Balanço 💰

PWA de planejamento financeiro pessoal. Leve, offline-first.

Acesso: [meubalanco.web.app](https://meubalanco.web.app)
Raio-X da Fatura (público): [meubalanco.web.app/raio-x](https://meubalanco.web.app/raio-x)

> **Entrega v2** — a escada de produtos (Raio-X, Método, Diagnóstico) e o controle
> de acesso no servidor estão descritos em [RELATORIO.md](RELATORIO.md).
> Postura de segurança em [SEGURANCA.md](SEGURANCA.md).

---

## O que é

Uma ferramenta simples pra quem quer controlar entradas e saídas mensais sem a complexidade de planilhas ou apps pesados. O usuário abre no celular, adiciona um lançamento em segundos e vê o saldo em tempo real.

A proposta é entregar valor rápido — MVP validável — com possibilidade de evoluir para um produto com backend, autenticação e assinatura.

---

## Decisões técnicas

### PWA em vez de app nativo
Optamos por web app instalável (PWA) em vez de Flutter/React Native por uma razão central: **velocidade de validação**. Hospedar estático elimina App Store, review, SDK updates e complexidade de distribuição. Se o produto validar, o app nativo entra numa fase seguinte com dados de mercado na mão.

### localStorage como cache, Firestore como verdade
Os lançamentos continuam no `localStorage` por mês (`mb_YYYY_M`), o que mantém a
leitura síncrona e o app utilizável offline. O Firestore sincroniza por
último-a-escrever-vence. Recorrentes ficam em `mb_recorrentes`.

**Conteúdo pago não passa por aí.** Progresso do Método e diagnósticos vivem em
`users/{uid}/metodo` e `users/{uid}/diagnosticos`, cada um atrás da sua própria
Security Rule — se fossem sincronizados como `mb_*`, cairiam em
`users/{uid}/data`, onde basta `app_basico` para ler.

### Firebase Hosting
HTTPS nativo (requisito para PWA e Service Worker), deploy por comando, e no
mesmo projeto do Auth, do Firestore e das Functions. A lista `ignore` do
`firebase.json` garante que `tests/`, `scripts/`, `package.json` e
`node_modules/` **não** sejam publicados.

### Sem framework, sem build
HTML/CSS/JS puro com **ES modules nativos**, servidos direto pelo Firebase
Hosting. Não há bundler, transpilador nem etapa de build: o arquivo que você
edita é o arquivo que o navegador executa. As dependências em `node_modules/`
são só de **teste** (Vitest, Playwright, emuladores) e nunca vão para o site.

### Bibliotecas externas (CDN)
- `SheetJS (xlsx)` — exportação para Excel no browser
- `Tabler Icons` — ícones outline consistentes
- `DM Sans + DM Mono` — tipografia (Google Fonts)

---

## Estrutura do projeto

```
meubalanco/
├── index.html              ← app (HTML + CSS + markup das abas)
├── raio-x/index.html       ← página pública do Raio-X da Fatura
├── admin/index.html        ← área administrativa (diagnósticos)
├── css/tokens.css          ← tokens visuais das páginas novas
├── js/
│   ├── config.js           ← PREÇOS, LINKS, PIXEL, APP CHECK — edite aqui
│   ├── auth.js             ← login + decisão de acesso
│   ├── cloud.js            ← sync dos dados mensais (chaves mb_*)
│   ├── app.js              ← o app de lançamentos
│   ├── navegacao.js        ← abas e telas de venda
│   ├── raiox-ui.js  importar-ui.js  metodo-ui.js  diagnostico-ui.js  admin-ui.js
│   ├── pixel.js            ← Meta Pixel (desligado sem ID)
│   └── lib/                ← LÓGICA PURA, testada, sem DOM e sem rede
│       ├── parse-csv.js  parse-ofx.js  valores.js  bancos.js  extrato.js
│       ├── categorias.js  assinaturas.js  parcelas.js  encargos.js  raiox.js
│       ├── importar.js  metodo.js  conteudo-metodo.js
│       ├── diagnostico.js  pdf-diagnostico.js
│       └── migracao.js  entitlements.js  sync-doc.js
├── functions/
│   ├── index.js            ← casca HTTP das Cloud Functions
│   ├── webhook-core.js     ← núcleo do webhook (testável sem HTTP)
│   └── produtos.js         ← MAPEAMENTO HOTMART → ACESSO (autoridade do servidor)
├── firestore.rules         ← controle de acesso avaliado no servidor
├── scripts/                ← backfill de entitlements
├── tests/                  ← unit, emulador (rules + webhook), e2e, fixtures
├── manifest.json  service-worker.js  icon-*.png
└── README.md  RELATORIO.md  SEGURANCA.md
```

### Regra de ouro da organização

`js/lib/**` é **lógica pura**: recebe dados, devolve dados. Sem DOM, sem rede,
sem `localStorage`. São exatamente os mesmos arquivos que o navegador carrega e
que os testes importam — nada é duplicado entre app e teste. Tudo que toca tela
vive nos `*-ui.js`.

---

## Modelo de dados

### Lançamentos (por mês — chave `mb_YYYY_M`)

```json
{
  "tipo": "entrada",
  "descricao": "Salário",
  "valor": 5000,
  "categoria": "Salário",
  "recorrente_id": "abc123",
  "rec_tipo": "meses",
  "rec_meses": 3,
  "inicio_ano": 2026,
  "inicio_mes": 5
}
```

| Campo | Descrição |
|-------|-----------|
| `tipo` | `"e"` (entrada) ou `"s"` (saída) — internamente; exibido como entrada/saída |
| `descricao` | Texto livre, campo principal e obrigatório |
| `valor` | Número |
| `categoria` | Espelha a descrição (mantido por retrocompatibilidade) |
| `recorrente_id` | Presente só em lançamentos recorrentes |
| `rec_tipo` | `"fixa"` (infinita) ou `"meses"` (limitada) |
| `rec_meses` | Quantidade de meses (só quando `rec_tipo: "meses"`) |
| `inicio_ano` / `inicio_mes` | Quando a recorrência começou (para o contador regressivo) |

### Recorrentes (template — chave `mb_recorrentes`)

Mesma estrutura, com `id` em vez de `recorrente_id`. Serve como modelo para injetar o lançamento nos meses seguintes.

---

## Regras dos lançamentos recorrentes

- **Propagação:** apenas mês atual e futuros, nunca retroativo.
- **Tipo fixa:** repete indefinidamente até o usuário apagar. Badge `↺ mensal`.
- **Tipo por meses:** repete por N meses e expira automaticamente. Badge mostra contagem regressiva (`↺ 3m` → `↺ 2m` → `↺ 1m`).
- **Editar:** atualiza valor/descrição em todos os meses e preserva o `inicio` original (não reinicia o contador).
- **Apagar:** remove do mês atual e futuros; nos meses passados o lançamento é mantido mas perde o status de recorrente (vira lançamento comum, sem badge). Para apagar do histórico, o usuário remove manualmente naquele mês.

---

## Funcionalidades

### App (acesso `app_basico`)
- Entradas e saídas por mês, com chips de sugestão
- Recorrentes em dois modos: fixa ou por N meses, com contagem regressiva
- Resumo: entradas, saídas, saldo e barra de renda comprometida (meta de 80%)
- Exportar JSON, Excel e PDF; importar backup JSON
- **Importar extrato e fatura** (CSV/OFX) com prévia, detecção de duplicados e
  projeção das parcelas futuras
- Instalável como PWA, funcional offline

### Raio-X da Fatura (`raio_x`) — página pública `/raio-x`
- Leitura de CSV e OFX **inteiramente no navegador**: o arquivo não sai do
  aparelho, não é enviado a servidor e não é gravado
- Nubank, Inter e Itaú reconhecidos sozinho; outros bancos via mapeamento manual
- Assinaturas, parcelas, juros/IOF/tarifas/anuidade, categorias,
  estabelecimentos e estimativa de corte
- Prévia grátis com os totais; relatório completo para quem comprou
- Card de compartilhamento sem nenhum dado sensível
- Botão de importar para o app

### Método 30 dias (`metodo`, inclui `app_basico`)
- Quatro semanas guiadas — Mapear, Cortar, Reserva, Plano
- Lição, checklist e um resultado calculado com os dados da própria pessoa
- Reserva de emergência medida em meses de custo fixo
- Simulação de quitação: bola de neve × avalanche, com a diferença em reais
- Progresso sincronizado, semana seguinte libera quando a anterior fecha

### Diagnóstico com especialista (`diagnostico`)
- Questionário de renda, custos, dívidas, reserva e objetivos
- Resumo com pontos de atenção ordenados por gravidade
- PDF gerado no cliente para o especialista
- Área admin em `/admin` para listar, baixar e concluir

---

## Modelo de acesso

| Acesso | Comprando o quê | Abre |
|---|---|---|
| `app_basico` | App (R$ 27) ou Método | Lançamentos, importação, exportação |
| `raio_x` | Raio-X (R$ 37) | Relatório completo da fatura |
| `metodo` | Método (R$ 197) | As 4 semanas + o app |
| `diagnostico` | Diagnóstico (R$ 397) | Questionário e PDF |

A fonte da verdade é `entitlements/{email}` no Firestore, gravada **somente**
pelas Cloud Functions dos webhooks (`caktoWebhook`, que vende hoje, e
`hotmartWebhook`, legado). As Security Rules conferem o acesso
no servidor, por recurso — ver [SEGURANCA.md](SEGURANCA.md).

**Onde configurar:**
- Preços, links de checkout, Pixel, App Check, agendamento → [js/config.js](js/config.js)
- Produto vendido (Cakto ou Hotmart) → acesso liberado → [functions/produtos.js](functions/produtos.js)
- Página de vendas do Meu Balanço Completo → [completo/index.html](completo/index.html)

---

## Pontos de atenção para manutenção

- **Service Worker:** ao publicar, incremente `CACHE` em
  [service-worker.js](service-worker.js) (`meubalanco-vN`) e acrescente os
  arquivos novos à lista `ASSETS`.
- **Migração de dados:** `migrateData`/`migrateRec` em
  [js/lib/migracao.js](js/lib/migracao.js) convertem o formato antigo
  (`t/d/v/c/rid`) para o atual. São idempotentes e rodam no `load`.
- **Varredura de meses:** use `forEachMes()` / `parseChaveMes()` para percorrer
  o `localStorage`. Filtrar por `startsWith('mb_')` pega `mb_recorrentes` e as
  chaves de configuração, e já causou sobrescrita de dados.
- **Retrocompatibilidade de `categoria`:** continua sendo gravado e lido como
  fallback para dados antigos.
- **Allowlist de admin em dois lugares:** `ADMINS` em
  [js/config.js](js/config.js) e a função `admin()` em
  [firestore.rules](firestore.rules). Precisam ficar em sincronia — o que vale
  é o das Rules.

---

## Testes

```bash
npm run setup   # primeira vez: dependências + navegador do Playwright
npm test        # roda tudo: unitários, emulador e ponta a ponta
```

| Comando | O que roda |
|---|---|
| `npm run test:unit` | Lógica pura de `js/lib/**` (Vitest, sem rede) |
| `npm run test:emu` | Firestore Rules e núcleo do webhook, no Firestore Emulator |
| `npm run test:e2e` | Playwright em celular e desktop, contra o Emulator Suite |
| `npm run serve` | Sobe o app com os emuladores em `http://127.0.0.1:5055` |

Para usar o app local **contra os emuladores**, abra com `?emu=1`. Sem esse
parâmetro, `localhost` fala com o Firebase de produção.

As fixtures de banco em `tests/fixtures/bancos/` são **sintéticas e anônimas**.
Exportações reais, se houver, vão em `fixtures-privadas/` — que está no
`.gitignore` e nunca deve ser versionada.

CI em [.github/workflows/ci.yml](.github/workflows/ci.yml), a cada push e PR.

---

## Desenvolvimento local

```bash
npm run serve                       # app + emuladores (recomendado)
# ou, só o estático, falando com o Firebase de produção:
python3 -m http.server 8080
```

---

## Evolução planejada

- Open Finance (leitura automática de extrato, sem upload)
- Modo casal / multiusuário
- Mais bancos nativos (Bradesco, Santander, BB, Caixa, C6, PicPay)
- Editor de regras de categorização na interface
- Visão anual comparando meses
- App Check em modo enforce
- E2E também no WebKit
