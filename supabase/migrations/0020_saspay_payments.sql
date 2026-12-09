-- SasPay Mobile Money payments. Paste once into the Supabase SQL Editor.
alter table public.orders
  add column if not exists payment_status text not null default 'pending',
  add column if not exists paid_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_payment_status_check') then
    alter table public.orders add constraint orders_payment_status_check
      check (payment_status in ('pending', 'paid'));
  end if;
end $$;

create table if not exists public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'XAF' check (currency = 'XAF'),
  network text not null check (network in ('mtn_cm', 'orange_cm')),
  phone text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'SUCCESS', 'FAILED', 'CANCELLED')),
  provider text not null default 'saspay',
  provider_transaction_id text,
  charged_amount numeric(14,2),
  fee_amount numeric(14,2),
  net_amount numeric(14,2),
  failure_reason text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint payment_attempts_provider_transaction_unique unique (provider, provider_transaction_id)
);

create unique index if not exists payment_attempts_one_pending_order_idx
  on public.payment_attempts (order_id) where status = 'PENDING';
create index if not exists payment_attempts_order_created_idx
  on public.payment_attempts (order_id, created_at desc);

alter table public.payment_attempts enable row level security;
drop policy if exists "customers read own payment attempts" on public.payment_attempts;
create policy "customers read own payment attempts" on public.payment_attempts
  for select to authenticated using (
    exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid())
  );
revoke insert, update, delete on public.payment_attempts from anon, authenticated;
grant select on public.payment_attempts to authenticated;
grant all on public.payment_attempts to service_role;

-- Keep existing manual payments reflected at the new order level.
update public.orders o
set payment_status = 'paid', paid_at = coalesce(o.paid_at, now())
where o.payment_status = 'pending'
  and not o.delivery_needs_quote
  and exists (select 1 from public.order_items oi where oi.order_id = o.id)
  and not exists (
    select 1 from public.order_items oi
    where oi.order_id = o.id and (oi.payment_status <> 'paid' or oi.needs_quote)
  );

create or replace function public.settle_saspay_payment(
  p_attempt_id uuid,
  p_provider_transaction_id text,
  p_provider_status text,
  p_currency text,
  p_charged_amount numeric,
  p_fee_amount numeric,
  p_net_amount numeric,
  p_failure_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_id uuid;
  v_attempt_status text;
  v_saved_transaction_id text;
  v_order_status text;
  v_delivery_fee numeric;
  v_delivery_quote boolean;
  v_expected_amount numeric;
  v_has_items boolean;
  v_has_quote boolean;
  v_has_paid_item boolean;
  v_needs_review boolean := false;
  v_order_paid boolean := false;
begin
  select a.order_id, a.status, a.provider_transaction_id,
         o.payment_status, o.delivery_fee_xaf, o.delivery_needs_quote
  into v_order_id, v_attempt_status, v_saved_transaction_id,
       v_order_status, v_delivery_fee, v_delivery_quote
  from public.payment_attempts a
  join public.orders o on o.id = a.order_id
  where a.id = p_attempt_id and a.provider = 'saspay'
  for update of a, o;

  if not found then raise exception 'Payment attempt not found'; end if;
  if v_saved_transaction_id is null or v_saved_transaction_id <> p_provider_transaction_id then
    raise exception 'Provider transaction id mismatch';
  end if;
  if p_provider_status not in ('PENDING', 'SUCCESS', 'FAILED', 'CANCELLED') then
    raise exception 'Unsupported provider status';
  end if;

  if v_attempt_status <> 'PENDING' then
    return jsonb_build_object('status', v_attempt_status, 'order_paid', v_order_status = 'paid', 'needs_review', false);
  end if;
  if p_provider_status = 'PENDING' then
    return jsonb_build_object('status', 'PENDING', 'order_paid', v_order_status = 'paid', 'needs_review', false);
  end if;

  if p_provider_status = 'SUCCESS' then
    select coalesce(sum(oi.price_at_order), 0) + v_delivery_fee,
           count(oi.id) > 0,
           coalesce(bool_or(oi.needs_quote), false),
           coalesce(bool_or(oi.payment_status = 'paid'), false)
    into v_expected_amount, v_has_items, v_has_quote, v_has_paid_item
    from public.order_items oi where oi.order_id = v_order_id;
    v_needs_review := p_currency is distinct from 'XAF'
      or p_net_amount is distinct from v_expected_amount
      or not v_has_items or v_has_quote or v_delivery_quote
      or v_order_status <> 'pending' or v_has_paid_item;
  end if;

  update public.payment_attempts
  set status = p_provider_status,
      charged_amount = p_charged_amount,
      fee_amount = p_fee_amount,
      net_amount = p_net_amount,
      failure_reason = case
        when p_provider_status = 'SUCCESS' and v_needs_review then 'needs review: verified currency or amount does not match order'
        when p_provider_status in ('FAILED', 'CANCELLED') then left(coalesce(p_failure_reason, p_provider_status), 240)
        else null
      end,
      completed_at = now()
  where id = p_attempt_id and status = 'PENDING';

  if p_provider_status = 'SUCCESS' and not v_needs_review then
    update public.orders
    set payment_status = 'paid', paid_at = coalesce(paid_at, now())
    where id = v_order_id and payment_status = 'pending' and not delivery_needs_quote;
    v_order_paid := found;
    if v_order_paid then
      update public.order_items set payment_status = 'paid'
      where order_id = v_order_id and payment_status = 'pending' and not needs_quote;
    else
      v_needs_review := true;
      update public.payment_attempts set failure_reason = 'needs review: order was already settled' where id = p_attempt_id;
    end if;
  end if;

  return jsonb_build_object('status', p_provider_status, 'order_paid', v_order_paid, 'needs_review', v_needs_review);
end;
$$;

revoke all on function public.settle_saspay_payment(uuid, text, text, text, numeric, numeric, numeric, text) from public, anon, authenticated;
grant execute on function public.settle_saspay_payment(uuid, text, text, text, numeric, numeric, numeric, text) to service_role;
