-- AETHERON · Créditos com trava de linha explícita (SELECT … FOR UPDATE)
-- Mesmas assinaturas da 0004: as rotas de API não mudam. Cada função trava a linha de saldo
-- do usuário antes de ler e alterar, então débitos e recargas concorrentes são serializados
-- e o saldo validado é exatamente o saldo alterado.

create or replace function public.admin_consume_credit(p_user_id uuid, p_reason text, p_reference text default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_remaining integer;
begin
  perform public.admin_ensure_user_credits(p_user_id);

  select credits_remaining into v_remaining
    from public.user_credits
   where user_id = p_user_id
   for update;

  if v_remaining is null or v_remaining <= 0 then
    raise exception 'no_credits';
  end if;

  update public.user_credits
     set credits_remaining = v_remaining - 1, updated_at = now()
   where user_id = p_user_id;

  insert into public.credit_ledger (user_id, delta, reason, reference)
  values (p_user_id, -1, left(p_reason, 80), left(p_reference, 120));
  return v_remaining - 1;
end;
$$;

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

  -- Idempotência: o primeiro registro do pagamento vence; repetições retornam NULL.
  insert into public.credit_purchases (payment_id, user_id, package_id, credits, amount_cents, method)
  values (p_payment_id, p_user_id, p_package_id, p_credits, p_amount_cents, p_method)
  on conflict (payment_id) do nothing;

  if not found then
    return null;
  end if;

  perform public.admin_ensure_user_credits(p_user_id);

  select credits_remaining into v_remaining
    from public.user_credits
   where user_id = p_user_id
   for update;

  update public.user_credits
     set credits_remaining = v_remaining + p_credits, updated_at = now()
   where user_id = p_user_id;

  insert into public.credit_ledger (user_id, delta, reason, reference)
  values (p_user_id, p_credits, 'recarga:' || p_package_id, p_payment_id);
  return v_remaining + p_credits;
end;
$$;

revoke all on function public.admin_consume_credit(uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_apply_recharge(text, uuid, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_consume_credit(uuid, text, text) to service_role;
grant execute on function public.admin_apply_recharge(text, uuid, text, integer, integer, text) to service_role;
