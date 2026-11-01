-- AETHERON · Créditos de teste gratuitos concedidos uma única vez (Termos de Serviço, seção 3.2)
-- O plano "free" recebe os créditos iniciais na criação da conta e não é mais renovado.
-- A renovação mensal da cota passa a valer somente para planos pagos (starter, pro, enterprise).
-- Mesma assinatura da 0004: as rotas de API não mudam.

create or replace function public.admin_ensure_user_credits(p_user_id uuid)
returns public.user_credits
language plpgsql security definer set search_path = public as $$
declare
  v_row public.user_credits;
begin
  insert into public.user_credits (user_id) values (p_user_id) on conflict (user_id) do nothing;

  -- Renovação mensal apenas de planos pagos: repõe a cota sem apagar créditos avulsos acima dela.
  update public.user_credits
     set credits_remaining = greatest(credits_remaining, credits_monthly),
         period_start = now(),
         updated_at = now()
   where user_id = p_user_id
     and plan <> 'free'
     and period_start < now() - interval '1 month';

  select * into v_row from public.user_credits where user_id = p_user_id;
  return v_row;
end;
$$;

revoke all on function public.admin_ensure_user_credits(uuid) from public, anon, authenticated;
grant execute on function public.admin_ensure_user_credits(uuid) to service_role;
