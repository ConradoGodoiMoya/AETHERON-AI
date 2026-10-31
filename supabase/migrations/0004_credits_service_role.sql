-- ════════════════════════════════════════════════════════════════════
-- AETHERON · Créditos: escrita exclusiva do servidor (service role)
--   • O usuário autenticado só LÊ o próprio saldo (SELECT via RLS).
--   • Nenhum cliente (anon/authenticated) consegue INSERT/UPDATE/DELETE,
--     nem chamar as funções que alteram saldo.
--   • Só as API Routes do Next.js, com SUPABASE_SERVICE_ROLE_KEY, debitam
--     gerações e creditam recargas confirmadas pelo webhook de pagamento.
-- ════════════════════════════════════════════════════════════════════

-- 1) Privilégios de tabela: leitura apenas; escrita só para service_role.
revoke insert, update, delete on public.user_credits  from anon, authenticated;
revoke insert, update, delete on public.credit_ledger from anon, authenticated;
grant select on public.user_credits  to authenticated;
grant select on public.credit_ledger to authenticated;
grant select, insert, update, delete on public.user_credits  to service_role;
grant select, insert, update, delete on public.credit_ledger to service_role;

-- 2) RLS: só a política de SELECT do próprio usuário existe (0003). Sem políticas de
--    escrita, qualquer UPDATE vindo do cliente é negado mesmo que um GRANT volte a existir.
--    A service role ignora RLS por definição.
alter table public.user_credits  force row level security;
alter table public.credit_ledger force row level security;

-- 3) As funções da 0003 dependiam de auth.uid() e eram executáveis pelo cliente: removidas.
drop function if exists public.consume_credit(text, text);
drop function if exists public.ensure_user_credits();

-- 4) Compras avulsas: idempotência por ID do pagamento (webhooks são reenviados).
create table if not exists public.credit_purchases (
  id               bigserial primary key,
  payment_id       text not null unique,
  user_id          uuid not null references auth.users (id) on delete cascade,
  package_id       text not null,
  credits          integer not null check (credits > 0),
  amount_cents     integer not null check (amount_cents >= 0),
  method           text not null check (method in ('pix', 'card')),
  created_at       timestamptz not null default now()
);
create index if not exists credit_purchases_user_idx on public.credit_purchases (user_id, created_at desc);
alter table public.credit_purchases enable row level security;
alter table public.credit_purchases force row level security;
create policy credit_purchases_read_own on public.credit_purchases for select using (user_id = auth.uid());
revoke insert, update, delete on public.credit_purchases from anon, authenticated;
grant select on public.credit_purchases to authenticated;
grant select, insert on public.credit_purchases to service_role;
grant usage, select on sequence public.credit_purchases_id_seq to service_role;

-- 5) Funções administrativas (somente service_role).

-- Garante a linha de créditos e aplica a renovação mensal da cota do plano.
create or replace function public.admin_ensure_user_credits(p_user_id uuid)
returns public.user_credits
language plpgsql security definer set search_path = public as $$
declare
  v_row public.user_credits;
begin
  insert into public.user_credits (user_id) values (p_user_id) on conflict (user_id) do nothing;

  -- Renovação: repõe a cota mensal sem apagar créditos avulsos acima dela.
  update public.user_credits
     set credits_remaining = greatest(credits_remaining, credits_monthly),
         period_start = now(),
         updated_at = now()
   where user_id = p_user_id
     and period_start < now() - interval '1 month';

  select * into v_row from public.user_credits where user_id = p_user_id;
  return v_row;
end;
$$;

-- Debita 1 crédito de forma atômica; 'no_credits' se o saldo for 0.
create or replace function public.admin_consume_credit(p_user_id uuid, p_reason text, p_reference text default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_remaining integer;
begin
  perform public.admin_ensure_user_credits(p_user_id);

  update public.user_credits
     set credits_remaining = credits_remaining - 1, updated_at = now()
   where user_id = p_user_id and credits_remaining > 0
  returning credits_remaining into v_remaining;

  if v_remaining is null then
    raise exception 'no_credits';
  end if;

  insert into public.credit_ledger (user_id, delta, reason, reference)
  values (p_user_id, -1, left(p_reason, 80), left(p_reference, 120));
  return v_remaining;
end;
$$;

-- Aplica uma recarga confirmada: credits = credits + p_credits, uma única vez por pagamento.
-- Retorna o novo saldo, ou NULL se o pagamento já tinha sido aplicado (webhook repetido).
create or replace function public.admin_apply_recharge(
  p_payment_id text,
  p_user_id uuid,
  p_package_id text,
  p_credits integer,
  p_amount_cents integer,
  p_method text
)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_remaining integer;
begin
  if p_credits <= 0 then
    raise exception 'invalid_credits';
  end if;

  insert into public.credit_purchases (payment_id, user_id, package_id, credits, amount_cents, method)
  values (p_payment_id, p_user_id, p_package_id, p_credits, p_amount_cents, p_method)
  on conflict (payment_id) do nothing;

  if not found then
    return null; -- já processado
  end if;

  perform public.admin_ensure_user_credits(p_user_id);

  update public.user_credits
     set credits_remaining = credits_remaining + p_credits, updated_at = now()
   where user_id = p_user_id
  returning credits_remaining into v_remaining;

  insert into public.credit_ledger (user_id, delta, reason, reference)
  values (p_user_id, p_credits, 'recarga:' || p_package_id, p_payment_id);
  return v_remaining;
end;
$$;

revoke all on function public.admin_ensure_user_credits(uuid) from public, anon, authenticated;
revoke all on function public.admin_consume_credit(uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_apply_recharge(text, uuid, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_ensure_user_credits(uuid) to service_role;
grant execute on function public.admin_consume_credit(uuid, text, text) to service_role;
grant execute on function public.admin_apply_recharge(text, uuid, text, integer, integer, text) to service_role;

-- 6) Realtime: o navegador do usuário recebe a mudança do próprio saldo (RLS filtra por usuário)
--    e libera a plataforma assim que a recarga cai.
do $$
begin
  alter publication supabase_realtime add table public.user_credits;
exception when duplicate_object then null;
end $$;
