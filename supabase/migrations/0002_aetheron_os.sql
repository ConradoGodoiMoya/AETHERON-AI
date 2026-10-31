-- ════════════════════════════════════════════════════════════════════
-- AETHERON · Divisão 2 — AETHERON OS (construtor de SaaS com IA)
-- Projetos gerados, árvore de arquivos versionada, conversa de
-- co-construção, erros detectados e deploys.
-- ════════════════════════════════════════════════════════════════════

create table if not exists public.os_projects (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 80),
  description  text not null default '',
  -- Blueprint gerado pela IA: entidades, telas, rotas, papéis de usuário
  blueprint    jsonb not null default '{}'::jsonb,
  status       text not null default 'draft' check (status in ('draft', 'generating', 'ready', 'error', 'deployed')),
  revision     integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists os_projects_user_idx on public.os_projects (user_id);
create trigger os_projects_touch before update on public.os_projects
  for each row execute function public.touch_updated_at();

create table if not exists public.os_project_files (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.os_projects (id) on delete cascade,
  path        text not null check (path !~ '(^/|\.\.)'),   -- caminho relativo, sem path traversal
  language    text not null default 'plaintext',
  content     text not null default '',
  revision    integer not null default 0,
  updated_at  timestamptz not null default now(),
  unique (project_id, path)
);
create trigger os_project_files_touch before update on public.os_project_files
  for each row execute function public.touch_updated_at();

create table if not exists public.os_messages (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.os_projects (id) on delete cascade,
  role             text not null check (role in ('user', 'assistant', 'system')),
  content          text not null default '',
  thought_process  jsonb not null default '[]'::jsonb,
  -- Arquivos alterados nesta rodada (para diff / desfazer)
  changed_paths    text[] not null default '{}',
  created_at       timestamptz not null default now()
);
create index if not exists os_messages_project_idx on public.os_messages (project_id, created_at);

create table if not exists public.os_deployments (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.os_projects (id) on delete cascade,
  provider     text not null default 'vercel',
  external_id  text,
  url          text,
  status       text not null default 'queued' check (status in ('queued', 'building', 'ready', 'error')),
  revision     integer not null,
  created_at   timestamptz not null default now()
);
create index if not exists os_deployments_project_idx on public.os_deployments (project_id, created_at desc);

-- ── RLS ─────────────────────────────────────────────────────────────
create or replace function public.owns_os_project(p_project_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.os_projects where id = p_project_id and user_id = auth.uid());
$$;

alter table public.os_projects      enable row level security;
alter table public.os_project_files enable row level security;
alter table public.os_messages      enable row level security;
alter table public.os_deployments   enable row level security;

create policy os_projects_owner on public.os_projects
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy os_files_owner on public.os_project_files
  for all using (public.owns_os_project(project_id)) with check (public.owns_os_project(project_id));
create policy os_messages_owner on public.os_messages
  for all using (public.owns_os_project(project_id)) with check (public.owns_os_project(project_id));
create policy os_deployments_owner on public.os_deployments
  for all using (public.owns_os_project(project_id)) with check (public.owns_os_project(project_id));
