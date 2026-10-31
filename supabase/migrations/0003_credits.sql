-- ════════════════════════════════════════════════════════════════════
-- AETHERON · Planos de assinatura e créditos de geração
-- O usuário só LÊ o próprio saldo; débitos e resets acontecem apenas
-- pelas funções security definer abaixo (não há política de UPDATE).
-- ════════════════════════════════════════════════════════════════════

create table if not exists public.user_credits (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  plan               text not null default 'free' check (plan in ('free', 'starter', 'pro', 'enterprise')),
  credits_monthly    integer not null default 10 check (credits_monthly >= 0),
  credits_remaining  integer not null default 10 check (credits_remaining >= 0),
  period_start       timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table if not exists public.credit_ledger (
  id          bigserial primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  delta       integer not null,
  reason      text not null,
  reference   text,
  created_at  timestamptz not null default now()
);
create index if not exists credit_ledger_user_idx on public.credit_ledger (user_id, created_at desc);

alter table public.user_credits  enable row level security;
alter table public.credit_ledger enable row level security;

create policy user_credits_read_own on public.user_credits for select using (user_id = auth.uid());
create policy credit_ledger_read_own on public.credit_ledger for select using (user_id = auth.uid());

-- Garante a linha de créditos do usuário atual e aplica a renovação mensal.
create or replace function public.ensure_user_credits()
returns public.user_credits
language plpgsql security definer set search_path = public as $$
declare
  v_row public.user_credits;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  insert into public.user_credits (user_id) values (auth.uid())
  on conflict (user_id) do nothing;

  update public.user_credits
     set credits_remaining = credits_monthly,
         period_start = now(),
         updated_at = now()
   where user_id = auth.uid()
     and period_start < now() - interval '1 month';

  select * into v_row from public.user_credits where user_id = auth.uid();
  return v_row;
end;
$$;

-- Debita 1 crédito de forma atômica; falha com 'no_credits' se o saldo for 0.
create or replace function public.consume_credit(p_reason text, p_reference text default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  remaining integer;
begin
  perform public.ensure_user_credits();

  update public.user_credits
     set credits_remaining = credits_remaining - 1,
         updated_at = now()
   where user_id = auth.uid()
     and credits_remaining > 0
  returning credits_remaining into remaining;

  if remaining is null then
    raise exception 'no_credits';
  end if;

  insert into public.credit_ledger (user_id, delta, reason, reference)
  values (auth.uid(), -1, left(p_reason, 80), left(p_reference, 120));

  return remaining;
end;
$$;

revoke all on function public.ensure_user_credits() from public;
revoke all on function public.consume_credit(text, text) from public;
grant execute on function public.ensure_user_credits() to authenticated;
grant execute on function public.consume_credit(text, text) to authenticated;

-- Novos usuários começam no plano gratuito com 10 créditos.
create or replace function public.handle_new_user_credits()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.user_credits (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_credits on auth.users;
create trigger on_auth_user_created_credits
  after insert on auth.users
  for each row execute function public.handle_new_user_credits();
