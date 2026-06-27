# Meu Balanço 💰

PWA de planejamento financeiro pessoal. Leve, offline-first, sem cadastro.

Acesso: [krentz.github.io/meubalanco](https://krentz.github.io/meubalanco)

---

## O que é

Uma ferramenta simples pra quem quer controlar entradas e saídas mensais sem a complexidade de planilhas ou apps pesados. O usuário abre no celular, adiciona um lançamento em segundos e vê o saldo em tempo real.

A proposta é entregar valor rápido — MVP validável — com possibilidade de evoluir para um produto com backend, autenticação e assinatura.

---

## Decisões técnicas

### PWA em vez de app nativo
Optamos por web app instalável (PWA) em vez de Flutter/React Native por uma razão central: **velocidade de validação**. Um arquivo `.html` hospedado no GitHub Pages elimina App Store, review, SDK updates e complexidade de distribuição. Se o produto validar, o backend e o app nativo entram numa segunda fase com dados de mercado na mão.

### localStorage como banco de dados
Dados salvos no `localStorage` do browser, por mês (`mb_YYYY_M`). Recorrentes têm uma chave separada (`mb_recorrentes`) que funciona como "template". Funciona offline, zero custo, zero servidor. Limitação conhecida: dados ficam no dispositivo. Solução futura: Firebase/Supabase com autenticação.

### GitHub Pages para hospedagem
Gratuito, HTTPS nativo (requisito para PWA e Service Worker), deploy via push. Repo pode ser privado — o Pages continua público normalmente.

### Sem framework
HTML/CSS/JS puro. Sem dependências de build, sem node_modules, sem pipeline. O produto inteiro é um arquivo `index.html` + assets. Fácil de manter, fácil de evoluir.

### Bibliotecas externas (CDN)
- `SheetJS (xlsx)` — exportação para Excel no browser
- `Tabler Icons` — ícones outline consistentes
- `DM Sans + DM Mono` — tipografia (Google Fonts)

---

## Estrutura do projeto

```
meubalanco/
├── index.html          ← app completo (HTML + CSS + JS)
├── manifest.json       ← configuração PWA (nome, ícone, cor)
├── service-worker.js   ← cache offline (bump CACHE ao publicar)
├── icon-192.png        ← ícone Android/PWA
├── icon-512.png        ← ícone splash screen
└── README.md
```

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

## Funcionalidades atuais

- Adicionar entradas e saídas: valor + descrição (campo único, com chips de sugestão)
- Descrição obrigatória — botão de salvar desabilitado até preencher valor e descrição
- Lançamento recorrente com dois modos: fixa ou por N meses, com contador regressivo
- Editar e apagar lançamentos (com regras de recorrência acima)
- Resumo: total entradas, total saídas, saldo do mês
- Barra de renda comprometida com alerta visual (verde → âmbar → vermelho)
- Navegação entre meses
- Exportar: JSON (backup), Excel (.xlsx), PDF (via print nativo do device)
- Importar backup JSON (com migração automática de versões antigas)
- Instalável como PWA no iOS e Android
- 100% offline após primeira carga

---

## Pontos de atenção para manutenção

- **Service Worker:** ao publicar mudanças, incremente a versão do cache em `service-worker.js` (`meubalanco-vN`) para forçar atualização nos dispositivos já instalados.
- **Migração de dados:** `migrateData` e `migrateRec` convertem o formato antigo (`t/d/v/c/rid`) para o novo (`tipo/descricao/valor/categoria/recorrente_id`). Rodam automaticamente no `load`.
- **Retrocompatibilidade de categoria:** o campo `categoria` foi descontinuado na UI mas continua sendo gravado (espelha a descrição) e lido como fallback para dados antigos.

---

## Evolução planejada

### Curto prazo
- [ ] Tela de visão anual — comparar meses lado a lado
- [ ] Meta de poupança configurável pelo usuário
- [ ] Exportação Excel estilizada (cabeçalhos coloridos, totais, tabela nativa)

### Médio prazo (pós-validação)
- [ ] Backend com Firebase ou Supabase
- [ ] Autenticação (e-mail/senha ou Google)
- [ ] Sincronização entre dispositivos
- [ ] Controle de acesso por token para distribuição paga
- [ ] Domínio próprio (`meubalanco.com.br` ou `meubalanco.app`)

### Longo prazo (produto escalado)
- [ ] Modelo de assinatura mensal (SaaS)
- [ ] Versão Flutter para iOS e App Store (base de código já validada)
- [ ] Gráficos de evolução patrimonial
- [ ] Integração com Open Finance (leitura automática de extratos)
- [ ] Multi-usuário / modo casal

---

## Monetização

Estratégia atual: infoproduto — distribuição do link mediante pagamento único. Sem backend necessário nesta fase.

Evolução natural: SaaS com plano gratuito limitado e plano pago com sincronização em nuvem, histórico longo e exportações avançadas.

---

## Desenvolvimento local

Por ser um arquivo estático, qualquer servidor HTTP funciona:

```bash
python3 -m http.server 8080   # ou: npx serve .
```

Abrir `http://localhost:8080`. O Service Worker registra em localhost normalmente.
