-- Tighten public settings reads and make new order references unguessable.
-- Requires 0014. Safe to run more than once.

-- Only these settings are intended for public pages. Keep new private
-- configuration keys private by default.
drop policy if exists "settings public or admin read" on public.settings;
create policy "settings public or admin read" on public.settings
  for select using (
    key in ('whatsapp_number', 'whatsapp_contacts')
    or public.is_admin()
  );

-- A reference is a public tracking capability, so give new orders 128 bits
-- of randomness. Existing references remain valid and unchanged.
create or replace function public.assign_secure_order_ref()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.order_ref := 'OD-' || to_char(coalesce(new.created_at, now()), 'YYMMDD')
    || '-' || upper(replace(gen_random_uuid()::text, '-', ''));
  return new;
end;
$$;

drop trigger if exists orders_assign_secure_ref on public.orders;
create trigger orders_assign_secure_ref
  before insert on public.orders
  for each row execute function public.assign_secure_order_ref();
