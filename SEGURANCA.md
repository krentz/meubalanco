# Segurança & Hardening — Meu Balanço

Plano de endurecimento de segurança, em ordem de valor. O estado atual **já protege
os dados dos clientes** (cada usuário só acessa `users/{seu-uid}`, e ninguém consegue
se auto-liberar). Os itens abaixo fecham as brechas restantes.

> **Princípio-guia:** trate TODO o frontend como público. O F12/inspeção de código
> não pode ser bloqueado de forma confiável — a segurança tem que estar no servidor
> (Firestore Rules, Auth, App Check), nunca em esconder o código do cliente.

---

## Item 1 — Gate de acesso server-side (MAIOR IMPACTO)

**Problema:** hoje o bloqueio de acesso é client-side (`ACCESS_CONTROL_ENABLED` em
`js/auth.js`). Alguém técnico pode remover a tela de login no DevTools e **usar o app
sem pagar**, porque as Rules só exigem *estar logado* pra gravar em `users/{uid}` —
não exigem estar **liberado**.

**Solução:** exigir `liberado == true` (ou allowlist) para **escrever** os dados.
Assim, burlar a tela não adianta: a nuvem recusa a gravação.

**Mudança em `firestore.rules`:**

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // true se o usuário é o dono/admin ou tem compra liberada.
    function isLiberado() {
      return request.auth != null && (
        request.auth.token.email == 'krentz.rafael@gmail.com' ||
        (
          exists(/databases/$(database)/documents/liberados/$(request.auth.token.email)) &&
          get(/databases/$(database)/documents/liberados/$(request.auth.token.email)).data.liberado == true
        )
      );
    }

    match /users/{userId}/{document=**} {
      // Ler os próprios dados: só precisa ser o dono (não quebra quem perdeu acesso).
      allow read:  if request.auth != null && request.auth.uid == userId;
      // Escrever/sincronizar: precisa ser o dono E estar liberado.
      allow write: if request.auth != null && request.auth.uid == userId && isLiberado();
    }

    match /liberados/{email} {
      allow read:  if request.auth != null && request.auth.token.email == email;
      allow write: if false;
    }
  }
}
```

**Deploy:** `firebase deploy --only firestore:rules`

**Cuidados antes de ligar:**
- Manter o e-mail do allowlist da rule **em sincronia** com `ALLOWLIST` no `js/auth.js`.
- Garantir que os pagantes reais já tenham doc em `liberados` (o webhook popula) —
  senão as escritas deles passam a ser recusadas.
- Custo: cada escrita passa a fazer 1 leitura extra (o `get()` da liberação). Como as
  escritas do app são pouco frequentes, é aceitável.
- Opcional (defesa extra p/ contas de e-mail/senha): exigir também
  `request.auth.token.email_verified == true` no `isLiberado()`.
- O app é offline-first: escritas feitas offline são enfileiradas e as Rules são
  avaliadas na sincronização. Para um usuário sem acesso, essas escritas são recusadas
  (comportamento desejado).

---

## Item 2 — Ativar Firebase App Check

**Problema:** sem App Check, o backend (Firestore e Functions) aceita chamadas de
fora do seu app — por exemplo, um script usando o `firebase-config` público. As Rules
ainda protegem os dados, mas não impedem uso automatizado/abuso.

**Solução:** App Check garante que só o **seu app real** fala com o backend.

**Passos:**
1. Firebase Console → **App Check** → registrar o app web com **reCAPTCHA v3**
   (pegar o *site key*).
2. Adicionar o SDK do App Check no `index.html` e inicializar com o site key,
   logo após `firebase.initializeApp(...)`:
   ```html
   <script src="https://www.gstatic.com/firebasejs/11.1.0/firebase-app-check-compat.js"></script>
   ```
   ```js
   firebase.appCheck().activate('SEU_RECAPTCHA_SITE_KEY', true);
   ```
3. No Console → App Check, deixar em **modo monitor** por alguns dias (ver se o tráfego
   legítimo passa) antes de **enforce** em Firestore e Cloud Functions.
4. Nas Functions v2, exigir App Check na callable:
   ```js
   exports.verificarLiberacao = onCall(
     { region: 'southamerica-east1', enforceAppCheck: true },
     async (req) => { /* ... */ }
   );
   ```

**Cuidado:** ligar o *enforce* sem o passo 2 configurado quebra o app. Fazer sempre
monitor → enforce.

---

## Item 3 — Ajustes menores

- **`verificarLiberacao` (enumeração):** é pública, então dá pra checar se um e-mail
  comprou. Mitigar com App Check (Item 2) e/ou um rate-limit simples. Risco pequeno.
- **Minificar/ofuscar o JS:** aumenta um pouco a barreira de leitura do código. Valor
  baixo — não é segurança de verdade, só cosmético. Prioridade baixa.
- **Não** investir em "bloquear F12" — não funciona e atrapalha usuário legítimo.

---

## O que NÃO precisa mexer (já está OK)
- `firebase-config.js` público → normal e esperado (chaves web do Firebase são
  públicas por design; a segurança está nas Rules).
- Isolamento de dados por usuário (`users/{uid}`) → já garantido pelas Rules.
- Escrita em `liberados` → já negada a todos; só a Cloud Function (Admin SDK) grava.
- Validação de origem do webhook via hottok → já implementada.

---

## Ordem sugerida de execução
1. **Item 1** (gate server-side) — maior impacto, rápido. Só verificar antes que os
   pagantes têm doc em `liberados`.
2. **Item 2** (App Check) — monitor primeiro, depois enforce.
3. **Item 3** — quando sobrar tempo.
