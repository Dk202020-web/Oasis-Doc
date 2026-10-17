-- ============================================================
-- Agency features (benchmarked on Cameroonian document agencies)
--  1. Linked procedures ("démarches complémentaires"): a service can
--     propose others to add in one click (translation, MINREX…),
--     optionally recommended for given purposes (studies, immigration…).
--  2. "What's included" checklist on services.
--  3. New category "Documents administratifs" and missing services:
--     police certificate, residence / life certificates, loss report,
--     property certificate, official translation at MINREX.
--  4. Special criminal record: applicant profile (foreign resident,
--     born abroad, born in the North-West / South-West).
--  5. submit_order v3: add-on lines are linked to their parent line and
--     reuse the parent's documents (their own fields become optional).
--
-- Requires 0011. Safe to run more than once; never overwrites rows that
-- already exist (admin edits are kept).
-- ============================================================

-- ---------- Schema ----------
create table if not exists public.service_addons (
  service_id uuid not null references public.services(id) on delete cascade,
  addon_service_id uuid not null references public.services(id) on delete cascade,
  sort_order int not null default 0,
  recommended_for text[] not null default '{}',
  primary key (service_id, addon_service_id),
  check (service_id <> addon_service_id)
);

alter table public.service_addons enable row level security;
drop policy if exists "service addons read" on public.service_addons;
create policy "service addons read" on public.service_addons for select using (true);
drop policy if exists "service addons admin" on public.service_addons;
create policy "service addons admin" on public.service_addons
  for all using (public.is_admin()) with check (public.is_admin());

alter table public.services
  add column if not exists included_fr text[],
  add column if not exists included_en text[];

alter table public.order_items
  add column if not exists parent_item_id uuid references public.order_items(id) on delete set null;

-- ---------- submit_order v3 ----------
-- p_items: [{ service_id, quantity, express, addon_of: <index of parent line>,
--             values: {<req id>: text}, files: [...] }]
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

    -- Add-on lines must follow their parent and be an allowed add-on of it.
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
      if v_req.type in ('short_text', 'long_text', 'date', 'number', 'select') then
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

-- ============================================================
-- Catalogue additions (session-only helpers, same as 0011)
-- ============================================================
create or replace function pg_temp.opts(variadic items text[])
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'value', split_part(i, '|', 1),
    'label_fr', split_part(i, '|', 2),
    'label_en', coalesce(nullif(split_part(i, '|', 3), ''), split_part(i, '|', 2))
  ) order by o), '[]'::jsonb)
  from unnest(items) with ordinality as t(i, o)
$$;

create or replace function pg_temp.purposes()
returns jsonb language sql immutable as $$
  select pg_temp.opts(
    'employment|Emploi / recrutement|Employment', 'studies|Études à l’étranger|Studies abroad',
    'immigration|Immigration / visa|Immigration / visa', 'exam|Concours administratif|Civil service exam',
    'marriage|Mariage|Marriage', 'inheritance|Succession|Inheritance', 'personal|Dossier personnel|Personal records',
    'other|Autre|Other'
  )
$$;

create or replace function pg_temp.sec(p_cat text, p_slug text, p_fr text, p_en text, p_sort int, p_desc_fr text default null, p_desc_en text default null)
returns void language plpgsql as $$
declare v_cat uuid;
begin
  select id into v_cat from public.categories where slug = p_cat;
  if v_cat is null then raise exception 'Unknown category %', p_cat; end if;
  insert into public.service_sections (category_id, slug, name_fr, name_en, sort_order, description_fr, description_en, is_active)
  select v_cat, p_slug, p_fr, p_en, p_sort, p_desc_fr, p_desc_en, true
  where not exists (select 1 from public.service_sections where slug = p_slug);
end $$;

create or replace function pg_temp.svc(p_section text, p_slug text, p jsonb)
returns void language plpgsql as $$
declare v_sec uuid;
begin
  select id into v_sec from public.service_sections where slug = p_section;
  if v_sec is null then raise exception 'Unknown section %', p_section; end if;
  if exists (select 1 from public.services where slug = p_slug) then return; end if;
  insert into public.services (
    section_id, slug, name_fr, name_en, description_fr, description_en,
    price_xaf, pricing_mode, official_fees_xaf,
    unit_label_fr, unit_label_en, included_units, unit_price_xaf, unit_official_fees_xaf, max_units,
    processing_days_min, processing_days_max, express_available, express_fee_xaf, express_days_max,
    issuing_authority_fr, issuing_authority_en, requires_original, requires_presence,
    external_fees_note_fr, external_fees_note_en, sort_order, is_featured, is_active
  ) values (
    v_sec, p_slug, p->>'name_fr', p->>'name_en', coalesce(p->>'desc_fr', ''), coalesce(p->>'desc_en', ''),
    coalesce((p->>'price')::numeric, 0), coalesce(p->>'mode', 'fixed'), coalesce((p->>'official')::numeric, 0),
    p->>'unit_fr', p->>'unit_en', coalesce((p->>'included')::int, 1),
    coalesce((p->>'unit_price')::numeric, 0), coalesce((p->>'unit_official')::numeric, 0),
    coalesce((p->>'max_units')::int, 1),
    (p->>'days_min')::int, (p->>'days_max')::int,
    coalesce((p->>'express')::boolean, false), coalesce((p->>'express_fee')::numeric, 0), (p->>'express_days')::int,
    p->>'authority_fr', p->>'authority_en',
    coalesce((p->>'original')::boolean, false), coalesce((p->>'presence')::boolean, false),
    p->>'ext_fr', p->>'ext_en', coalesce((p->>'sort')::int, 0), coalesce((p->>'featured')::boolean, false), true
  );
end $$;

create or replace function pg_temp.req(
  p_service text, p_key text, p_type text, p_fr text, p_en text, p_required boolean, p_sort int,
  p_help_fr text default null, p_help_en text default null, p_options jsonb default null, p_max_mb int default null
) returns void language plpgsql as $$
declare v_svc uuid;
begin
  select id into v_svc from public.services where slug = p_service;
  if v_svc is null then raise exception 'Unknown service %', p_service; end if;
  insert into public.service_requirements
    (service_id, key, type, label_fr, label_en, help_text, help_text_en, is_required, accepted_formats, max_size_mb, options, sort_order)
  values (
    v_svc, p_key, p_type, p_fr, p_en, p_help_fr, p_help_en, p_required,
    case when p_type like 'file_%' then
      case when p_type = 'file_image' then array['jpg', 'jpeg', 'png'] else array['pdf', 'jpg', 'jpeg', 'png'] end
    end,
    case when p_type like 'file_%' then coalesce(p_max_mb, 5) end,
    p_options, p_sort
  )
  on conflict (service_id, key) where key is not null do nothing;
end $$;

create or replace function pg_temp.person(p_service text, p_sort int)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'full_name', 'short_text', 'Nom(s) et prénom(s) de la personne concernée', 'Full name of the person concerned', true, p_sort,
    'Exactement comme sur l’acte de naissance, sans abréviation.', 'Exactly as on the birth certificate, without abbreviations.');
  perform pg_temp.req(p_service, 'birth_date', 'date', 'Date de naissance', 'Date of birth', true, p_sort + 1);
  perform pg_temp.req(p_service, 'birth_place', 'short_text', 'Lieu de naissance', 'Place of birth', true, p_sort + 2);
end $$;

create or replace function pg_temp.id_doc(p_service text, p_sort int, p_required boolean default true)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'id_document', 'file_multi', 'Pièce d’identité (CNI recto-verso ou passeport)', 'ID document (national ID both sides or passport)', p_required, p_sort,
    'Document en cours de validité, lisible en entier.', 'Valid document, fully readable.', null, 5);
end $$;

create or replace function pg_temp.procuration(p_service text, p_sort int, p_required boolean default true)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'power_of_attorney', 'file_pdf', 'Procuration signée', 'Signed power of attorney', p_required, p_sort,
    'Nous permet d’effectuer la démarche en votre nom. Demandez-nous le modèle sur WhatsApp si besoin.',
    'Allows us to act on your behalf. Ask us for the template on WhatsApp if needed.', null, 5);
end $$;

create or replace function pg_temp.addon(p_service text, p_addon text, p_sort int, p_for text[] default '{}')
returns void language plpgsql as $$
declare v_a uuid; v_b uuid;
begin
  select id into v_a from public.services where slug = p_service;
  select id into v_b from public.services where slug = p_addon;
  if v_a is null or v_b is null then return; end if;   -- service removed by an admin: skip
  insert into public.service_addons (service_id, addon_service_id, sort_order, recommended_for)
  values (v_a, v_b, p_sort, p_for)
  on conflict (service_id, addon_service_id) do nothing;
end $$;

create or replace function pg_temp.included(p_service text, p_fr text[], p_en text[])
returns void language plpgsql as $$
begin
  update public.services set included_fr = p_fr, included_en = p_en
  where slug = p_service and included_fr is null;
end $$;

-- ---------- New category: Documents administratifs ----------
insert into public.categories (slug, name_fr, name_en, icon, sort_order, description_fr, description_en, is_active)
values ('administratif', 'Documents administratifs', 'Administrative documents', '🗂️', 3,
  'Certificats de résidence et de vie, déclarations de perte, certificats de propriété et attestations courantes.',
  'Residence and life certificates, loss reports, property certificates and everyday attestations.', true)
on conflict (slug) do update set is_active = true;

-- Category order: equivalences first, then the most requested procedures.
update public.categories set sort_order = s.sort_order
from (values ('equivalence-diplome', 0), ('etat-civil', 1), ('judiciaire', 2), ('administratif', 3),
             ('legalisation', 4), ('identite-voyage', 5), ('traduction', 6)) as s(slug, sort_order)
where public.categories.slug = s.slug;

select pg_temp.sec('administratif', 'adm-residence', 'Résidence, vie & perte', 'Residence, life & loss', 0);
select pg_temp.sec('administratif', 'adm-foncier', 'Foncier', 'Land & property', 1);

select pg_temp.svc('adm-residence', 'certificat-residence', jsonb_build_object(
  'name_fr', 'Certificat de résidence / de domicile', 'name_en', 'Certificate of residence / domicile',
  'desc_fr', 'Atteste votre adresse au Cameroun. Demandé pour la CNI, certains concours, ouvertures de compte et dossiers consulaires.',
  'desc_en', 'Certifies your address in Cameroon. Requested for ID cards, some exams, bank accounts and consular files.',
  'price', 5000, 'official', 1000, 'days_min', 2, 'days_max', 5,
  'authority_fr', 'Chef de quartier, puis commissariat ou sous-préfecture', 'authority_en', 'Neighbourhood chief, then police station or sub-prefecture',
  'sort', 0));
select pg_temp.person('certificat-residence', 0);
select pg_temp.req('certificat-residence', 'address', 'long_text', 'Adresse complète (ville, quartier, repère)', 'Full address (city, neighbourhood, landmark)', true, 3);
select pg_temp.req('certificat-residence', 'since', 'short_text', 'Résident depuis', 'Resident since', false, 4, 'Ex. : 2018', 'E.g. 2018');
select pg_temp.req('certificat-residence', 'purpose', 'select', 'Motif de la demande', 'Reason for the request', true, 5, null, null, pg_temp.purposes());
select pg_temp.req('certificat-residence', 'lease', 'file_multi', 'Contrat de bail ou facture (ENEO / CAMWATER) à votre nom', 'Lease or utility bill (ENEO / CAMWATER) in your name', false, 6);
select pg_temp.id_doc('certificat-residence', 7);

select pg_temp.svc('adm-residence', 'certificat-vie', jsonb_build_object(
  'name_fr', 'Certificat de vie', 'name_en', 'Life certificate',
  'desc_fr', 'Exigé chaque année par les caisses de retraite et organismes de pension, au Cameroun comme à l’étranger.',
  'desc_en', 'Required every year by pension funds, in Cameroon and abroad.',
  'price', 5000, 'official', 1000, 'days_min', 1, 'days_max', 3, 'presence', true,
  'authority_fr', 'Mairie ou commissariat du lieu de résidence', 'authority_en', 'Council or police station of the place of residence',
  'sort', 1));
select pg_temp.person('certificat-vie', 0);
select pg_temp.req('certificat-vie', 'organisation', 'short_text', 'Organisme qui le demande (caisse de retraite…)', 'Requesting organisation (pension fund…)', true, 3);
select pg_temp.req('certificat-vie', 'form', 'file_multi', 'Formulaire de l’organisme (s’il en fournit un)', 'Organisation’s form (if provided)', false, 4);
select pg_temp.id_doc('certificat-vie', 5);

select pg_temp.svc('adm-residence', 'declaration-perte', jsonb_build_object(
  'name_fr', 'Déclaration / attestation de perte', 'name_en', 'Loss report / certificate',
  'desc_fr', 'Indispensable pour remplacer une CNI, un passeport, un diplôme ou un acte perdu. Rédaction et accompagnement au commissariat.',
  'desc_en', 'Needed to replace a lost ID card, passport, diploma or certificate. Drafting and assistance at the police station.',
  'price', 5000, 'official', 1500, 'days_min', 1, 'days_max', 3, 'presence', true,
  'authority_fr', 'Commissariat de police ou brigade de gendarmerie', 'authority_en', 'Police station or gendarmerie',
  'sort', 2));
select pg_temp.person('declaration-perte', 0);
select pg_temp.req('declaration-perte', 'lost_document', 'select', 'Document perdu', 'Lost document', true, 3, null, null,
  pg_temp.opts('cni|Carte nationale d’identité|National ID card', 'passport|Passeport|Passport', 'diploma|Diplôme|Diploma',
               'birth|Acte de naissance|Birth certificate', 'residence|Carte de séjour|Residence card', 'other|Autre|Other'));
select pg_temp.req('declaration-perte', 'circumstances', 'long_text', 'Date, lieu et circonstances de la perte', 'Date, place and circumstances of the loss', true, 4);
select pg_temp.req('declaration-perte', 'document_number', 'short_text', 'Numéro du document perdu (si connu)', 'Lost document number (if known)', false, 5);
select pg_temp.req('declaration-perte', 'copy', 'file_multi', 'Copie du document perdu (si disponible)', 'Copy of the lost document (if available)', false, 6);

select pg_temp.svc('adm-foncier', 'certificat-propriete', jsonb_build_object(
  'name_fr', 'Certificat de propriété (titre foncier)', 'name_en', 'Property certificate (land title)',
  'desc_fr', 'Atteste qui est propriétaire d’un terrain titré et les éventuelles charges. Utile avant un achat, une succession ou un prêt.',
  'desc_en', 'Certifies who owns a titled plot and any encumbrances. Useful before a purchase, inheritance or loan.',
  'price', 40000, 'days_min', 5, 'days_max', 20,
  'authority_fr', 'Conservation foncière du département (MINDCAF)', 'authority_en', 'Departmental land registry (MINDCAF)',
  'ext_fr', 'Droits de la conservation foncière inclus pour un titre ; dossiers complexes sur devis.', 'ext_en', 'Land registry duties included for one title; complex cases on quote.',
  'sort', 0));
select pg_temp.req('certificat-propriete', 'title_number', 'short_text', 'Numéro du titre foncier', 'Land title number', true, 0);
select pg_temp.req('certificat-propriete', 'department', 'short_text', 'Département et localité du terrain', 'Department and locality of the plot', true, 1);
select pg_temp.req('certificat-propriete', 'owner', 'short_text', 'Nom du propriétaire inscrit (si connu)', 'Registered owner’s name (if known)', false, 2);
select pg_temp.req('certificat-propriete', 'purpose', 'select', 'Objet', 'Purpose', true, 3, null, null,
  pg_temp.opts('purchase|Achat|Purchase', 'inheritance|Succession|Inheritance', 'loan|Prêt bancaire|Bank loan', 'verification|Vérification|Verification', 'other|Autre|Other'));
select pg_temp.req('certificat-propriete', 'title_copy', 'file_multi', 'Copie du titre foncier (si disponible)', 'Copy of the land title (if available)', false, 4);
select pg_temp.id_doc('certificat-propriete', 5);

-- ---------- Police certificate (judicial) ----------
select pg_temp.svc('jud-casier', 'certificat-police', jsonb_build_object(
  'name_fr', 'Certificat de police', 'name_en', 'Police certificate',
  'desc_fr', 'Attestation de la police nationale, parfois exigée en complément du casier judiciaire pour l’immigration ou un emploi à l’étranger. Pour les Camerounais résidant au Cameroun ou à l’étranger.',
  'desc_en', 'National police certificate, sometimes required in addition to the criminal record for immigration or a job abroad. For Cameroonians living in Cameroon or abroad.',
  'price', 30000, 'days_min', 5, 'days_max', 15,
  'authority_fr', 'Délégation générale à la Sûreté nationale (DGSN)', 'authority_en', 'General Delegation for National Security (DGSN)',
  'sort', 2));
select pg_temp.person('certificat-police', 0);
select pg_temp.req('certificat-police', 'residence_country', 'select', 'Pays de résidence', 'Country of residence', true, 3, null, null,
  pg_temp.opts('cameroon|Cameroun|Cameroon', 'abroad|Hors du Cameroun|Outside Cameroon'));
select pg_temp.req('certificat-police', 'purpose', 'select', 'Motif de la demande', 'Reason for the request', true, 4, null, null, pg_temp.purposes());
select pg_temp.req('certificat-police', 'birth_certificate', 'file_multi', 'Copie de l’acte de naissance', 'Copy of the birth certificate', true, 5);
select pg_temp.id_doc('certificat-police', 6);
select pg_temp.procuration('certificat-police', 7);

-- ---------- Special criminal record: applicant profile ----------
select pg_temp.req('casier-judiciaire-central', 'applicant_profile', 'select', 'Votre situation', 'Your situation', true, -1,
  'Les personnes nées dans les autres régions du Cameroun commandent l’extrait au tribunal (Bulletin n°3).',
  'People born in the other regions of Cameroon order the extract from the court (Bulletin No. 3).',
  pg_temp.opts('foreign_resident|Étranger résidant au Cameroun|Foreign national living in Cameroon',
               'born_abroad|Camerounais(e) né(e) à l’étranger|Cameroonian born abroad',
               'nw_sw|Né(e) dans le Nord-Ouest ou le Sud-Ouest|Born in the North-West or South-West'));
select pg_temp.req('casier-judiciaire-central', 'residence_permit', 'short_text', 'N° de titre de séjour / carte de résident', 'Residence permit / card number', false, 3,
  'Obligatoire pour les étrangers.', 'Required for foreign nationals.');
select pg_temp.req('casier-judiciaire-central', 'domicile_certificate', 'file_multi', 'Certificat de domicile ou contrat de bail', 'Domicile certificate or lease', false, 10);

update public.services
set name_fr = 'Casier judiciaire spécial (MINJUSTICE)',
    name_en = 'Special criminal record (Ministry of Justice)',
    description_fr = 'Pour les étrangers résidant au Cameroun, les Camerounais nés à l’étranger et les personnes nées dans le Nord-Ouest ou le Sud-Ouest : le bulletin est délivré par le Ministère de la Justice.',
    description_en = 'For foreign nationals living in Cameroon, Cameroonians born abroad and people born in the North-West or South-West: the extract is issued by the Ministry of Justice.'
where slug = 'casier-judiciaire-central'
  and description_fr = 'Pour les Camerounais nés hors du Cameroun et les étrangers : le bulletin est délivré par le service central du casier judiciaire.';

update public.service_requirements r
set help_text = 'Détermine le tribunal compétent. Né(e) dans le Nord-Ouest ou le Sud-Ouest ? Commandez le « Casier judiciaire spécial ».',
    help_text_en = 'Determines the competent court. Born in the North-West or South-West? Order the “Special criminal record”.'
from public.services s
where r.service_id = s.id and s.slug = 'casier-judiciaire-b3' and r.key = 'birth_department'
  and r.help_text = 'Détermine le tribunal ou le centre d’état civil compétent.';

-- ---------- Official translation at MINREX ----------
select pg_temp.svc('tr-officielles', 'traduction-minrex', jsonb_build_object(
  'name_fr', 'Traduction officielle au MINREX', 'name_en', 'Official translation at MINREX',
  'desc_fr', 'Traduction réalisée par le service de traduction du Ministère des Relations Extérieures, exigée par certaines ambassades et administrations étrangères.',
  'desc_en', 'Translation by the Ministry of External Relations’ translation service, required by some embassies and foreign administrations.',
  'price', 30000, 'mode', 'per_unit', 'unit_fr', 'page', 'unit_en', 'page', 'included', 1, 'unit_price', 20000, 'max_units', 50,
  'days_min', 3, 'days_max', 10, 'original', true,
  'authority_fr', 'Ministère des Relations Extérieures — service de traduction', 'authority_en', 'Ministry of External Relations — translation service',
  'sort', 2));
select pg_temp.req('traduction-minrex', 'direction', 'select', 'Sens de traduction', 'Translation direction', true, 0, null, null,
  pg_temp.opts('fr_en|Français → anglais|French → English', 'en_fr|Anglais → français|English → French'));
select pg_temp.req('traduction-minrex', 'destination', 'short_text', 'Pays ou organisme destinataire', 'Destination country or body', true, 1);
select pg_temp.req('traduction-minrex', 'scans', 'file_multi', 'Documents à traduire', 'Documents to translate', true, 2,
  'Le nombre de pages commandé doit correspondre aux pages à traduire.', 'The number of pages ordered must match the pages to translate.', null, 15);
select pg_temp.id_doc('traduction-minrex', 3);

-- ============================================================
-- Linked procedures (what customers usually need next)
-- ============================================================
-- Civil status documents used abroad: translate, then legalise.
select pg_temp.addon('acte-naissance-copie', 'traduction-fr-en', 0, array['studies', 'immigration', 'marriage']);
select pg_temp.addon('acte-naissance-copie', 'legalisation-minrex', 1, array['studies', 'immigration', 'marriage']);
select pg_temp.addon('acte-mariage-copie', 'traduction-fr-en', 0, array['studies', 'immigration']);
select pg_temp.addon('acte-mariage-copie', 'legalisation-minrex', 1, array['studies', 'immigration']);
select pg_temp.addon('acte-deces-copie', 'traduction-fr-en', 0);
select pg_temp.addon('acte-deces-copie', 'legalisation-minrex', 1);
select pg_temp.addon('certificat-celibat', 'traduction-fr-en', 0);
select pg_temp.addon('certificat-celibat', 'legalisation-minrex', 1);
select pg_temp.addon('acte-naissance-duplicata', 'acte-naissance-copie', 0);

-- Judicial documents
select pg_temp.addon('casier-judiciaire-b3', 'traduction-fr-en', 0, array['studies', 'immigration']);
select pg_temp.addon('casier-judiciaire-b3', 'legalisation-minrex', 1, array['studies', 'immigration']);
select pg_temp.addon('casier-judiciaire-b3', 'certificat-police', 2, array['immigration']);
select pg_temp.addon('casier-judiciaire-central', 'traduction-fr-en', 0, array['studies', 'immigration']);
select pg_temp.addon('casier-judiciaire-central', 'legalisation-minrex', 1, array['studies', 'immigration']);
select pg_temp.addon('certificat-police', 'traduction-fr-en', 0, array['immigration']);
select pg_temp.addon('certificat-police', 'legalisation-minrex', 1, array['immigration']);
select pg_temp.addon('certificat-nationalite', 'acte-naissance-copie', 0);
select pg_temp.addon('copie-jugement', 'traduction-fr-en', 0);
select pg_temp.addon('copie-jugement', 'legalisation-minrex', 1);

-- Diplomas: legalise, translate, then MINREX
select pg_temp.addon('legalisation-diplome-secondaire', 'traduction-fr-en', 0);
select pg_temp.addon('legalisation-diplome-secondaire', 'legalisation-minrex', 1);
select pg_temp.addon('legalisation-gce', 'traduction-en-fr', 0);
select pg_temp.addon('legalisation-gce', 'legalisation-minrex', 1);
select pg_temp.addon('legalisation-diplome-superieur', 'legalisation-releves', 0);
select pg_temp.addon('legalisation-diplome-superieur', 'traduction-fr-en', 1);
select pg_temp.addon('legalisation-diplome-superieur', 'legalisation-minrex', 2);
select pg_temp.addon('legalisation-releves', 'traduction-fr-en', 0);
select pg_temp.addon('legalisation-releves', 'legalisation-minrex', 1);
select pg_temp.addon('legalisation-minrex', 'legalisation-ambassade', 0);
select pg_temp.addon('legalisation-minrex', 'traduction-minrex', 1);
select pg_temp.addon('copies-certifiees', 'legalisation-minrex', 0);

-- Identity & travel
select pg_temp.addon('passeport-premiere-demande', 'acte-naissance-copie', 0);
select pg_temp.addon('passeport-premiere-demande', 'casier-judiciaire-b3', 1);
select pg_temp.addon('passeport-renouvellement', 'acte-naissance-copie', 0);
select pg_temp.addon('passeport-perte-vol', 'declaration-perte', 0);
select pg_temp.addon('passeport-perte-vol', 'acte-naissance-copie', 1);
select pg_temp.addon('cni-premiere-demande', 'acte-naissance-copie', 0);
select pg_temp.addon('cni-premiere-demande', 'certificat-nationalite', 1);
select pg_temp.addon('cni-premiere-demande', 'certificat-residence', 2);
select pg_temp.addon('cni-renouvellement', 'acte-naissance-copie', 0);
select pg_temp.addon('cni-renouvellement', 'declaration-perte', 1);
select pg_temp.addon('visa-dossier', 'visa-rendez-vous', 0);
select pg_temp.addon('visa-dossier', 'reservation-vol-visa', 1);
select pg_temp.addon('visa-dossier', 'assurance-voyage', 2);
select pg_temp.addon('visa-dossier', 'attestation-prise-en-charge', 3);
select pg_temp.addon('visa-dossier', 'casier-judiciaire-b3', 4);

-- Equivalences: authentic, legalised and translated documents
select pg_temp.addon('eca-wes-canada', 'releves-officiels-pli-scelle', 0);
select pg_temp.addon('eca-wes-canada', 'legalisation-diplome-superieur', 1);
select pg_temp.addon('eca-autres-organismes', 'releves-officiels-pli-scelle', 0);
select pg_temp.addon('eca-autres-organismes', 'legalisation-diplome-superieur', 1);
select pg_temp.addon('evaluation-comparative-quebec', 'legalisation-diplome-superieur', 0);
select pg_temp.addon('evaluation-comparative-quebec', 'traduction-en-fr', 1);
select pg_temp.addon('enic-naric-france', 'traduction-en-fr', 0);
select pg_temp.addon('enic-naric-france', 'legalisation-diplome-superieur', 1);
select pg_temp.addon('campus-france-etudes', 'legalisation-diplome-superieur', 0);
select pg_temp.addon('campus-france-etudes', 'traduction-en-fr', 1);
select pg_temp.addon('campus-france-etudes', 'attestation-prise-en-charge', 2);
select pg_temp.addon('equivalence-belgique', 'legalisation-diplome-superieur', 0);
select pg_temp.addon('equivalence-belgique', 'legalisation-minrex', 1);
select pg_temp.addon('zab-allemagne', 'traduction-autres-langues', 0);
select pg_temp.addon('uk-enic', 'traduction-fr-en', 0);
select pg_temp.addon('evaluation-usa', 'releves-officiels-pli-scelle', 0);
select pg_temp.addon('evaluation-usa', 'traduction-fr-en', 1);

-- ============================================================
-- "What's included" checklists
-- ============================================================
select pg_temp.included('passeport-premiere-demande',
  array['Vérification complète des pièces par notre équipe', 'Pré-enrôlement PASSCAM et paiement des droits de timbre', 'Rendez-vous d’enrôlement biométrique dans le centre de votre choix', 'Suivi jusqu’à la disponibilité du passeport'],
  array['Full document check by our team', 'PASSCAM pre-enrolment and stamp duty payment', 'Biometric enrolment appointment at the centre of your choice', 'Follow-up until the passport is ready']);
select pg_temp.included('passeport-renouvellement',
  array['Vérification des pièces', 'Pré-enrôlement PASSCAM et paiement des droits', 'Rendez-vous d’enrôlement biométrique', 'Suivi jusqu’à la disponibilité'],
  array['Document check', 'PASSCAM pre-enrolment and fee payment', 'Biometric enrolment appointment', 'Follow-up until ready']);
select pg_temp.included('cni-premiere-demande',
  array['Vérification de l’acte de naissance et du certificat de nationalité', 'Saisie sur le portail DGSN et paiement du timbre', 'Rendez-vous prioritaire pour les empreintes et la photo'],
  array['Check of the birth and nationality certificates', 'DGSN portal entry and stamp payment', 'Priority appointment for fingerprints and photo']);
select pg_temp.included('cni-renouvellement',
  array['Vérification des pièces', 'Saisie sur le portail DGSN et paiement du timbre', 'Rendez-vous prioritaire pour les empreintes et la photo'],
  array['Document check', 'DGSN portal entry and stamp payment', 'Priority appointment for fingerprints and photo']);
select pg_temp.included('casier-judiciaire-b3',
  array['Demande timbrée déposée au greffe du tribunal compétent', 'Frais de timbre et de recherche', 'Retrait du bulletin et scan PDF'],
  array['Stamped request filed at the competent court registry', 'Stamp and search fees', 'Collection of the extract and PDF scan']);
select pg_temp.included('acte-naissance-copie',
  array['Recherche dans le registre du centre d’état civil', 'Copie certifiée conforme signée par l’officier d’état civil', 'Scan PDF dès l’obtention'],
  array['Search in the civil registry', 'Certified copy signed by the registrar', 'PDF scan as soon as obtained']);
select pg_temp.included('legalisation-minrex',
  array['Enregistrement sur la plateforme Legalis', 'Paiement de la vignette d’authentification', 'Dépôt au MINREX et retrait du document légalisé'],
  array['Registration on the Legalis platform', 'Authentication vignette payment', 'Filing at MINREX and collection of the legalised document']);
select pg_temp.included('eca-wes-canada',
  array['Ouverture et paramétrage de votre dossier WES', 'Liste des pièces adaptée à votre établissement', 'Coordination de l’envoi des relevés par l’université', 'Suivi jusqu’au rapport d’évaluation'],
  array['Opening and setting up your WES file', 'Document list tailored to your institution', 'Coordinating transcripts sent by the university', 'Follow-up until the evaluation report']);
select pg_temp.included('enic-naric-france',
  array['Vérification des pièces et des traductions', 'Dépôt en ligne sur la plateforme de France Éducation international', 'Réponses aux demandes de compléments', 'Suivi jusqu’à l’attestation'],
  array['Check of documents and translations', 'Online filing on France Éducation international’s platform', 'Answers to requests for more information', 'Follow-up until the statement']);
select pg_temp.included('visa-dossier',
  array['Liste de pièces personnalisée selon le pays et le type de visa', 'Remplissage des formulaires', 'Relecture de chaque document', 'Préparation à l’entretien'],
  array['Checklist tailored to the country and visa type', 'Form filling', 'Review of every document', 'Interview preparation']);
select pg_temp.included('traduction-fr-en',
  array['Traduction par traducteur agréé', 'Cachet et signature sur chaque page', 'Scan PDF et original papier'],
  array['Translation by an approved translator', 'Stamp and signature on every page', 'PDF scan and paper original']);
select pg_temp.included('traduction-en-fr',
  array['Traduction par traducteur agréé', 'Cachet et signature sur chaque page', 'Scan PDF et original papier'],
  array['Translation by an approved translator', 'Stamp and signature on every page', 'PDF scan and paper original']);
