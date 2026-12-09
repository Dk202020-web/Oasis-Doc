-- ============================================================
-- Agency tariffs for equivalences of Cameroonian diplomas
-- (source: "Tarifs des équivalences — Oasis Immigration")
--
-- The agency prices an equivalence by the institution that issued the
-- diploma, with three shapes of tariff:
--   * one all-in price ("Équivalence complète / Traitement / Envoi");
--   * a price per document (Douala, Dschang, Ebolowa, Bertoua) on top of a
--     fixed fee;
--   * an all-in price plus a separate commission (ENSAI, Maroua).
-- So this migration:
--   * adds services.commission_xaf and bills it as its own line
--     ("Commission") in price_service_line();
--   * adds two sections to the "Équivalences" category and one service per
--     institution, priced exactly as in the tariff sheet;
--   * adds the BTS diploma retrieval / issuing services and an optional
--     shipping add-on (5 000 FCFA).
--
-- Requires 0015. Safe to run more than once: services that already exist
-- (and any price edited in Admin → Services & tarifs) are never overwritten.
-- ============================================================

-- ---------- Schema: commission ----------
alter table public.services
  add column if not exists commission_xaf numeric not null default 0;

alter table public.services drop constraint if exists services_pricing_check;
alter table public.services add constraint services_pricing_check check (
  pricing_mode in ('fixed', 'per_unit', 'quote')
  and price_xaf >= 0 and official_fees_xaf >= 0 and commission_xaf >= 0
  and unit_price_xaf >= 0 and unit_official_fees_xaf >= 0
  and express_fee_xaf >= 0
  and included_units >= 1 and max_units >= included_units
  and (processing_days_min is null or processing_days_min >= 0)
  and (processing_days_max is null or processing_days_max >= coalesce(processing_days_min, 0))
);

-- price_service_line v2 (0010 + commission). Mirrored by src/lib/pricing.js.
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

  if p_service.commission_xaf > 0 then
    v_lines := v_lines || jsonb_build_object('key', 'commission', 'label_fr', 'Commission', 'label_en', 'Commission', 'amount', p_service.commission_xaf);
    v_total := v_total + p_service.commission_xaf;
  end if;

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

-- ============================================================
-- Catalogue (session-only helpers, same pattern as 0011 / 0012)
-- ============================================================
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

create or replace function pg_temp.req(
  p_service text, p_key text, p_type text, p_fr text, p_en text, p_required boolean, p_sort int,
  p_help_fr text default null, p_help_en text default null
) returns void language plpgsql as $$
declare v_svc uuid;
begin
  select id into v_svc from public.services where slug = p_service;
  if v_svc is null then raise exception 'Unknown service %', p_service; end if;
  insert into public.service_requirements
    (service_id, key, type, label_fr, label_en, help_text, help_text_en, is_required, accepted_formats, max_size_mb, sort_order)
  values (
    v_svc, p_key, p_type, p_fr, p_en, p_help_fr, p_help_en, p_required,
    case when p_type like 'file_%' then array['pdf', 'jpg', 'jpeg', 'png'] end,
    case when p_type like 'file_%' then 5 end,
    p_sort
  )
  on conflict (service_id, key) where key is not null do nothing;
end $$;

-- One service. p keys: name_fr, name_en, desc_fr, desc_en, price, commission,
-- mode, unit_fr, unit_en, unit_price, max_units, authority_fr, authority_en,
-- ext_fr, ext_en, sort. Existing slugs are left untouched.
create or replace function pg_temp.tariff_svc(p_section text, p_slug text, p jsonb)
returns void language plpgsql as $$
declare v_sec uuid;
begin
  select id into v_sec from public.service_sections where slug = p_section;
  if v_sec is null then raise exception 'Unknown section %', p_section; end if;
  if exists (select 1 from public.services where slug = p_slug) then return; end if;
  insert into public.services (
    section_id, slug, name_fr, name_en, description_fr, description_en,
    price_xaf, commission_xaf, pricing_mode,
    unit_label_fr, unit_label_en, included_units, unit_price_xaf, max_units,
    processing_days_min, processing_days_max,
    issuing_authority_fr, issuing_authority_en, external_fees_note_fr, external_fees_note_en,
    sort_order, is_active
  ) values (
    v_sec, p_slug, p->>'name_fr', p->>'name_en', coalesce(p->>'desc_fr', ''), coalesce(p->>'desc_en', ''),
    coalesce((p->>'price')::numeric, 0), coalesce((p->>'commission')::numeric, 0), coalesce(p->>'mode', 'fixed'),
    p->>'unit_fr', p->>'unit_en', 1, coalesce((p->>'unit_price')::numeric, 0), coalesce((p->>'max_units')::int, 1),
    coalesce((p->>'days_min')::int, 7), coalesce((p->>'days_max')::int, 21),
    p->>'authority_fr', p->>'authority_en', p->>'ext_fr', p->>'ext_en',
    coalesce((p->>'sort')::int, 0), true
  );
end $$;

create or replace function pg_temp.included(p_service text, p_fr text[], p_en text[])
returns void language plpgsql as $$
begin
  update public.services set included_fr = p_fr, included_en = p_en
  where slug = p_service and included_fr is null;
end $$;

-- Form shared by every institution: who, which diploma, where the
-- equivalence is sent, and the documents.
create or replace function pg_temp.tariff_form(p_service text)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'full_name', 'short_text', 'Nom(s) et prénom(s)', 'Full name', true, 0,
    'Exactement comme sur le diplôme et la pièce d’identité.', 'Exactly as on the diploma and ID document.');
  perform pg_temp.req(p_service, 'birth_date', 'date', 'Date de naissance', 'Date of birth', true, 1);
  perform pg_temp.req(p_service, 'birth_place', 'short_text', 'Lieu de naissance', 'Place of birth', true, 2);
  perform pg_temp.req(p_service, 'diploma_details', 'long_text', 'Diplôme(s) concerné(s) : intitulé, filière, années d’études, année d’obtention',
    'Diploma(s) concerned: title, field, years of study, year awarded', true, 3,
    'Une ligne par diplôme.', 'One line per diploma.');
  perform pg_temp.req(p_service, 'matricule', 'short_text', 'Matricule étudiant', 'Student ID number', false, 4);
  perform pg_temp.req(p_service, 'recipient', 'long_text', 'Destinataire de l’envoi (organisme, adresse complète, référence de dossier)',
    'Recipient of the shipment (body, full address, file reference)', true, 5,
    'Ex. : WES, référence 1234567, adresse figurant dans votre compte WES.', 'E.g. WES, reference 1234567, address shown in your WES account.');
  perform pg_temp.req(p_service, 'diplomas', 'file_multi', 'Copies des diplômes', 'Copies of diplomas', true, 6);
  perform pg_temp.req(p_service, 'transcripts', 'file_multi', 'Relevés de notes de toutes les années', 'Transcripts for every year', true, 7);
  perform pg_temp.req(p_service, 'id_document', 'file_multi', 'Pièce d’identité (CNI recto-verso ou passeport)', 'ID document (national ID both sides or passport)', true, 8,
    'Document en cours de validité, lisible en entier.', 'Valid document, fully readable.');
  perform pg_temp.req(p_service, 'power_of_attorney', 'file_pdf', 'Procuration signée', 'Signed power of attorney', true, 9,
    'Nous permet d’effectuer la démarche en votre nom. Demandez-nous le modèle sur WhatsApp si besoin.',
    'Allows us to act on your behalf. Ask us for the template on WhatsApp if needed.');
  perform pg_temp.req(p_service, 'notes', 'long_text', 'Précisions ou instructions particulières', 'Additional details or instructions', false, 10);
end $$;

-- ---------- Sections (idempotent order for the whole category) ----------
select pg_temp.sec('equivalence-diplome', 'eq-cameroun-etablissements', 'Équivalence de vos diplômes camerounais', 'Equivalence of your Cameroonian diplomas', 1,
  'Tarifs de l’agence par établissement : constitution du dossier, traitement et envoi à l’organisme destinataire.',
  'Agency tariffs by institution: file preparation, processing and shipment to the receiving body.');
select pg_temp.sec('equivalence-diplome', 'eq-bts-diplomes', 'Diplômes BTS', 'BTS diplomas', 2,
  'Retrait et édition de vos diplômes de BTS.', 'Collection and issuing of your BTS diplomas.');

update public.service_sections set sort_order = v.sort_order
from (values ('eq-orientation', 0), ('eq-cameroun-etablissements', 1), ('eq-bts-diplomes', 2), ('eq-preparation', 3),
             ('eq-canada', 4), ('eq-france', 5), ('eq-europe', 6), ('eq-usa', 7), ('eq-cameroun', 8)) as v(slug, sort_order)
where public.service_sections.slug = v.slug;

-- ============================================================
-- Institutions at an all-in price (+ optional commission)
-- columns: slug, FR name, EN name, price, commission, authority FR / EN
-- ============================================================
select pg_temp.tariff_svc('eq-cameroun-etablissements', t.slug, jsonb_build_object(
  'name_fr', 'Équivalence — ' || t.name_fr, 'name_en', 'Equivalence — ' || t.name_en,
  'desc_fr', 'Équivalence complète de votre diplôme ' || t.of_fr || ' : constitution du dossier, traitement et envoi à l’organisme destinataire.',
  'desc_en', 'Complete equivalence of your diploma from ' || t.name_en || ': file preparation, processing and shipment to the receiving body.',
  'price', t.price, 'commission', t.commission,
  'authority_fr', t.name_fr, 'authority_en', t.name_en, 'sort', t.sort))
from (values
  ('equivalence-univ-yaounde-1',   'Université de Yaoundé I',  'University of Yaoundé I',  'de l’Université de Yaoundé I',  110000,     0, 10),
  ('equivalence-univ-yaounde-2',   'Université de Yaoundé II', 'University of Yaoundé II', 'de l’Université de Yaoundé II', 110000,     0, 11),
  ('equivalence-univ-ngaoundere',  'Université de Ngaoundéré', 'University of Ngaoundéré', 'de l’Université de Ngaoundéré', 100000,     0, 12),
  ('equivalence-univ-buea',        'Université de Buea',       'University of Buea',       'de l’Université de Buea',       110000,     0, 13),
  ('equivalence-univ-bamenda',     'Université de Bamenda',    'University of Bamenda',    'de l’Université de Bamenda',    110000,     0, 14),
  ('equivalence-univ-maroua',      'Université de Maroua',     'University of Maroua',     'de l’Université de Maroua',     170000, 40000, 15),
  ('equivalence-univ-montagnes',   'Université des Montagnes', 'Université des Montagnes', 'de l’Université des Montagnes', 1450000,    0, 16),
  ('equivalence-bac-bt-wes',       'Baccalauréat / Brevet de technicien (avec WES)', 'Baccalauréat / Technician certificate (with WES)', 'de Baccalauréat ou de Brevet de technicien', 130000, 0, 20),
  ('equivalence-ens-yaounde',      'ENS de Yaoundé (École normale supérieure)', 'ENS Yaoundé (Higher Teacher Training College)', 'de l’ENS de Yaoundé', 160000, 0, 30),
  ('equivalence-ens-bamenda',      'ENS de Bamenda (École normale supérieure)', 'ENS Bamenda (Higher Teacher Training College)', 'de l’ENS de Bamenda', 170000, 0, 31),
  ('equivalence-ens-bambili',      'ENS de Bambili (École normale supérieure)', 'ENS Bambili (Higher Teacher Training College)', 'de l’ENS de Bambili', 170000, 0, 32),
  ('equivalence-ens-maroua',       'ENS de Maroua (École normale supérieure)', 'ENS Maroua (Higher Teacher Training College)', 'de l’ENS de Maroua', 270000, 4000, 33),
  ('equivalence-ensai',            'ENSAI (École des Mines, sous tutelle de l’Université de Ngaoundéré)', 'ENSAI (School of Mines, under the University of Ngaoundéré)', 'de l’ENSAI', 170000, 30000, 40),
  ('equivalence-esstic',           'ESSTIC (École supérieure des sciences et techniques de l’information et de la communication)', 'ESSTIC (Advanced School of Mass Communication)', 'de l’ESSTIC', 110000, 0, 41),
  ('equivalence-entp',             'ENTP (Écoles nationales des travaux publics de Buea et Yaoundé)', 'ENTP (National Public Works Schools, Buea and Yaoundé)', 'de l’École nationale des travaux publics', 120000, 0, 42),
  ('equivalence-ecoles-postes-telecom', 'Écoles des postes et télécommunications', 'Posts and telecommunications schools', 'd’une école des postes et télécommunications', 110000, 0, 43),
  ('equivalence-bts-hnd',          'BTS-DSEP / HND (Ministère de l’Enseignement supérieur)', 'BTS-DSEP / HND (Ministry of Higher Education)', 'de BTS-DSEP ou de HND', 75000, 0, 44),
  ('equivalence-minsante',         'MINSANTE / IDE / TMS (santé)', 'MINSANTE / IDE / TMS (health)', 'MINSANTE, IDE ou TMS', 450000, 0, 45),
  ('equivalence-cenajes-injs',     'CENAJES / INJS (enseignant de sport)', 'CENAJES / INJS (sports teacher)', 'du CENAJES ou de l’INJS', 15000, 0, 46)
) as t(slug, name_fr, name_en, of_fr, price, commission, sort);

-- ============================================================
-- Institutions priced per document: fixed fee (commission) + per document
-- Total = fixed fee + documents × price. Same shape as the sheet's
-- "25 000 FCFA/document plus 70 000 FCFA".
-- ============================================================
select pg_temp.tariff_svc('eq-cameroun-etablissements', t.slug, jsonb_build_object(
  'name_fr', 'Équivalence — ' || t.name_fr, 'name_en', 'Equivalence — ' || t.name_en,
  'desc_fr', 'Équivalence de vos diplômes de l’' || t.name_fr || ', facturée au document avec une commission fixe par dossier : constitution du dossier, traitement et envoi.',
  'desc_en', 'Equivalence of your diplomas from the ' || t.name_en || ', billed per document with a fixed commission per file: file preparation, processing and shipment.',
  'price', t.price, 'commission', t.commission, 'mode', 'per_unit',
  'unit_fr', 'document', 'unit_en', 'document', 'unit_price', t.price, 'max_units', 10,
  'authority_fr', t.name_fr, 'authority_en', t.name_en, 'ext_fr', t.ext_fr, 'ext_en', t.ext_en, 'sort', t.sort))
from (values
  ('equivalence-univ-douala',  'Université de Douala',  'University of Douala',  30000, 100000, 17,
   'Chaque document doit être certifié par le candidat.', 'Each document must be certified by the candidate.'),
  ('equivalence-univ-dschang', 'Université de Dschang', 'University of Dschang', 25000,  35000, 18, null, null),
  ('equivalence-univ-ebolowa', 'Université d’Ebolowa', 'University of Ebolowa', 25000,  70000, 19, null, null),
  ('equivalence-univ-bertoua', 'Université de Bertoua', 'University of Bertoua', 25000,  70000, 20, null, null)
) as t(slug, name_fr, name_en, price, commission, sort, ext_fr, ext_en);

-- ---------- Forms and "what's included" ----------
select pg_temp.tariff_form(s.slug)
from public.services s
join public.service_sections sec on sec.id = s.section_id
where sec.slug = 'eq-cameroun-etablissements';

select pg_temp.included(s.slug,
  array['Constitution du dossier', 'Traitement de l’équivalence', 'Envoi à l’organisme destinataire'],
  array['File preparation', 'Equivalence processing', 'Shipment to the receiving body'])
from public.services s
join public.service_sections sec on sec.id = s.section_id
where sec.slug = 'eq-cameroun-etablissements' and s.pricing_mode = 'fixed';

select pg_temp.included(s.slug,
  array['Constitution du dossier', 'Traitement de l’équivalence', 'Envoi à l’organisme destinataire', 'Une commission fixe par dossier est ajoutée au tarif par document'],
  array['File preparation', 'Equivalence processing', 'Shipment to the receiving body', 'A fixed commission per file is added to the per-document price'])
from public.services s
join public.service_sections sec on sec.id = s.section_id
where sec.slug = 'eq-cameroun-etablissements' and s.pricing_mode = 'per_unit';

-- ---------- Institution-specific requirements from the sheet ----------
-- Douala: the candidate certifies each document.
update public.service_requirements r
set help_text = 'Chaque document doit être certifié conforme par le candidat.',
    help_text_en = 'Each document must be certified as a true copy by the candidate.'
from public.services s
where r.service_id = s.id and s.slug = 'equivalence-univ-douala' and r.key in ('diplomas', 'transcripts')
  and r.help_text is null;

-- MINSANTE: transcripts certified by the institution of origin.
update public.service_requirements r
set help_text = 'Le candidat doit faire certifier ses relevés dans son établissement d’origine.',
    help_text_en = 'The candidate must have the transcripts certified at the institution of origin.'
from public.services s
where r.service_id = s.id and s.slug = 'equivalence-minsante' and r.key = 'transcripts' and r.help_text is null;

update public.services
set included_fr = array['Constitution du dossier', 'Traitement de l’équivalence', 'Envoi à l’organisme destinataire', 'Frais de compte inclus', 'Réponse du MINESUP et du MINSANTE'],
    included_en = array['File preparation', 'Equivalence processing', 'Shipment to the receiving body', 'Account fees included', 'MINESUP and MINSANTE reply']
where slug = 'equivalence-minsante' and included_fr = array['Constitution du dossier', 'Traitement de l’équivalence', 'Envoi à l’organisme destinataire'];

-- ENS Maroua: a scan of the national identity card is required.
update public.service_requirements r
set label_fr = 'Carte nationale d’identité (scan recto-verso)', label_en = 'National identity card (front and back scan)',
    help_text = 'Obligatoire pour l’ENS de Maroua : prévoyez le scan de votre CNI.',
    help_text_en = 'Required for ENS Maroua: have a scan of your national ID card ready.'
from public.services s
where r.service_id = s.id and s.slug = 'equivalence-ens-maroua' and r.key = 'id_document'
  and r.label_fr = 'Pièce d’identité (CNI recto-verso ou passeport)';

-- WES applicants: the file number
select pg_temp.req('equivalence-bac-bt-wes', 'wes_reference', 'short_text', 'Numéro de référence WES', 'WES reference number', false, 5,
  'Si vous avez déjà ouvert un dossier WES.', 'If you already opened a WES file.');

-- ============================================================
-- BTS diplomas: retrieval, issuing, optional shipping
-- ============================================================
select pg_temp.tariff_svc('eq-bts-diplomes', 'retrait-diplomes-bts', jsonb_build_object(
  'name_fr', 'Retrait des diplômes du BTS', 'name_en', 'Collection of BTS diplomas',
  'desc_fr', 'Nous retirons votre diplôme de BTS déjà édité auprès de l’autorité émettrice. Prix unique.',
  'desc_en', 'We collect your already-issued BTS diploma from the issuing authority. Single price.',
  'price', 25000, 'authority_fr', 'Ministère de l’Enseignement supérieur', 'authority_en', 'Ministry of Higher Education', 'sort', 0));
select pg_temp.tariff_svc('eq-bts-diplomes', 'edition-diplomes-bts', jsonb_build_object(
  'name_fr', 'Édition des diplômes de BTS', 'name_en', 'Issuing of BTS diplomas',
  'desc_fr', 'Demande d’édition de votre diplôme de BTS lorsqu’il n’a pas encore été édité. Prix unique.',
  'desc_en', 'Request to issue your BTS diploma when it has not been printed yet. Single price.',
  'price', 50000, 'authority_fr', 'Ministère de l’Enseignement supérieur', 'authority_en', 'Ministry of Higher Education', 'sort', 1));
select pg_temp.tariff_svc('eq-bts-diplomes', 'expedition-diplome-bts', jsonb_build_object(
  'name_fr', 'Expédition du diplôme de BTS', 'name_en', 'BTS diploma shipping',
  'desc_fr', 'Envoi de votre diplôme de BTS à l’adresse de votre choix.', 'desc_en', 'Shipment of your BTS diploma to the address of your choice.',
  'price', 5000, 'days_min', 2, 'days_max', 7, 'sort', 2));

create or replace function pg_temp.bts_form(p_service text)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'full_name', 'short_text', 'Nom(s) et prénom(s)', 'Full name', true, 0,
    'Exactement comme sur le diplôme.', 'Exactly as on the diploma.');
  perform pg_temp.req(p_service, 'birth_date', 'date', 'Date de naissance', 'Date of birth', true, 1);
  perform pg_temp.req(p_service, 'diploma_details', 'long_text', 'Diplôme : spécialité, session / année, établissement et centre',
    'Diploma: specialty, session / year, institution and centre', true, 2);
  perform pg_temp.req(p_service, 'candidate_number', 'short_text', 'Numéro de candidat / matricule', 'Candidate number / student ID', false, 3);
  perform pg_temp.req(p_service, 'supporting_docs', 'file_multi', 'Relevé de notes, attestation de réussite ou ancienne copie', 'Transcript, pass certificate or old copy', true, 4);
  perform pg_temp.req(p_service, 'id_document', 'file_multi', 'Pièce d’identité (CNI recto-verso ou passeport)', 'ID document (national ID both sides or passport)', true, 5);
  perform pg_temp.req(p_service, 'power_of_attorney', 'file_pdf', 'Procuration signée', 'Signed power of attorney', true, 6,
    'Nous permet d’effectuer la démarche en votre nom. Demandez-nous le modèle sur WhatsApp si besoin.',
    'Allows us to act on your behalf. Ask us for the template on WhatsApp if needed.');
end $$;

select pg_temp.bts_form('retrait-diplomes-bts');
select pg_temp.bts_form('edition-diplomes-bts');
select pg_temp.req('expedition-diplome-bts', 'shipping_details', 'long_text', 'Destinataire et adresse d’expédition', 'Recipient and shipping address', true, 0);

create or replace function pg_temp.addon(p_service text, p_addon text, p_sort int)
returns void language plpgsql as $$
declare v_a uuid; v_b uuid;
begin
  select id into v_a from public.services where slug = p_service;
  select id into v_b from public.services where slug = p_addon;
  if v_a is null or v_b is null then return; end if;
  insert into public.service_addons (service_id, addon_service_id, sort_order)
  values (v_a, v_b, p_sort)
  on conflict (service_id, addon_service_id) do nothing;
end $$;

select pg_temp.addon('retrait-diplomes-bts', 'expedition-diplome-bts', 0);
select pg_temp.addon('edition-diplomes-bts', 'expedition-diplome-bts', 0);
