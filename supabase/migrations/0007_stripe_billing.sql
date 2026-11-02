-- ════════════════════════════════════════════════════════════════════
-- AETHERON · Cobrança Stripe: clientes, assinaturas, idempotência de eventos
-- e histórico transacional (credit_transactions).
--   • Leitura: cada usuário só vê os próprios registros (RLS por auth.uid()).
--   • Escrita: exclusiva da service role (webhook /api/webhooks/stripe).
--   • Créditos alterados só por funções PL/pgSQL com trava de linha (FOR UPDATE).
-- ════════════════════════════════════════════════════════════════════

-- 1) Métodos aceitos nas compras (cartão, carteiras Apple/Google Pay, Pix, boleto, assinatura).
alter table public.credit_purchases drop constraint if exists credit_purchases_method_check;
alter table public.credit_purchases
  add constraint credit_purchases_method_check check (method in ('pix', 'card', 'boleto', 'wallet', 'subscription'));

-- 2) Cliente Stripe de cada usuário (um por conta).
create table if not exists public.billing_customers (
  user_id             uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id  text not null unique,
  created_at          timestamptz not null default now()
);

-- 3) Assinaturas recorrentes.
create table if not exists public.subscriptions (
  stripe_subscription_id  text primary key,
  user_id                 uuid not null references auth.users (id) on delete cascade,
  plan                    text not null check (plan in ('starter', 'pro', 'enterprise')),
  status                  text not null,
  current_period_end      timestamptz,
  cancel_at_period_end    boolean not null default false,
  updated_at              timestamptz not null default now()
);
create index if not exists subscriptions_user_idx on public.subscriptions (user_id, updated_at desc);

-- 4) Idempotência por evento: o webhook registra o event.id antes de processar.
create table if not exists public.stripe_events (
  id           text primary key,
  type         text not null,
  received_at  timestamptz not null default now()
);

alter table public.billing_customers enable row level security;
alter table public.billing_customers force row level security;
alter table public.subscriptions     enable row level security;
alter table public.subscriptions     force row level security;
alter table public.stripe_events     enable row level security;
alter table public.stripe_events     force row level security;

drop policy if exists billing_customers_read_own on public.billing_customers;
create policy billing_customers_read_own on public.billing_customers for select using (user_id = auth.uid());
drop policy if exists subscriptions_read_own on public.subscriptions;
create policy subscriptions_read_own on public.subscriptions for select using (user_id = auth.uid());
-- stripe_events: sem políticas — nenhum cliente lê ou escreve.

revoke all on public.billing_customers, public.subscriptions, public.stripe_events from anon, authenticated;
grant select on public.billing_customers, public.subscriptions to authenticated;
grant select, insert, update, delete on public.billing_customers, public.subscriptions, public.stripe_events to service_role;

-- 5) Histórico transacional completo (débitos de geração, recargas, ciclos de assinatura).
--    View sobre o razão de créditos; security_invoker aplica o RLS de quem consulta.
create or replace view public.credit_transactions
with (security_invoker = true) as
select
  l.id,
  l.user_id,
  l.delta,
  case
    when l.delta < 0 then 'consumo'
    when l.reason like 'assinatura:%' then 'assinatura'
    when l.reason like 'recarga:%' then 'recarga'
    else 'ajuste'
  end as kind,
  l.reason,
  l.reference,
  l.created_at
from public.credit_ledger l;
grant select on public.credit_transactions to authenticated, service_role;

-- 6) Renovação de planos pagos agora vem dos pagamentos de fatura (invoice.payment_succeeded):
--    esta função só garante a linha de saldo (o plano free não renova — 0006).
create or replace function public.admin_ensure_user_credits(p_user_id uuid)
returns public.user_credits
language plpgsql security definer set search_path = public as $$
declare
  v_row public.user_credits;
begin
  insert into public.user_credits (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select * into v_row from public.user_credits where user_id = p_user_id;
  return v_row;
end;
$$;

-- 7) Ciclo pago de assinatura: define o plano e repõe a cota do ciclo, uma vez por fatura.
--    Créditos avulsos acima da cota são preservados; a cota do plano não acumula entre ciclos.
--    Retorna o novo saldo, ou NULL se a fatura já tinha sido aplicada.
create or replace function public.admin_apply_subscription_invoice(
  p_invoice_id   text,
  p_user_id      uuid,
  p_plan         text,
  p_monthly      integer,
  p_amount_cents integer
)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_before integer;
  v_after  integer;
begin
  if p_plan not in ('starter', 'pro', 'enterprise') or p_monthly <= 0 then
    raise exception 'invalid_plan';
  end if;

  insert into public.credit_purchases (payment_id, user_id, package_id, credits, amount_cents, method)
  values (p_invoice_id, p_user_id, 'plano:' || p_plan, p_monthly, p_amount_cents, 'subscription')
  on conflict (payment_id) do nothing;
  if not found then
    return null; -- fatura já processada (webhook reenviado)
  end if;

  perform public.admin_ensure_user_credits(p_user_id);

  select credits_remaining into v_before
    from public.user_credits
   where user_id = p_user_id
   for update;

  v_after := greatest(v_before, p_monthly);
  update public.user_credits
     set plan = p_plan,
         credits_monthly = p_monthly,
         credits_remaining = v_after,
         period_start = now(),
         updated_at = now()
   where user_id = p_user_id;

  insert into public.credit_ledger (user_id, delta, reason, reference)
  values (p_user_id, v_after - v_before, 'assinatura:' || p_plan, p_invoice_id);
  return v_after;
end;
$$;

-- 8) Fim da assinatura: volta ao plano free mantendo os créditos que ainda restam.
create or replace function public.admin_end_subscription(p_user_id uuid, p_subscription_id text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_ensure_user_credits(p_user_id);
  perform 1 from public.user_credits where user_id = p_user_id for update;
  update public.user_credits
     set plan = 'free', credits_monthly = 10, updated_at = now()
   where user_id = p_user_id;
  insert into public.credit_ledger (user_id, delta, reason, reference)
  values (p_user_id, 0, 'assinatura:encerrada', p_subscription_id);
end;
$$;

revoke all on function public.admin_ensure_user_credits(uuid) from public, anon, authenticated;
revoke all on function public.admin_apply_subscription_invoice(text, uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.admin_end_subscription(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_ensure_user_credits(uuid) to service_role;
grant execute on function public.admin_apply_subscription_invoice(text, uuid, text, integer, integer) to service_role;
grant execute on function public.admin_end_subscription(uuid, text) to service_role;
