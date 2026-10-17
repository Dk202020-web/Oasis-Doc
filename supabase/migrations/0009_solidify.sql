-- ============================================================
-- Solidify: private settings, notification dedupe, customer notes,
-- orphan upload cleanup, admin counters.
-- Requires 0008. Safe to run more than once.
-- ============================================================

-- ---------- Private settings ----------
-- admin_email is only needed by admins and the Edge Function (service
-- role); public pages only need the WhatsApp contacts.
drop policy if exists "settings public read" on public.settings;
drop policy if exists "settings public or admin read" on public.settings;
create policy "settings public or admin read" on public.settings
  for select using (key not in ('admin_email') or public.is_admin());

-- ---------- New-order notification sent once ----------
alter table public.orders
  add column if not exists admin_notified_at timestamptz;

-- ---------- Customer-visible note + last update time ----------
alter table public.order_items
  add column if not exists customer_note text,
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists on_order_items_touch on public.order_items;
create trigger on_order_items_touch
  before update on public.order_items
  for each row execute function public.touch_updated_at();

-- ---------- Orphan upload cleanup ----------
-- Checkout uploads files before submit_order() runs. If the order is
-- rejected, the customer may delete those uploads — but never a file that
-- is already attached to an order or a diploma quote.
drop policy if exists "source files owner delete unattached" on storage.objects;
create policy "source files owner delete unattached"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'order-source-files'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not exists (
      select 1 from public.order_item_files f where f.storage_path = objects.name
    )
    and not exists (
      select 1
      from public.credential_price_quotes q,
           jsonb_array_elements(q.documents) d
      where d->>'storage_path' = objects.name
    )
  );

-- ---------- Admin dashboard counters ----------
create or replace function public.admin_request_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'pending', count(*) filter (where status = 'pending'),
    'paid', count(*) filter (where status = 'paid'),
    'in_progress', count(*) filter (where status = 'in_progress'),
    'final', count(*) filter (where status in ('validated', 'completed', 'available')),
    'rejected', count(*) filter (where status = 'rejected'),
    'diploma_quotes', (select count(*) from public.credential_price_quotes)
  )
  into result
  from public.order_items;

  return result;
end;
$$;

revoke all on function public.admin_request_counts() from public, anon;
grant execute on function public.admin_request_counts() to authenticated;
