-- ============================================================
-- Pricing engine and richer catalogue model
--
-- Price of one order line (computed server-side only):
--   service fee (services.price_xaf)
-- + official fees (stamps, vignettes, administrative duties)
-- + extra units beyond the included ones × (unit fee + unit official fee)
-- + express surcharge (optional)
-- Services in "quote" mode are ordered at 0 and priced by an admin.
-- Each order also carries one delivery mode with its own fee.
--
-- Requires 0008 and 0009. Safe to run more than once.
-- ============================================================

-- ---------- Categories & sections ----------
alter table public.categories
  add column if not exists description_fr text,
  add column if not exists description_en text;

alter table public.service_sections
  add column if not exists slug text,
  add column if not exists description_fr text,
  add column if not exists description_en text,
  add column if not exists is_active boolean not null default true;

create unique index if not exists service_sections_slug_idx
  on public.service_sections (slug) where slug is not null;

drop policy if exists "sections public read" on public.service_sections;
create policy "sections public read" on public.service_sections
  for select using (is_active or public.is_admin());

-- ---------- Services ----------
alter table public.services
  add column if not exists slug text,
  add column if not exists pricing_mode text not null default 'fixed',
  add column if not exists official_fees_xaf numeric not null default 0,
  add column if not exists unit_label_fr text,
  add column if not exists unit_label_en text,
  add column if not exists included_units int not null default 1,
  add column if not exists unit_price_xaf numeric not null default 0,
  add column if not exists unit_official_fees_xaf numeric not null default 0,
  add column if not exists max_units int not null default 1,
  add column if not exists processing_days_min int,
  add column if not exists processing_days_max int,
  add column if not exists express_available boolean not null default false,
  add column if not exists express_fee_xaf numeric not null default 0,
  add column if not exists express_days_max int,
  add column if not exists issuing_authority_fr text,
  add column if not exists issuing_authority_en text,
  add column if not exists requires_original boolean not null default false,
  add column if not exists requires_presence boolean not null default false,
  add column if not exists external_fees_note_fr text,
  add column if not exists external_fees_note_en text,
  add column if not exists sort_order int not null default 0,
  add column if not exists is_featured boolean not null default false;

create unique index if not exists services_slug_idx
  on public.services (slug) where slug is not null;

alter table public.services drop constraint if exists services_pricing_check;
alter table public.services add constraint services_pricing_check check (
  pricing_mode in ('fixed', 'per_unit', 'quote')
  and price_xaf >= 0 and official_fees_xaf >= 0
  and unit_price_xaf >= 0 and unit_official_fees_xaf >= 0
  and express_fee_xaf >= 0
  and included_units >= 1 and max_units >= included_units
  and (processing_days_min is null or processing_days_min >= 0)
  and (processing_days_max is null or processing_days_max >= coalesce(processing_days_min, 0))
);

-- ---------- Requirement fields ----------
alter table public.service_requirements
  add column if not exists key text,
  add column if not exists help_text_en text,
  add column if not exists options jsonb;

create unique index if not exists service_requirements_key_idx
  on public.service_requirements (service_id, key) where key is not null;

alter table public.service_requirements drop constraint if exists service_requirements_type_check;
alter table public.service_requirements add constraint service_requirements_type_check
  check (type in ('short_text', 'long_text', 'date', 'number', 'select', 'institution', 'file_image', 'file_pdf', 'file_multi'));

-- ---------- Delivery modes ----------
create table if not exists public.delivery_options (
  code text primary key,
  label_fr text not null,
  label_en text not null,
  description_fr text,
  description_en text,
  fee_xaf numeric not null default 0 check (fee_xaf >= 0),
  requires_address boolean not null default false,
  is_quote boolean not null default false,
  active boolean not null default true,
  sort_order int not null default 0
);

alter table public.delivery_options enable row level security;
drop policy if exists "delivery options read" on public.delivery_options;
create policy "delivery options read" on public.delivery_options
  for select using (active or public.is_admin());
drop policy if exists "delivery options admin" on public.delivery_options;
create policy "delivery options admin" on public.delivery_options
  for all using (public.is_admin()) with check (public.is_admin());

insert into public.delivery_options
  (code, label_fr, label_en, description_fr, description_en, fee_xaf, requires_address, is_quote, sort_order)
values
  ('pickup', 'Retrait à notre agence', 'Pick-up at our office',
   'Vous récupérez vos documents originaux à l’agence sur rendez-vous.', 'Collect your original documents at our office by appointment.',
   0, false, false, 0),
  ('digital', 'Version numérique uniquement', 'Digital copy only',
   'Scan PDF envoyé par email / WhatsApp. Adapté aux services sans original physique (conseil, dossiers de visa, évaluations).', 'PDF scan sent by email / WhatsApp. For services without a physical original (advice, visa files, evaluations).',
   0, false, false, 1),
  ('city', 'Livraison à domicile (Yaoundé, Douala)', 'Home delivery (Yaoundé, Douala)',
   'Remise en main propre à l’adresse indiquée.', 'Hand delivery to the address you provide.',
   2500, true, false, 2),
  ('national', 'Expédition vers une autre ville du Cameroun', 'Shipping to another city in Cameroon',
   'Envoi par agence de voyage ou courrier express, à retirer à l’agence d’arrivée.', 'Sent by bus agency or express courier, collected at the arrival agency.',
   5000, true, false, 3),
  ('international', 'Envoi international (DHL / EMS)', 'International shipping (DHL / EMS)',
   'Tarif selon le pays de destination, communiqué avant expédition.', 'Price depends on the destination country, confirmed before shipping.',
   0, true, true, 4)
on conflict (code) do nothing;

-- ---------- Orders & order lines ----------
alter table public.orders
  add column if not exists delivery_option text references public.delivery_options(code),
  add column if not exists delivery_fee_xaf numeric not null default 0 check (delivery_fee_xaf >= 0),
  add column if not exists delivery_address text,
  add column if not exists delivery_needs_quote boolean not null default false;

alter table public.order_items
  add column if not exists quantity int not null default 1 check (quantity >= 1),
  add column if not exists is_express boolean not null default false,
  add column if not exists price_breakdown jsonb not null default '[]'::jsonb,
  add column if not exists needs_quote boolean not null default false,
  add column if not exists quoted_at timestamptz;

alter table public.order_items drop constraint if exists order_items_price_check;
alter table public.order_items add constraint order_items_price_check check (price_at_order >= 0);

-- ---------- Price of one line ----------
create or replace function public.price_service_line(p_service public.services, p_quantity int, p_express boolean)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_qty int := 1;
  v_extra int;
  v_express boolean := coalesce(p_express, false) and p_service.express_available;
  v_lines jsonb := '[]'::jsonb;
  v_total numeric := 0;
begin
  if p_service.pricing_mode = 'quote' then
    return jsonb_build_object('total', 0, 'quantity', 1, 'express', false, 'needs_quote', true,
      'lines', jsonb_build_array(jsonb_build_object(
        'key', 'quote', 'label_fr', 'Tarif sur devis', 'label_en', 'Price on quote', 'amount', 0)));
  end if;

  if p_service.pricing_mode = 'per_unit' then
    v_qty := greatest(1, least(coalesce(p_quantity, p_service.included_units), p_service.max_units));
  end if;
  v_extra := greatest(v_qty - p_service.included_units, 0);

  v_lines := v_lines || jsonb_build_object('key', 'service', 'label_fr', 'Frais de service', 'label_en', 'Service fee', 'amount', p_service.price_xaf);
  v_total := v_total + p_service.price_xaf;

  if p_service.official_fees_xaf > 0 then
    v_lines := v_lines || jsonb_build_object('key', 'official', 'label_fr', 'Frais officiels (timbres, droits)', 'label_en', 'Official fees (stamps, duties)', 'amount', p_service.official_fees_xaf);
    v_total := v_total + p_service.official_fees_xaf;
  end if;

  if v_extra > 0 and (p_service.unit_price_xaf + p_service.unit_official_fees_xaf) > 0 then
    v_lines := v_lines || jsonb_build_object('key', 'units',
      'label_fr', v_extra || ' × ' || coalesce(p_service.unit_label_fr, 'unité') || ' supplémentaire',
      'label_en', v_extra || ' × additional ' || coalesce(p_service.unit_label_en, 'unit'),
      'amount', v_extra * (p_service.unit_price_xaf + p_service.unit_official_fees_xaf));
    v_total := v_total + v_extra * (p_service.unit_price_xaf + p_service.unit_official_fees_xaf);
  end if;

  if v_express and p_service.express_fee_xaf > 0 then
    v_lines := v_lines || jsonb_build_object('key', 'express', 'label_fr', 'Traitement express', 'label_en', 'Express processing', 'amount', p_service.express_fee_xaf);
    v_total := v_total + p_service.express_fee_xaf;
  end if;

  return jsonb_build_object('total', v_total, 'quantity', v_qty, 'express', v_express, 'needs_quote', false, 'lines', v_lines);
end;
$$;

-- ---------- submit_order v2 ----------
-- p_items:    [{ service_id, quantity, express, values: {<req id>: text}, files: [...] }]
-- p_delivery: { option: <delivery code>, address: text }
drop function if exists public.submit_order(jsonb);

create or replace function public.submit_order(p_items jsonb, p_delivery jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_order public.orders;
  v_ref text;
  v_delivery public.delivery_options;
  v_address text := nullif(btrim(coalesce(p_delivery->>'address', '')), '');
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
  v_price jsonb;
  v_item_id uuid;
  v_items_total numeric := 0;
  v_has_quote boolean := false;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Une commande doit contenir entre 1 et 20 services';
  end if;

  select * into v_delivery from public.delivery_options
    where code = coalesce(nullif(p_delivery->>'option', ''), 'pickup') and active;
  if not found then raise exception 'Mode de livraison indisponible'; end if;
  if v_delivery.requires_address and (v_address is null or length(v_address) < 8) then
    raise exception 'Adresse de livraison requise pour ce mode de livraison';
  end if;
  if v_address is not null and length(v_address) > 500 then
    raise exception 'Adresse de livraison trop longue';
  end if;

  for attempt in 1..5 loop
    v_ref := 'OD-' || to_char(now(), 'YYMMDD') || '-'
      || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    begin
      insert into public.orders (user_id, order_ref, delivery_option, delivery_fee_xaf, delivery_address, delivery_needs_quote)
        values (v_user, v_ref, v_delivery.code, v_delivery.fee_xaf,
                case when v_delivery.requires_address then v_address end, v_delivery.is_quote)
        returning * into v_order;
      exit;
    exception when unique_violation then
      if attempt = 5 then raise; end if;
    end;
  end loop;

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_service from public.services
      where id = (v_item->>'service_id')::uuid and is_active;
    if not found then raise exception 'Service indisponible'; end if;

    v_values := coalesce(v_item->'values', '{}'::jsonb);
    v_files := coalesce(v_item->'files', '[]'::jsonb);
    if jsonb_typeof(v_values) <> 'object' or jsonb_typeof(v_files) <> 'array' then
      raise exception 'Invalid order item';
    end if;
    if jsonb_array_length(v_files) > 50 then
      raise exception 'Trop de documents pour un même service';
    end if;

    v_clean := '{}'::jsonb;
    for v_req in select * from public.service_requirements where service_id = v_service.id loop
      if v_req.type in ('short_text', 'long_text', 'date', 'number', 'select') then
        v_value := nullif(btrim(v_values->>(v_req.id::text)), '');
        if v_value is null then
          if v_req.is_required then
            raise exception 'Champ obligatoire manquant : %', v_req.label_fr;
          end if;
        else
          if length(v_value) > 5000 then
            raise exception 'Réponse trop longue : %', v_req.label_fr;
          end if;
          if v_req.type = 'date' and v_value !~ '^\d{4}-\d{2}-\d{2}$' then
            raise exception 'Date invalide : %', v_req.label_fr;
          end if;
          if v_req.type = 'number' and v_value !~ '^\d{1,6}$' then
            raise exception 'Nombre invalide : %', v_req.label_fr;
          end if;
          if v_req.type = 'select' and not exists (
            select 1 from jsonb_array_elements(coalesce(v_req.options, '[]'::jsonb)) o
            where o->>'value' = v_value
          ) then
            raise exception 'Choix invalide : %', v_req.label_fr;
          end if;
          v_clean := v_clean || jsonb_build_object(v_req.id::text, v_value);
        end if;
      elsif v_req.is_required and not exists (
        select 1 from jsonb_array_elements(v_files) f
        where f->>'requirement_id' = v_req.id::text
      ) then
        raise exception 'Document obligatoire manquant : %', v_req.label_fr;
      end if;
    end loop;

    v_price := public.price_service_line(
      v_service,
      case when v_item->>'quantity' ~ '^\d{1,4}$' then (v_item->>'quantity')::int end,
      coalesce((v_item->>'express')::boolean, false)
    );
    v_has_quote := v_has_quote or (v_price->>'needs_quote')::boolean;

    insert into public.order_items
      (order_id, service_id, price_at_order, status, submitted_values, quantity, is_express, price_breakdown, needs_quote)
      values (v_order.id, v_service.id, (v_price->>'total')::numeric, 'pending', v_clean,
              (v_price->>'quantity')::int, (v_price->>'express')::boolean, v_price->'lines',
              (v_price->>'needs_quote')::boolean)
      returning id into v_item_id;
    v_items_total := v_items_total + (v_price->>'total')::numeric;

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
        raise exception 'Fichier trop volumineux : %', v_req.label_fr;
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
        raise exception 'Format de fichier non accepté : %', v_req.label_fr;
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
    'items_total_xaf', v_items_total,
    'delivery_fee_xaf', v_order.delivery_fee_xaf,
    'total_xaf', v_items_total + v_order.delivery_fee_xaf,
    'has_quote_items', v_has_quote,
    'delivery_needs_quote', v_order.delivery_needs_quote
  );
end;
$$;

revoke all on function public.submit_order(jsonb, jsonb) from public, anon;
grant execute on function public.submit_order(jsonb, jsonb) to authenticated;

-- ---------- Admin counters v2 ----------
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
    'needs_quote', count(*) filter (where needs_quote and status <> 'rejected'),
    'express_open', count(*) filter (where is_express and status in ('paid', 'in_progress')),
    'month_requests', count(*) filter (where created_at >= date_trunc('month', now())),
    'month_revenue_xaf', coalesce(sum(price_at_order) filter (
      where created_at >= date_trunc('month', now())
        and status in ('paid', 'in_progress', 'validated', 'completed', 'available')), 0),
    'diploma_quotes', (select count(*) from public.credential_price_quotes)
  )
  into result
  from public.order_items;

  return result;
end;
$$;

revoke all on function public.admin_request_counts() from public, anon;
grant execute on function public.admin_request_counts() to authenticated;
