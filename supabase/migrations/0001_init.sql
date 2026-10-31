-- ════════════════════════════════════════════════════════════════════
-- AETHERON · Divisão 1 — AI STUDIO
-- Agentes configuráveis com RAG (pgvector), ferramentas, sessões e
-- histórico com árvore de raciocínio. Isolamento por usuário via RLS.
-- ════════════════════════════════════════════════════════════════════

create extension if not exists vector;
create extension if not exists pgcrypto;

-- updated_at automático ----------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ── agents ───────────────────────────────────────────────────────────
create table if not exists public.agents (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name                 text not null check (char_length(name) between 1 and 80),
  description          text not null default '',
  system_instructions  text not null default '' check (char_length(system_instructions) <= 20000),
  temperature          numeric(3, 2) not null default 0.70 check (temperature between 0 and 2),
  model_provider       text not null default 'anthropic' check (model_provider in ('anthropic', 'openai')),
  model_name           text not null default 'claude-opus-5-5',
  -- Persona, memória e regras de segurança (ver AgentConfig no frontend)
  settings             jsonb not null default '{}'::jsonb,
  is_public            boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists agents_user_idx on public.agents (user_id);
create trigger agents_touch before update on public.agents
  for each row execute function public.touch_updated_at();

-- ── agent_tools (function calling / integrações) ────────────────────
create table if not exists public.agent_tools (
  id          uuid primary key default gen_random_uuid(),
  agent_id    uuid not null references public.agents (id) on delete cascade,
  tool_key    text not null,                       -- ex.: calculator, knowledge_search, http_fetch
  enabled     boolean not null default true,
  config      jsonb not null default '{}'::jsonb,   -- parâmetros da integração (nunca segredos em texto puro)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (agent_id, tool_key)
);
create trigger agent_tools_touch before update on public.agent_tools
  for each row execute function public.touch_updated_at();

-- ── agent_knowledge_files (arquivos do RAG) ─────────────────────────
create table if not exists public.agent_knowledge_files (
  id           uuid primary key default gen_random_uuid(),
  agent_id     uuid not null references public.agents (id) on delete cascade,
  file_name    text not null,
  mime_type    text not null,
  size_bytes   integer not null check (size_bytes > 0),
  status       text not null default 'processing' check (status in ('processing', 'indexed', 'failed')),
  chunk_count  integer not null default 0,
  error        text,
  created_at   timestamptz not null default now()
);
create index if not exists agent_knowledge_files_agent_idx on public.agent_knowledge_files (agent_id);

-- ── agent_knowledge_embeddings (vetores, text-embedding-3-small) ───
create table if not exists public.agent_knowledge_embeddings (
  id           bigserial primary key,
  file_id      uuid not null references public.agent_knowledge_files (id) on delete cascade,
  agent_id     uuid not null references public.agents (id) on delete cascade,
  chunk_index  integer not null,
  content      text not null,
  embedding    vector(1536) not null
);
create index if not exists agent_knowledge_embeddings_agent_idx on public.agent_knowledge_embeddings (agent_id);
create index if not exists agent_knowledge_embeddings_hnsw
  on public.agent_knowledge_embeddings using hnsw (embedding vector_cosine_ops);

-- ── agent_sessions / agent_messages (playground) ───────────────────
create table if not exists public.agent_sessions (
  id          uuid primary key default gen_random_uuid(),
  agent_id    uuid not null references public.agents (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default 'Nova sessão',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists agent_sessions_agent_idx on public.agent_sessions (agent_id, user_id);
create trigger agent_sessions_touch before update on public.agent_sessions
  for each row execute function public.touch_updated_at();

create table if not exists public.agent_messages (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.agent_sessions (id) on delete cascade,
  parent_id        uuid references public.agent_messages (id) on delete set null, -- árvore de conversa (branches)
  role             text not null check (role in ('user', 'assistant', 'tool', 'system')),
  content          text not null default '',
  -- Árvore de raciocínio: [{ kind, title, detail, ts }] — thoughts, tool calls e resultados
  thought_process  jsonb not null default '[]'::jsonb,
  usage            jsonb,
  created_at       timestamptz not null default now()
);
create index if not exists agent_messages_session_idx on public.agent_messages (session_id, created_at);

-- ── Busca semântica (executa com os privilégios do chamador → RLS vale) ──
create or replace function public.match_agent_knowledge(
  query_embedding vector(1536),
  match_agent_id  uuid,
  match_count     int default 5
)
returns table (content text, file_name text, similarity float)
language sql stable security invoker
as $$
  select e.content,
         f.file_name,
         1 - (e.embedding <=> query_embedding) as similarity
  from public.agent_knowledge_embeddings e
  join public.agent_knowledge_files f on f.id = e.file_id
  where e.agent_id = match_agent_id
  order by e.embedding <=> query_embedding
  limit match_count;
$$;

-- ════════════════════════════════════════════════════════════════════
-- RLS — cada usuário só enxerga e altera o que é dele; agentes públicos
-- são somente leitura para os demais.
-- ════════════════════════════════════════════════════════════════════

-- Dono do agente (security definer evita recursão de RLS nas subconsultas)
create or replace function public.owns_agent(p_agent_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.agents where id = p_agent_id and user_id = auth.uid());
$$;

alter table public.agents                     enable row level security;
alter table public.agent_tools                enable row level security;
alter table public.agent_knowledge_files      enable row level security;
alter table public.agent_knowledge_embeddings enable row level security;
alter table public.agent_sessions             enable row level security;
alter table public.agent_messages             enable row level security;

create policy agents_select on public.agents
  for select using (user_id = auth.uid() or is_public);
create policy agents_insert on public.agents
  for insert with check (user_id = auth.uid());
create policy agents_update on public.agents
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy agents_delete on public.agents
  for delete using (user_id = auth.uid());

create policy agent_tools_owner on public.agent_tools
  for all using (public.owns_agent(agent_id)) with check (public.owns_agent(agent_id));

create policy knowledge_files_owner on public.agent_knowledge_files
  for all using (public.owns_agent(agent_id)) with check (public.owns_agent(agent_id));

create policy knowledge_embeddings_owner on public.agent_knowledge_embeddings
  for all using (public.owns_agent(agent_id)) with check (public.owns_agent(agent_id));

create policy sessions_owner on public.agent_sessions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy messages_owner on public.agent_messages
  for all
  using (exists (select 1 from public.agent_sessions s where s.id = session_id and s.user_id = auth.uid()))
  with check (exists (select 1 from public.agent_sessions s where s.id = session_id and s.user_id = auth.uid()));
