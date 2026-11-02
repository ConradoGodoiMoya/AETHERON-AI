# Deploy do Aetheron OS na Vercel

Guia completo para levar o projeto (Next.js 14 · App Router) do computador para a produção:
GitHub → Vercel → Supabase → Stripe.

> A raiz do repositório é a pasta **`aetheron-ai-studio/`** (onde está o `package.json`).
> Não inicialize o Git na pasta `MENTORIA_NEXUS` de cima.

---

## 0. Antes de começar

- Conta no GitHub, na Vercel (pode entrar com o GitHub), no Supabase e no Stripe.
- No Supabase, rode **em ordem** no SQL Editor: `supabase/migrations/0001_init.sql`,
  `0002_aetheron_os.sql`, `0003_credits.sql`, `0004_credits_service_role.sql`.
- Confirme que o build passa localmente:

```bash
npm run typecheck && npm run lint && npm run build
```

---

## 1. Variáveis de ambiente

Modelo completo em [`.env.example`](.env.example). Na Vercel elas são cadastradas no painel
(passo 3), nunca enviadas pelo Git.

| Variável | Onde pegar | Exposta ao navegador? |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API → Project URL | Sim (pública por design) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → API → `anon` `public` | Sim (protegida por RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → API → `service_role` | **Não** — só servidor |
| `OPENAI_API_KEY` | Painel da plataforma de IA → API keys | **Não** — só servidor |
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys → Secret key | **Não** — só servidor |
| `STRIPE_WEBHOOK_SECRET` | Stripe → Developers → Webhooks → endpoint → Signing secret (passo 5) | **Não** — só servidor |
| `NEXT_PUBLIC_AETHERON_DISABLE_AUTH` | Sempre `false` | Sim |

Regras:

- Só as variáveis `NEXT_PUBLIC_*` chegam ao navegador. Nunca coloque `NEXT_PUBLIC_` em uma chave secreta.
- `NEXT_PUBLIC_AETHERON_DISABLE_AUTH=true` é só para desenvolvimento; em produção o código ignora
  esse valor e o login é sempre exigido.
- Opcionais: `CREDITS_WEBHOOK_SECRET` / `PIX_WEBHOOK_TOKEN` (webhook Pix direto),
  `AETHERON_MODEL_*`, `VERCEL_TOKEN` / `VERCEL_TEAM_ID` (botão Publicar), `RAG_MAX_FILE_MB`.
- Variáveis `NEXT_PUBLIC_*` são gravadas no bundle **durante o build**: depois de alterá-las na
  Vercel, faça um **Redeploy**.

---

## 2. Git: repositório local → GitHub

Crie um repositório **privado** e vazio no GitHub (sem README, sem .gitignore), por exemplo
`aetheron-os`. Depois, no terminal, dentro de `aetheron-ai-studio/`:

```bash
cd "C:/Users/LG COISAS EM GERAL/Desktop/MENTORIA_NEXUS/aetheron-ai-studio"
```

```bash
git init
```

```bash
git branch -M main
```

```bash
git add .
```

Confira que **nenhum segredo** entrou no commit — o comando abaixo não pode listar `.env.local`:

```bash
git status --short | grep -i "\.env"
```

O único resultado aceitável é `A  .env.example`. Se aparecer `.env.local`, pare e rode
`git rm --cached .env.local` (o `.gitignore` já bloqueia `.env`, `.env*.local`, `.next`,
`node_modules` e `.vercel`).

```bash
git commit -m "Aetheron OS: primeira versão para deploy"
```

```bash
git remote add origin https://github.com/SEU-USUARIO/aetheron-os.git
```

```bash
git push -u origin main
```

Com o GitHub CLI, os dois últimos passos viram um só:

```bash
gh repo create aetheron-os --private --source . --remote origin --push
```

---

## 3. Importar na Vercel

1. Acesse **vercel.com/new** → **Import Git Repository** → autorize o GitHub → escolha `aetheron-os`.
2. **Framework Preset:** Next.js (detectado automaticamente).
3. **Root Directory:** `./` (o repositório já é a pasta do app).
4. **Build Command:** `next build` · **Install Command:** `npm install` · **Output:** padrão. Não mude nada.
5. **Environment Variables:** cadastre as 7 variáveis da tabela do passo 1, marcando
   **Production** e **Preview**. Por enquanto deixe `STRIPE_WEBHOOK_SECRET` com um valor
   provisório — o valor real sai do passo 5.
6. **Deploy.** Ao terminar você recebe um domínio como `https://aetheron-os.vercel.app`.
7. Em **Settings → Functions**, confirme a região mais próxima dos usuários e do Supabase
   (ex.: `gru1` São Paulo).

Tempos de execução: as rotas de IA declaram `maxDuration` (geração do OS: 300 s, limite do
plano Hobby). No plano Pro é possível subir para 800 s em `src/app/api/os/generate/route.ts`.

---

## 4. Supabase: liberar o domínio da Vercel

Supabase → **Authentication → URL Configuration**:

- **Site URL:** `https://aetheron-os.vercel.app` (ou seu domínio próprio)
- **Redirect URLs:** adicione `https://aetheron-os.vercel.app/auth/callback` e, para previews,
  `https://*-SEU-USUARIO.vercel.app/auth/callback`

Sem isso, o link de confirmação de e-mail e o login com Google/Microsoft voltam para `localhost`.
Para Google/Microsoft, ative cada provedor em **Authentication → Providers**.

---

## 5. Stripe: webhook de pagamentos

1. Rode no Supabase a migration `supabase/migrations/0007_stripe_billing.sql` (clientes,
   assinaturas, idempotência de eventos e a view `credit_transactions`).
2. Stripe → **Settings → Payment methods**: ative **Cards**, **Apple Pay**, **Google Pay**,
   **Pix** e **Boleto** (conta Stripe no Brasil, moeda BRL). O checkout mostra automaticamente
   tudo o que estiver ativo — não há lista fixa no código.
   - Apple Pay: em **Payment method domains**, adicione `aetheron-ai-one.vercel.app`.
3. Stripe → **Settings → Billing → Customer portal**: ative o portal (troca de cartão, mudança
   de plano e cancelamento) — é para onde vai o botão "Gerenciar assinatura".
4. Stripe → **Developers → Webhooks → Add endpoint**
   - **URL:** `https://aetheron-ai-one.vercel.app/api/webhooks/stripe`
   - **Eventos:** `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
     `payment_intent.succeeded`, `invoice.payment_succeeded`, `customer.subscription.updated`
     e `customer.subscription.deleted`.
5. Copie o **Signing secret** (`whsec_...`) → Vercel → Settings → Environment Variables →
   `STRIPE_WEBHOOK_SECRET`; e a **Secret key** (`sk_test_...` para testes, `sk_live_...` em
   produção) → `STRIPE_SECRET_KEY` → **Redeploy**.

O checkout é criado pela própria plataforma em `/api/checkout/session` (pacotes avulsos e planos
mensais, preços do catálogo do servidor); `/api/checkout/portal` abre o portal da assinatura.
Recargas são creditadas uma única vez por PaymentIntent, ciclos de assinatura uma vez por fatura.

### Por que o webhook não sofre interferência do parser de corpo

No App Router não existe body parser automático: o handler recebe o `Request` cru. A rota
`src/app/api/webhooks/stripe/route.ts` lê `await req.text()` antes de qualquer outra coisa e
passa exatamente esses bytes para `stripe.webhooks.constructEvent`. Por isso:

- **não** use `export const config = { api: { bodyParser: false } }` — é do Pages Router e não
  tem efeito (o Next avisa que está obsoleto);
- **não** chame `req.json()` antes da verificação, pois reserializar o JSON invalida a assinatura;
- a rota usa `runtime = "nodejs"` e `dynamic = "force-dynamic"` (nada de cache nem Edge);
- o `middleware.ts` pula `/api/webhooks/*`, então nenhuma lógica de sessão toca na requisição.

Teste local com o Stripe CLI:

```bash
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```

```bash
stripe trigger checkout.session.completed
```

O evento de teste não traz `metadata` de pacote, então a resposta esperada é
`{ "received": true, "status": "unprocessable" }` — isso confirma que a assinatura passou.

> **Deployment Protection:** se a proteção da Vercel estiver ativa nos Previews, o Stripe recebe
> 401 ao chamar uma URL de preview. Use sempre o domínio de produção no webhook.

---

## 6. Checklist pós-deploy

- [ ] `/` abre a landing; `/dashboard` sem login redireciona para `/login`.
- [ ] Cadastro envia e-mail e o link volta para o domínio da Vercel.
- [ ] Contador de créditos aparece na navbar após o login (migrations 0003/0004 aplicadas).
- [ ] Uma geração no OS completa e desconta 1 crédito.
- [ ] Stripe → Webhooks → endpoint mostra entregas com status **200**.
- [ ] DevTools → Network: nenhuma chave secreta nem endpoint do provedor de IA aparece.

Cada `git push` na `main` gera um deploy de produção; cada branch/PR gera um Preview.
