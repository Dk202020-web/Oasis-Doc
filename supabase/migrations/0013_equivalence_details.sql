-- ============================================================
-- Diploma equivalence details restored in the catalogue forms
--
-- The first equivalence form (0004–0006) asked for the institution,
-- credential type, academic system and institution status, and priced
-- them. Catalogue v2 replaced it with per-destination services; this
-- migration brings those details back on every evaluation service:
--   * new field type "institution": searchable list of Cameroonian
--     universities and their faculties/schools (credential_institutions),
--     with "not listed" free text;
--   * choice options may carry a surcharge (surcharge_xaf). Options that
--     share a surcharge_group are charged once (highest amount) — the
--     same rule as the former "specialized_pathway" exclusive group;
--   * submit_order v4 adds those surcharges server-side.
--
-- Requires 0012. Safe to run more than once.
-- ============================================================

alter table public.service_requirements drop constraint if exists service_requirements_type_check;
alter table public.service_requirements add constraint service_requirements_type_check
  check (type in ('short_text', 'long_text', 'date', 'number', 'select', 'institution', 'file_image', 'file_pdf', 'file_multi'));

-- ---------- Surcharges from chosen options ----------
-- Returns { total, lines[] } for the select answers of one order line.
create or replace function public.option_surcharges(p_service_id uuid, p_values jsonb)
returns jsonb
language sql
stable
set search_path = public
as $$
  with chosen as (
    select
      coalesce(o->>'surcharge_group', r.id::text) as grp,
      (o->>'surcharge_xaf')::numeric as amount,
      o->>'label_fr' as label_fr,
      coalesce(o->>'label_en', o->>'label_fr') as label_en
    from public.service_requirements r
    cross join lateral jsonb_array_elements(coalesce(r.options, '[]'::jsonb)) o
    where r.service_id = p_service_id
      and r.type = 'select'
      and o->>'value' = p_values->>(r.id::text)
      and coalesce(o->>'surcharge_xaf', '') ~ '^\d+(\.\d+)?$'
      and (o->>'surcharge_xaf')::numeric > 0
  ),
  best as (
    select distinct on (grp) grp, amount, label_fr, label_en
    from chosen
    order by grp, amount desc
  )
  select jsonb_build_object(
    'total', coalesce(sum(amount), 0),
    'lines', coalesce(jsonb_agg(jsonb_build_object(
      'key', 'option',
      'label_fr', 'Supplément : ' || label_fr,
      'label_en', 'Surcharge: ' || label_en,
      'amount', amount) order by amount desc), '[]'::jsonb)
  )
  from best
$$;

-- ---------- submit_order v4 (0012 + institution field + option surcharges) ----------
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
  v_index int := 0;
  v_item_ids uuid[] := array[]::uuid[];
  v_parent_index int;
  v_parent_id uuid;
  v_parent_service uuid;
  v_is_addon boolean;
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
  v_surcharge jsonb;
  v_item_id uuid;
  v_items_total numeric := 0;
  v_has_quote boolean := false;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'Une commande doit contenir entre 1 et 30 services';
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

    v_parent_id := null;
    v_is_addon := false;
    if v_item ? 'addon_of' and v_item->>'addon_of' is not null then
      if v_item->>'addon_of' !~ '^\d{1,2}$' then raise exception 'Invalid add-on reference'; end if;
      v_parent_index := (v_item->>'addon_of')::int;
      if v_parent_index >= v_index then raise exception 'Invalid add-on reference'; end if;
      v_parent_id := v_item_ids[v_parent_index + 1];
      select service_id into v_parent_service from public.order_items where id = v_parent_id;
      if not exists (
        select 1 from public.service_addons
        where service_id = v_parent_service and addon_service_id = v_service.id
      ) then
        raise exception 'Démarche complémentaire non proposée pour ce service';
      end if;
      v_is_addon := true;
    end if;

    v_values := coalesce(v_item->'values', '{}'::jsonb);
    v_files := coalesce(v_item->'files', '[]'::jsonb);
    if jsonb_typeof(v_values) <> 'object' or jsonb_typeof(v_files) <> 'array' then
      raise exception 'Invalid order item';
    end if;
    if jsonb_array_length(v_files) > 50 then
      raise exception 'Trop de documents pour un même service';
    end if;

    -- Checked in form order so the error names the first problem the
    -- customer sees on the page.
    v_clean := '{}'::jsonb;
    for v_req in select * from public.service_requirements where service_id = v_service.id order by sort_order, label_fr loop
      if v_req.type in ('short_text', 'long_text', 'date', 'number', 'select', 'institution') then
        v_value := nullif(btrim(v_values->>(v_req.id::text)), '');
        if v_value is null then
          if v_req.is_required and not v_is_addon then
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
          if v_req.type = 'institution' and length(v_value) > 300 then
            raise exception 'Établissement trop long : %', v_req.label_fr;
          end if;
          if v_req.type = 'select' and not exists (
            select 1 from jsonb_array_elements(coalesce(v_req.options, '[]'::jsonb)) o
            where o->>'value' = v_value
          ) then
            raise exception 'Choix invalide : %', v_req.label_fr;
          end if;
          v_clean := v_clean || jsonb_build_object(v_req.id::text, v_value);
        end if;
      elsif v_req.is_required and not v_is_addon and not exists (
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
    -- Surcharges attached to the chosen options (credential type, academic
    -- system, institution status…). Not applied to "on quote" services.
    if not (v_price->>'needs_quote')::boolean then
      v_surcharge := public.option_surcharges(v_service.id, v_clean);
      if (v_surcharge->>'total')::numeric > 0 then
        v_price := jsonb_set(
          jsonb_set(v_price, '{total}', to_jsonb((v_price->>'total')::numeric + (v_surcharge->>'total')::numeric)),
          '{lines}', (v_price->'lines') || (v_surcharge->'lines'));
      end if;
    end if;
    v_has_quote := v_has_quote or (v_price->>'needs_quote')::boolean;

    insert into public.order_items
      (order_id, service_id, price_at_order, status, submitted_values, quantity, is_express, price_breakdown, needs_quote, parent_item_id)
      values (v_order.id, v_service.id, (v_price->>'total')::numeric, 'pending', v_clean,
              (v_price->>'quantity')::int, (v_price->>'express')::boolean, v_price->'lines',
              (v_price->>'needs_quote')::boolean, v_parent_id)
      returning id into v_item_id;
    v_item_ids := array_append(v_item_ids, v_item_id);
    v_items_total := v_items_total + (v_price->>'total')::numeric;
    v_index := v_index + 1;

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

-- ---------- More institutions in the reference list ----------
-- Faculties / schools commonly found on diplomas, and approved private
-- institutions. Status stays "unverified": presence in the list is not a
-- recognition claim.
insert into public.credential_institutions (country_code, parent_id, name_fr, name_en, institution_type, recognition_status, sort_order)
select 'CM', parent.id, c.name_fr, c.name_en, c.kind, 'unverified', c.sort_order
from (values
  ('University of Yaounde I', 'École nationale supérieure polytechnique de Yaoundé (ENSP)', 'National Advanced School of Engineering Yaoundé (ENSP)', 'school', 31),
  ('University of Yaounde I', 'Faculté de médecine et des sciences biomédicales (FMSB)', 'Faculty of Medicine and Biomedical Sciences (FMSB)', 'faculty', 32),
  ('University of Yaounde I', 'Faculté des sciences', 'Faculty of Science', 'faculty', 33),
  ('University of Yaounde II', 'Institut des relations internationales du Cameroun (IRIC)', 'International Relations Institute of Cameroon (IRIC)', 'school', 34),
  ('University of Yaounde II', 'École supérieure des sciences et techniques de l’information et de la communication (ESSTIC)', 'Advanced School of Mass Communication (ESSTIC)', 'school', 35),
  ('University of Yaounde II', 'Faculté des sciences juridiques et politiques', 'Faculty of Law and Political Science', 'faculty', 36),
  ('University of Douala', 'École supérieure des sciences économiques et commerciales (ESSEC)', 'Advanced School of Economics and Commerce (ESSEC)', 'school', 37),
  ('University of Douala', 'Faculté de médecine et des sciences pharmaceutiques', 'Faculty of Medicine and Pharmaceutical Sciences', 'faculty', 38),
  ('University of Buea', 'Faculty of Health Sciences', 'Faculty of Health Sciences', 'faculty', 39),
  ('University of Ngaoundéré', 'École nationale supérieure des sciences agro-industrielles (ENSAI)', 'National School of Agro-Industrial Sciences (ENSAI)', 'school', 40)
) c(parent_name, name_fr, name_en, kind, sort_order)
join public.credential_institutions parent on parent.name_en = c.parent_name and parent.parent_id is null
where not exists (
  select 1 from public.credential_institutions existing
  where existing.parent_id = parent.id and existing.name_en = c.name_en
);

insert into public.credential_institutions (country_code, name_fr, name_en, institution_type, recognition_status, sort_order)
select 'CM', p.name_fr, p.name_en, 'private_institution', 'unverified', p.sort_order
from (values
  ('Université catholique d’Afrique centrale (UCAC)', 'Catholic University of Central Africa (UCAC)', 200),
  ('Université protestante d’Afrique centrale (UPAC)', 'Protestant University of Central Africa (UPAC)', 210),
  ('Université des Montagnes', 'Université des Montagnes', 220),
  ('Catholic University Institute of Buea (CUIB)', 'Catholic University Institute of Buea (CUIB)', 230),
  ('ICT University', 'ICT University', 240),
  ('Institut universitaire de la Côte (IUC)', 'Institut Universitaire de la Côte (IUC)', 250)
) p(name_fr, name_en, sort_order)
where not exists (select 1 from public.credential_institutions existing where existing.name_en = p.name_en and existing.parent_id is null);

insert into public.credential_institution_aliases (institution_id, alias)
select i.id, a.alias
from public.credential_institutions i
join (values
  ('National Advanced School of Engineering Yaoundé (ENSP)', 'Polytechnique Yaoundé'),
  ('National Advanced School of Engineering Yaoundé (ENSP)', 'ENSP'),
  ('Faculty of Medicine and Biomedical Sciences (FMSB)', 'FMSB'),
  ('International Relations Institute of Cameroon (IRIC)', 'IRIC'),
  ('Advanced School of Mass Communication (ESSTIC)', 'ESSTIC'),
  ('Advanced School of Economics and Commerce (ESSEC)', 'ESSEC Douala'),
  ('National School of Agro-Industrial Sciences (ENSAI)', 'ENSAI'),
  ('Catholic University of Central Africa (UCAC)', 'UCAC'),
  ('Protestant University of Central Africa (UPAC)', 'UPAC'),
  ('Catholic University Institute of Buea (CUIB)', 'CUIB'),
  ('Institut Universitaire de la Côte (IUC)', 'IUC')
) a(name_en, alias) on a.name_en = i.name_en
on conflict do nothing;

-- ---------- Equivalence fields on every evaluation service ----------
create or replace function pg_temp.opt(p_value text, p_fr text, p_en text, p_surcharge numeric default 0, p_group text default null)
returns jsonb language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'value', p_value, 'label_fr', p_fr, 'label_en', p_en,
    'surcharge_xaf', case when p_surcharge > 0 then p_surcharge end,
    'surcharge_group', p_group))
$$;

create or replace function pg_temp.eq_req(
  p_service text, p_key text, p_type text, p_fr text, p_en text, p_required boolean, p_sort int,
  p_help_fr text default null, p_help_en text default null, p_options jsonb default null
) returns void language plpgsql as $$
declare v_svc uuid;
begin
  select id into v_svc from public.services where slug = p_service;
  if v_svc is null then return; end if;
  insert into public.service_requirements
    (service_id, key, type, label_fr, label_en, help_text, help_text_en, is_required, options, sort_order)
  values (v_svc, p_key, p_type, p_fr, p_en, p_help_fr, p_help_en, p_required, p_options, p_sort)
  on conflict (service_id, key) where key is not null do nothing;
end $$;

create or replace function pg_temp.equivalence_details(p_service text)
returns void language plpgsql as $$
begin
  perform pg_temp.eq_req(p_service, 'source_country', 'select', 'Pays d’obtention du diplôme', 'Country where the diploma was obtained', true, 3, null, null,
    jsonb_build_array(
      pg_temp.opt('CM', 'Cameroun', 'Cameroon'),
      pg_temp.opt('africa', 'Autre pays d’Afrique', 'Another African country'),
      pg_temp.opt('other', 'Autre pays', 'Another country')));
  perform pg_temp.eq_req(p_service, 'institution', 'institution', 'Université / établissement', 'University / institution', true, 4,
    'Choisissez l’établissement puis, si besoin, la faculté ou l’école. Introuvable ? Saisissez-le librement.',
    'Choose the institution then, if needed, the faculty or school. Not listed? Type it in.');
  perform pg_temp.eq_req(p_service, 'institution_status', 'select', 'Statut de l’établissement', 'Institution status', true, 5,
    'Un établissement fermé, renommé, étranger ou difficile à identifier demande une vérification supplémentaire.',
    'A closed, renamed, foreign or hard-to-identify institution requires extra verification.',
    jsonb_build_array(
      pg_temp.opt('public', 'Université d’État ou établissement public', 'State university or public institution'),
      pg_temp.opt('private_approved', 'Établissement privé agréé', 'Approved private institution'),
      pg_temp.opt('needs_verification', 'Établissement à vérifier (fermé, renommé, non listé…)', 'Institution to verify (closed, renamed, not listed…)', 12000)));
  perform pg_temp.eq_req(p_service, 'credential_type', 'select', 'Type de diplôme', 'Credential type', true, 6, null, null,
    jsonb_build_array(
      pg_temp.opt('general', 'Diplôme général', 'General credential'),
      pg_temp.opt('professional', 'Diplôme professionnel / technique', 'Professional / technical credential', 10000, 'specialized'),
      pg_temp.opt('engineering', 'Diplôme d’ingénieur', 'Engineering credential', 25000, 'specialized'),
      pg_temp.opt('medical', 'Diplôme médical / santé', 'Medical / health credential', 35000, 'specialized'),
      pg_temp.opt('doctoral', 'Doctorat / diplôme spécialisé', 'Doctoral / specialised credential', 20000, 'specialized')));
  perform pg_temp.eq_req(p_service, 'academic_system', 'select', 'Système académique', 'Academic system', true, 7,
    'LMD : Licence-Master-Doctorat (depuis 2007). Ancien système : DEUG, Licence, Maîtrise, DEA…',
    'LMD: Bachelor-Master-Doctorate (since 2007). Former system: DEUG, Licence, Maîtrise, DEA…',
    jsonb_build_array(
      pg_temp.opt('lmd', 'LMD', 'LMD'),
      pg_temp.opt('former_system', 'Ancien système universitaire', 'Former university system', 10000),
      pg_temp.opt('professional', 'Professionnel / technique (BTS, HND…)', 'Professional / technical (BTS, HND…)', 8000),
      pg_temp.opt('engineering', 'Ingénierie', 'Engineering', 15000, 'specialized'),
      pg_temp.opt('medical', 'Médical / santé', 'Medical / health', 15000, 'specialized'),
      pg_temp.opt('anglophone', 'Système anglophone (Bachelor, Master)', 'English-speaking system (Bachelor, Master)'),
      pg_temp.opt('unknown', 'Je ne sais pas', 'I don’t know')));

  -- Form order: identity, goal, credential details, then documents.
  update public.service_requirements r
  set sort_order = o.pos
  from public.services s,
       (values ('full_name', 0), ('birth_date', 1), ('purpose', 2), ('body', 2), ('profession', 2), ('evaluation_type', 2),
               ('province', 2), ('source_country', 3), ('institution', 4), ('institution_status', 5), ('credential_type', 6),
               ('academic_system', 7), ('diplomas_list', 8), ('reference', 9), ('diplomas', 10), ('transcripts', 11),
               ('translations', 12), ('passport', 13), ('name_change', 14), ('notes', 15)) as o(key, pos)
  where r.service_id = s.id and s.slug = p_service and r.key = o.key;
end $$;

select pg_temp.equivalence_details(slug)
from (values ('eca-wes-canada'), ('eca-autres-organismes'), ('evaluation-comparative-quebec'),
             ('reconnaissance-professionnelle-canada'), ('enic-naric-france'), ('equivalence-belgique'),
             ('zab-allemagne'), ('uk-enic'), ('evaluation-usa')) as t(slug);

-- The diploma list now complements the structured fields.
update public.service_requirements r
set label_fr = 'Diplômes à évaluer (intitulé, années, mention)',
    label_en = 'Diplomas to evaluate (title, years, honours)',
    help_text = 'Une ligne par diplôme : intitulé exact, années d’études, année d’obtention, mention.',
    help_text_en = 'One line per diploma: exact title, years of study, year awarded, honours.'
from public.services s
where r.service_id = s.id and r.key = 'diplomas_list'
  and r.help_text = 'Une ligne par diplôme : intitulé, établissement, ville, années d’études, année d’obtention.';

-- Same searchable institution field where a single institution is asked.
update public.service_requirements r
set type = 'institution'
from public.services s
where r.service_id = s.id and r.key = 'institution' and r.type = 'short_text'
  and s.slug in ('releves-officiels-pli-scelle');
