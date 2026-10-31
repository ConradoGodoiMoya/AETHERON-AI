# AETHERON · Plataforma

Ecossistema da **Aetheron Tech** com duas divisões no mesmo app:

| Rota | Divisão | O que faz |
| --- | --- | --- |
| `/` | **1 · AI Studio** | Cria, configura e testa agentes de IA com RAG, memória, ferramentas e inspeção de raciocínio |
| `/os` | **2 · Aetheron OS** | Constrói um SaaS completo a partir de uma descrição: banco, API, auth, telas, preview e deploy |

Arquitetura detalhada, diagramas e fluxos: **[ARCHITECTURE.md](ARCHITECTURE.md)**.

## Stack

- **Next.js 14** (App Router, TypeScript estrito) · Tailwind CSS · Framer Motion · Lucide
- **3D:** `three`, `@react-three/fiber`, `@react-three/drei` — núcleo cristalino que reage ao estado da IA
- **IA:** Engine Aetheron Core (SDK `openai`, modelos por nível via `AETHERON_MODEL_*`, streaming SSE, embeddings) · pagamentos via Stripe
- **Dados & Auth:** Supabase (Auth, Postgres, pgvector, RLS)
- **Deploy dos apps gerados:** API da Vercel

## Começando

```bash
npm install
cp .env.example .env.local   # preencha as chaves
npm run dev                  # http://localhost:3000
```

1. Crie um projeto Supabase e rode, em ordem, `supabase/migrations/0001_init.sql` a `0004_credits_service_role.sql`.
2. Preencha `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` e `OPENAI_API_KEY` (lista completa em `.env.example`; deploy em [DEPLOY.md](DEPLOY.md)).
3. (Opcional) `VERCEL_TOKEN` para o botão **Publicar** do Aetheron OS.

**Modo local:** sem as variáveis do Supabase, o app roda sem login (somente em desenvolvimento). Sem `OPENAI_API_KEY`, entra em **modo simulação**: o Studio responde localmente e o OS gera um projeto de referência (gestão de academia) para explorar a interface.

## Estrutura

```
src/
  app/
    page.tsx · os/page.tsx · login/ · auth/callback/
    api/agent/run/           # SSE: executa o agente salvo no banco
    api/agents/[id]/         # listar / salvar / carregar agentes
    api/copilot/             # co-piloto → patch de configuração
    api/rag/upload/          # upload validado → extração → pgvector
    api/os/generate/         # SSE: Arquiteto gera/edita/corrige o SaaS
    api/os/projects/[id]/    # projetos, arquivos e conversa
    api/os/deploy/           # publicação na Vercel
  components/
    shell/AppHeader.tsx      # marca + seletor de divisões + conta
    core/                    # núcleo 3D (R3F)
    studio/                  # Divisão 1
    os/                      # Divisão 2: chat, arquivos, preview
  lib/
    supabase/                # clientes browser/servidor, resolveAuth
    server/                  # LLM, ferramentas, RAG, repositórios, SSE (server-only)
    server/os/               # prompt, gerador, template, repo, deploy
    agent/ · os/ · rag/      # tipos e validações compartilhadas
    store/                   # zustand (studio, os)
  middleware.ts              # sessão Supabase + proteção de páginas
supabase/migrations/         # 0001 Divisão 1 · 0002 Divisão 2
```

## Segurança

- Chaves de LLM e Vercel só no servidor; `src/lib/server` importa `server-only`.
- Toda rota valida a sessão (`auth.getUser()`) e usa o cliente Supabase do próprio usuário — o isolamento é garantido por RLS. A service role é usada apenas para alterar créditos (débitos e webhooks de pagamento).
- Payloads validados com zod; entradas de ferramentas re-validadas antes de executar.
- Uploads RAG: extensão/MIME permitidos, limite de tamanho, assinatura `%PDF-`, rejeição de binários disfarçados, UTF-8 estrito, JSON válido, dono do agente verificado.
- Arquivos gerados pelo OS: caminhos relativos sem traversal, sem `.env`, limites de quantidade e tamanho; preview em iframe sandbox sem `allow-same-origin`.
