-- ============================================================
-- Security hardening
--  1. Users can no longer change their own role/email (privilege escalation)
--  2. Admin invites only promote accounts whose email is confirmed
--  3. Deliverables are readable only by the owning customer and admins
--  4. Orders are created server-side by submit_order(): price, status and
--     order_ref come from the database, never from the browser
--  5. Public order tracking no longer exposes submitted form values
--  6. Pinned search_path on every security definer helper
-- Safe to run more than once.
-- ============================================================

-- ---------- 6. search_path on existing helpers ----------
alter function public.is_admin() set search_path = public;
alter function public.normalize_admin_invite_email() set search_path = public;

-- ---------- 1. Protect privileged columns on public.users ----------
-- Customers keep updating full_name/phone through the existing
-- "users update own" policy; anything else requires an admin. Requests
-- without a user JWT (SQL editor, service role) are not restricted.
create or replace function public.protect_user_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.id is distinct from old.id
      or new.role is distinct from old.role
      or new.email is distinct from old.email
      or new.created_at is distinct from old.created_at then
      raise exception 'You are not allowed to change these account fields'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists on_users_protect_columns on public.users;
create trigger on_users_protect_columns
  before update on public.users
  for each row execute function public.protect_user_columns();

-- ---------- 2. Admin invites require a confirmed email ----------
-- Without this, anyone could sign up with an invited address they do not
-- own and be promoted before proving ownership of it.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  invited boolean;
begin
  select new.email_confirmed_at is not null and exists (
    select 1 from public.admin_invites
    where email = lower(btrim(new.email))
  ) into invited;

  insert into public.users (id, full_name, email, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    lower(btrim(new.email)),
    nullif(btrim(coalesce(new.raw_user_meta_data->>'phone', '')), ''),
    case when invited then 'admin' else 'user' end
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- Promote invited users at the moment they confirm their email.
create or replace function public.handle_auth_user_confirmed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email_confirmed_at is not null and exists (
    select 1 from public.admin_invites
    where email = lower(btrim(new.email))
  ) then
    update public.users set role = 'admin' where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.handle_auth_user_confirmed();

-- Existing accounts are promoted only if their auth email is confirmed.
create or replace function public.handle_new_admin_invite()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.users u
    set role = 'admin'
    from auth.users au
    where au.id = u.id
      and au.email_confirmed_at is not null
      and lower(btrim(au.email)) = lower(btrim(new.email));
  return new;
end;
$$;

-- ---------- 3. Deliverables: owner or admin only ----------
drop policy if exists "deliverables read" on storage.objects;
drop policy if exists "deliverables owner or admin read" on storage.objects;
create policy "deliverables owner or admin read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'order-deliverables'
    and (
      public.is_admin()
      or exists (
        select 1
        from public.order_item_files f
        join public.order_items oi on oi.id = f.order_item_id
        join public.orders o on o.id = oi.order_id
        where f.storage_path = objects.name
          and f.kind = 'deliverable'
          and o.user_id = auth.uid()
      )
    )
  );

-- Hard upper bounds per file; per-field limits are enforced in submit_order().
update storage.buckets set file_size_limit = 20 * 1024 * 1024 where id = 'order-source-files';
update storage.buckets set file_size_limit = 50 * 1024 * 1024 where id = 'order-deliverables';

-- ---------- 4. Server-side order creation ----------
-- p_items: [{ service_id, values: { <requirement_id>: text },
--             files: [{ requirement_id, storage_path, file_name }] }]
-- Files must already be uploaded to order-source-files under the caller's
-- own folder. Everything is inserted in one transaction.
create or replace function public.submit_order(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_order public.orders;
  v_ref text;
  v_item jsonb;
  v_values jsonb;
  v_files jsonb;
  v_clean jsonb;
  v_value text;
  v_file jsonb;
  v_path text;
  v_size bigint;
  v_ext text;
  v_formats text[];
  v_service public.services;
  v_req public.service_requirements;
  v_item_id uuid;
  v_total numeric := 0;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'An order must contain between 1 and 20 services';
  end if;

  for attempt in 1..5 loop
    v_ref := 'OD-' || to_char(now(), 'YYMMDD') || '-'
      || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    begin
      insert into public.orders (user_id, order_ref)
        values (v_user, v_ref)
        returning * into v_order;
      exit;
    exception when unique_violation then
      if attempt = 5 then raise; end if;
    end;
  end loop;

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_service from public.services
      where id = (v_item->>'service_id')::uuid and is_active;
    if not found then raise exception 'Service unavailable'; end if;

    v_values := coalesce(v_item->'values', '{}'::jsonb);
    v_files := coalesce(v_item->'files', '[]'::jsonb);
    if jsonb_typeof(v_values) <> 'object' or jsonb_typeof(v_files) <> 'array' then
      raise exception 'Invalid order item';
    end if;
    if jsonb_array_length(v_files) > 50 then
      raise exception 'Too many documents for one service';
    end if;

    -- Keep only text answers for this service's own fields, and check
    -- that every required field has an answer or a document.
    v_clean := '{}'::jsonb;
    for v_req in select * from public.service_requirements where service_id = v_service.id loop
      if v_req.type in ('short_text', 'long_text', 'date') then
        v_value := nullif(btrim(v_values->>(v_req.id::text)), '');
        if v_value is null then
          if v_req.is_required then
            raise exception 'Missing required field: %', v_req.label_fr;
          end if;
        else
          if length(v_value) > 5000 then
            raise exception 'Answer too long: %', v_req.label_fr;
          end if;
          if v_req.type = 'date' and v_value !~ '^\d{4}-\d{2}-\d{2}$' then
            raise exception 'Invalid date: %', v_req.label_fr;
          end if;
          v_clean := v_clean || jsonb_build_object(v_req.id::text, v_value);
        end if;
      elsif v_req.is_required and not exists (
        select 1 from jsonb_array_elements(v_files) f
        where f->>'requirement_id' = v_req.id::text
      ) then
        raise exception 'Missing required document: %', v_req.label_fr;
      end if;
    end loop;

    insert into public.order_items (order_id, service_id, price_at_order, status, submitted_values)
      values (v_order.id, v_service.id, v_service.price_xaf, 'pending', v_clean)
      returning id into v_item_id;
    v_total := v_total + v_service.price_xaf;

    for v_file in select value from jsonb_array_elements(v_files) loop
      select * into v_req from public.service_requirements
        where id = (v_file->>'requirement_id')::uuid
          and service_id = v_service.id
          and type in ('file_image', 'file_pdf', 'file_multi');
      if not found then raise exception 'Invalid document field'; end if;

      v_path := v_file->>'storage_path';
      if v_path is null or v_path not like v_user::text || '/%' then
        raise exception 'Invalid document path';
      end if;
      if exists (select 1 from public.order_item_files where storage_path = v_path) then
        raise exception 'Document already attached to an order';
      end if;

      select (metadata->>'size')::bigint into v_size
        from storage.objects
        where bucket_id = 'order-source-files' and name = v_path;
      if not found then raise exception 'Uploaded document not found'; end if;
      if coalesce(v_size, 0) > coalesce(v_req.max_size_mb, 5)::bigint * 1024 * 1024 then
        raise exception 'Document too large for: %', v_req.label_fr;
      end if;

      v_formats := array(
        select replace(lower(trim(leading '.' from f)), 'jpeg', 'jpg')
        from unnest(v_req.accepted_formats) f
      );
      if coalesce(cardinality(v_formats), 0) = 0 then
        v_formats := array['pdf', 'jpg', 'png'];
      end if;
      v_ext := replace(lower(substring(v_path from '\.([A-Za-z0-9]+)$')), 'jpeg', 'jpg');
      if v_ext is null or not (v_ext = any(v_formats)) then
        raise exception 'File format not accepted for: %', v_req.label_fr;
      end if;

      insert into public.order_item_files
        (order_item_id, requirement_id, storage_path, file_name, uploaded_by, kind)
        values (
          v_item_id, v_req.id, v_path,
          left(coalesce(nullif(v_file->>'file_name', ''), v_path), 255),
          'user', 'source'
        );
    end loop;
  end loop;

  return jsonb_build_object(
    'id', v_order.id,
    'order_ref', v_order.order_ref,
    'total_xaf', v_total
  );
end;
$$;

revoke all on function public.submit_order(jsonb) from public, anon;
grant execute on function public.submit_order(jsonb) to authenticated;

-- Direct inserts from the browser are no longer allowed; submit_order()
-- is the only way to create an order. Admin deliverable inserts stay.
drop policy if exists "orders owner insert" on public.orders;
drop policy if exists "order_items owner insert" on public.order_items;
drop policy if exists "order_item_files owner insert source" on public.order_item_files;

-- ---------- 5. Public tracking returns status only ----------
create or replace function public.lookup_order_tracking(p_order_ref text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  select jsonb_build_object(
    'order', jsonb_build_object(
      'order_ref', o.order_ref,
      'created_at', o.created_at
    ),
    'items', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', oi.id,
            'status', oi.status,
            'payment_status', oi.payment_status,
            'work_status', oi.work_status,
            'created_at', oi.created_at,
            'service', jsonb_build_object(
              'id', s.id,
              'name_fr', s.name_fr,
              'name_en', s.name_en
            )
          )
          order by oi.created_at
        )
        from public.order_items oi
        join public.services s on s.id = oi.service_id
        where oi.order_id = o.id
      ),
      '[]'::jsonb
    )
  )
  into result
  from public.orders o
  where upper(btrim(o.order_ref)) = upper(btrim(p_order_ref))
  limit 1;

  return result;
end;
$$;

revoke all on function public.lookup_order_tracking(text) from public;
grant execute on function public.lookup_order_tracking(text) to anon, authenticated;
