# AETHERON · Arquitetura das Divisões 1 e 2

Um único app Next.js 14 (App Router, TypeScript estrito) hospeda as duas divisões, com identidade visual compartilhada (fundo `#08090C`, glassmorphism, roxo `#8B5CF6`, núcleo 3D em React Three Fiber) e uma camada de segurança comum.

```mermaid
flowchart LR
  subgraph Browser
    S[AI Studio /] -->|SSE| R1
    O[Aetheron OS /os] -->|SSE| R2
    O -->|srcDoc sandbox| P[Preview iframe]
    P -->|postMessage erros| O
  end
  subgraph "Next.js (servidor)"
    MW[middleware: sessão Supabase]
    R1[/api/agent/run/]
    R2[/api/os/generate/]
    R3[/api/os/deploy/]
    RA[/api/agents, /api/rag/upload, /api/copilot/]
  end
  R1 & R2 -->|chave só no servidor| C[Engine Aetheron Core]
  RA -->|embeddings| OA[OpenAI]
  R1 & R2 & R3 & RA -->|cliente RLS do usuário| DB[(Supabase Postgres + pgvector)]
  R3 -->|VERCEL_TOKEN| V[Vercel]
```

## Camada comum de segurança

| Mecanismo | Onde |
| --- | --- |
| Chaves de LLM/Vercel só no servidor; `import "server-only"` quebra o build se vazarem para o cliente | `src/lib/server/*` |
| Sessão validada com `auth.getUser()` (revalida o JWT) em toda rota | `resolveAuth()` em `src/lib/supabase/server.ts` |
| Todas as queries usam o cliente **do usuário** → RLS é a fronteira de isolamento (sem service role) | repositórios em `src/lib/server` |
| Payloads validados com zod; entradas de ferramentas re-validadas (streaming ansioso não valida) | `schema.ts`, `tools.ts`, `generator.ts` |
| Modo local (sem Supabase) só fora de produção | `resolveAuth()` |
| Middleware redireciona páginas para `/login` e renova cookies | `src/middleware.ts` |

## Divisão 1 — AI Studio

**Banco** (`supabase/migrations/0001_init.sql`): `agents` (id, user_id, name, description, system_instructions, temperature, model_provider, model_name, settings, is_public, timestamps), `agent_tools`, `agent_knowledge_files`, `agent_knowledge_embeddings` (`vector(1536)` + HNSW), `agent_sessions`, `agent_messages` (`parent_id` para ramificações, `thought_process jsonb` com a árvore de raciocínio). Função `match_agent_knowledge` em `security invoker` (respeita RLS). Agentes públicos são leitura para todos; o resto é só do dono.

**`POST /api/agent/run` (SSE)**
1. `resolveAuth()` → 401 se não houver sessão.
2. Carrega o agente do banco (RLS: próprio ou público), cria/retoma a sessão, lê a janela de memória e grava a mensagem do usuário.
3. Faz o streaming da Engine Aetheron Core (chat completions com ferramentas, modelo escolhido pelo roteador no servidor) com loop de ferramentas.
4. Emite eventos: `session`, `status` (alimenta o núcleo 3D), `thought_start/delta`, `text_delta`, `trace` (ferramentas/erros), `done`.
5. No fim — inclusive em desconexão — grava a resposta com `thought_process` e `usage`.

> Temperatura: armazenada por agente e enviada à engine em cada execução.

## Divisão 2 — Aetheron OS

**Banco** (`0002_aetheron_os.sql`): `os_projects` (blueprint, status, revisão), `os_project_files` (caminho único por projeto, check contra path traversal), `os_messages` (conversa + `changed_paths`), `os_deployments`. RLS por dono.

**Pipeline de geração (`POST /api/os/generate`, SSE)**
1. O usuário descreve o sistema. O Arquiteto (Engine Aetheron Core) recebe o pedido + snapshot dos arquivos atuais + erros detectados (no modo correção).
2. Ferramentas: `set_blueprint` (entidades, telas, papéis), `write_file`, `delete_file`. Cada chamada é validada (zod, caminho seguro, limite de 80 arquivos / 200 KB).
3. Estrutura gerada: Next.js + Tailwind, migrações SQL com RLS, `@supabase/ssr` + middleware de auth, rotas `app/api/<entidade>`, README, e `preview.html` — um protótipo navegável autocontido.
4. Eventos SSE: `project`, `status`, `blueprint`, `file_start` (arquivo sendo escrito), `file`, `file_delete`, `text_delta`, `done`.
5. Ao terminar, os arquivos viram uma nova revisão no banco.

**Canvas (`/os`)**
- Chat de co-construção com núcleo 3D e blueprint.
- Explorador de arquivos com visualizador de código.
- Pré-visualização em iframe `sandbox` (sem `allow-same-origin`) nos tamanhos Computador 1280×800, Tablet 820×1180 e Celular 390×844.
- Ponte de erros injetada no preview → console do canvas → **Auto-corrigir** reenvia os erros ao Arquiteto.
- **Publicar** → `POST /api/os/deploy` envia a revisão atual para a API de deployments da Vercel e registra em `os_deployments`.

### Módulo CAD 3D (carcaças e estrutura física)

- **`src/lib/os/cad-generator.ts`** — schema zod da especificação física (peças `box`, `shell`, `cylinder`, `tube`, `cone`, `sphere`; operações `add`/`subtract`; mm, Z para cima) e exportadores de texto: OpenSCAD (`.scad`), vista superior DXF R12 (`-top.dxf`), README com lista de peças. `wantsHardware()` detecta pedidos de robôs/dispositivos.
- **`src/lib/os/cad-geometry.ts`** — geometria Three.js com booleanas reais (`three-bvh-csg`) e exportação STL binária.
- **Pipeline:** a ferramenta `set_cad_spec` do Arquiteto é validada no servidor e vira `hardware/<nome>.cad.json` (fonte de verdade), `.scad`, `-top.dxf` e `README.md` na árvore do projeto.
- **`src/components/os/cad-viewer.tsx`** — aba **Carcaça 3D / Hardware**: órbita/zoom, materiais (plástico, metal, vidro, raio-X, malha), cores, visibilidade por peça e download de STL/SCAD/DXF.
- **STEP:** não é gerado — exige um kernel B-rep (OpenCascade). Caminho recomendado: abrir o `.scad` no FreeCAD (workbench OpenSCAD) e exportar STEP.

Cada `write_file`/`set_cad_spec` é aplicado assim que o bloco da ferramenta termina de chegar no streaming, então interrupções preservam os arquivos já concluídos.

### Upgrade industrial (v2)

**Divisão 1 — núcleo agêntico**
- `src/lib/server/model-router.ts`: roteamento por turno — `realtime` (gpt-4o-mini: conversas curtas), `standard` (gpt-4o), `deep` (gpt-4o: código/raciocínio). Modelos de cada nível configuráveis por `AETHERON_MODEL_*`; desligável por agente ("Roteamento automático"). As requisições são 100% tipadas (sem casts).
- Telemetria do núcleo 3D: `thinking` → `coding` (dentro de bloco ```), `tool` (executando), `responding`, `idle`, `error`. Evento `route` informa nível/modelo/motivo.
- SSE (`/api/agent/run`): frame inicial imediato, heartbeat a cada 15 s, `id:` por evento, `retry:`. Cliente (`sse-client.ts`) refaz a conexão com backoff exponencial em falhas de rede/408/429/5xx **antes** do stream abrir (uma execução não é idempotente, então quedas no meio viram erro explícito). SDK com `maxRetries: 3`.

**Divisão 2 — builder**
- `src/lib/os/builder.ts`: validação de sintaxe por arquivo (compilador TypeScript para TS/TSX/JS, JSON, JSX do `preview.html`, estrutura SQL) e auditoria do blueprint enterprise (App Router, auth, RLS em todas as tabelas, Zod compartilhado, estado global, API validada, preview).
- Self-healing: um `write_file` inválido não entra no projeto — os diagnósticos `arquivo:linha:coluna` voltam ao modelo, que reescreve o arquivo (até 3 tentativas; o canvas mostra cada tentativa no console). Ao fim, itens faltantes da auditoria disparam uma rodada de complemento.
- Prompt do Arquiteto: modelo multi-tenant (organizations/memberships/roles, `is_member`/`has_role` security definer, políticas por operação), `lib/validation` (Zod) e `lib/store` (zustand).

**Divisão 3 — robótica e hardware**
- `cad-generator.ts`: `tolerance` (0,2–0,4 mm/lado) com `fit: "clearance" | "press"`; `screwHole` e `boss` M3/M4 padronizados (passagem ISO 273, rosca em plástico, inserto térmico, alojamento de porca, rebaixo de cabeça); `component` + `mass` para peças de referência; `infill`.
- `cad-geometry.ts`: massa e centro de massa a partir dos sólidos CSG (teorema da divergência), densidade por material × fator de preenchimento FDM; STL só com peças impressas. Validado: cubo de 10 mm em PETG 100% → 1,27 g, CM no centro.
- `firmware-generator.ts` + ferramenta `set_firmware_spec`: projeto PlatformIO para ESP32 com E-stop por hardware (ISR em IRAM escrevendo nos registradores de GPIO, contato NC, trava + reset explícito, polling redundante), dead-man de comunicação, Wi-Fi primário/backup, broker MQTT primário/backup com failover, backoff com jitter, LWT e watchdog (Arduino-ESP32 2.x e 3.x).

## Modo simulação

Sem `OPENAI_API_KEY`, o Studio responde localmente e o OS transmite um projeto de referência completo (PulseFit, gestão de academia) para que toda a interface possa ser explorada.

## Roadmap

- Execução real do projeto gerado (build em sandbox/WebContainer) além do protótipo `preview.html`
- Diff/undo por revisão e edição manual de arquivos no canvas
- Organizações/equipes (RLS por `org_id`) e cobrança
- Ferramentas MCP e webhooks para agentes; agentes do Studio como “funcionários” dentro dos SaaS gerados
