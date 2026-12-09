-- Owner updates for IRCC equivalence and Australia.
-- Requires 0016. Safe to re-run; price changes made in the admin are preserved.

update public.settings
set value = '+237678117309'
where key = 'whatsapp_number' and value = '+237690409736';

update public.settings
set value = replace(replace(value, '+237690409736', '+237678117309'), '+237670569157', '+237698934244')
where key = 'whatsapp_contacts'
  and (value like '%+237690409736%' or value like '%+237670569157%');

update public.services
set pricing_mode = 'fixed',
    included_units = 1,
    max_units = 1,
    unit_price_xaf = 0,
    unit_label_fr = null,
    unit_label_en = null
where slug in ('eca-wes-canada', 'eca-autres-organismes')
  and pricing_mode = 'per_unit'
  and unit_price_xaf = 15000;

update public.services
set external_fees_note_fr = 'Frais WES : environ 220 à 250 CAD (≈ 99 000 à 112 500 FCFA, taux 1 CAD = 450 FCFA), payés directement à WES.',
    external_fees_note_en = 'WES fees: about 220–250 CAD (≈ 99,000–112,500 FCFA at 1 CAD = 450 FCFA), paid directly to WES.'
where slug = 'eca-wes-canada'
  and name_en = 'Educational Credential Assessment (ECA) — WES Canada'
  and external_fees_note_fr = 'Frais WES (environ 220–250 CAD + envoi) payés directement à WES par carte bancaire.'
  and external_fees_note_en = 'WES fees (about CAD 220–250 + shipping) paid directly to WES by bank card.';

update public.services
set external_fees_note_fr = 'Frais de l’organisme : environ 200 à 300 CAD (≈ 90 000 à 135 000 FCFA, taux 1 CAD = 450 FCFA), payés directement à l’organisme.',
    external_fees_note_en = 'Assessing body fees: about 200–300 CAD (≈ 90,000–135,000 FCFA at 1 CAD = 450 FCFA), paid directly to the body.'
where slug = 'eca-autres-organismes'
  and external_fees_note_fr = 'Frais de l’organisme (environ 200–300 CAD) payés directement à l’organisme.'
  and external_fees_note_en = 'Body fees (about CAD 200–300) paid directly to the body.';

-- Australia destination and per-document evaluation service.
create or replace function pg_temp.sec(p_cat text, p_slug text, p_fr text, p_en text, p_sort int)
returns void language plpgsql as $$
declare v_cat uuid;
begin
  select id into v_cat from public.categories where slug = p_cat;
  if v_cat is null then raise exception 'Unknown category %', p_cat; end if;
  insert into public.service_sections (category_id, slug, name_fr, name_en, sort_order, is_active)
  select v_cat, p_slug, p_fr, p_en, p_sort, true
  where not exists (select 1 from public.service_sections where slug = p_slug);
end $$;

select pg_temp.sec('equivalence-diplome', 'eq-australie', 'Australie', 'Australia', 5);

update public.service_sections set sort_order = v.sort_order
from (values ('eq-orientation', 0), ('eq-cameroun-etablissements', 1), ('eq-bts-diplomes', 2),
             ('eq-preparation', 3), ('eq-canada', 4), ('eq-australie', 5), ('eq-france', 6),
             ('eq-europe', 7), ('eq-usa', 8), ('eq-cameroun', 9)) as v(slug, sort_order)
where public.service_sections.slug = v.slug;

insert into public.services (
  section_id, slug, name_fr, name_en, description_fr, description_en,
  price_xaf, pricing_mode, unit_label_fr, unit_label_en, included_units,
  unit_price_xaf, max_units, processing_days_min, processing_days_max,
  external_fees_note_fr, external_fees_note_en, sort_order, is_active
)
select sec.id, 'evaluation-australie', 'Évaluation de diplômes — Australie', 'Diploma evaluation — Australia',
  'Évaluation et reconnaissance de vos documents pour l''Australie (immigration, études ou emploi). Nous préparons et suivons votre dossier.',
  'Evaluation and recognition of your documents for Australia (immigration, study or work). We prepare and follow your file.',
  31500, 'per_unit', 'document', 'document', 1, 31500, 10, 7, 21,
  'Les frais propres à l’organisme d’évaluation sont réglés directement auprès de celui-ci.',
  'The assessing body’s own fees are paid directly to that body.', 0, true
from public.service_sections sec
where sec.slug = 'eq-australie'
  and not exists (select 1 from public.services where slug = 'evaluation-australie');

insert into public.service_requirements (
  service_id, key, type, label_fr, label_en, help_text, help_text_en,
  is_required, accepted_formats, max_size_mb, sort_order
)
select target.id, source.key,
  case when source.key = 'reference' then 'short_text' else source.type end,
  case when source.key = 'reference' then 'Numéro de référence du dossier' else source.label_fr end,
  case when source.key = 'reference' then 'File reference number' else source.label_en end,
  source.help_text, source.help_text_en, source.is_required,
  source.accepted_formats, source.max_size_mb, source.sort_order
from public.services target
join public.services template on template.slug = 'eca-wes-canada'
join public.service_requirements source on source.service_id = template.id
where target.slug = 'evaluation-australie'
  and source.key in ('full_name', 'birth_date', 'diplomas_list', 'reference', 'diplomas', 'transcripts', 'passport', 'name_change', 'notes')
  and not exists (
    select 1 from public.service_requirements existing
    where existing.service_id = target.id and existing.key = source.key
  );

-- Conditional account questions for the two IRCC ECA services.
alter table public.service_requirements add column if not exists show_if jsonb;

update public.service_requirements r
set show_if = '{"key":"has_account","equals":"never"}'::jsonb
from public.services s
where r.service_id = s.id and s.slug in ('eca-wes-canada', 'eca-autres-organismes')
  and r.key = 'reference' and r.show_if is null;

insert into public.service_requirements (
  service_id, key, type, label_fr, label_en, help_text, help_text_en,
  is_required, options, sort_order, show_if
)
select s.id, f.key, f.type, f.label_fr, f.label_en, f.help_fr, f.help_en,
  false, f.options, f.sort_order, f.show_if
from public.services s
cross join (values
  ('has_account', 'select', 'Avez-vous déjà créé votre compte (WES / IRCC) ?', 'Have you already created your account (WES / IRCC)?', null::text, null::text,
    '[{"value":"yes","label_fr":"Oui","label_en":"Yes"},{"value":"no","label_fr":"Non","label_en":"No"}]'::jsonb, 0, null::jsonb),
  ('create_account_for_me', 'select', 'Souhaitez-vous que nous créions votre compte ?', 'Do you want us to create your account for you?', null::text, null::text,
    '[{"value":"yes","label_fr":"Oui","label_en":"Yes"},{"value":"no","label_fr":"Non","label_en":"No"}]'::jsonb, 1, '{"key":"has_account","equals":"no"}'::jsonb),
  ('can_share_access', 'select', 'Pouvez-vous nous fournir les accès ?', 'Can you give us access?', 'Ne nous envoyez jamais votre mot de passe dans ce formulaire. Notre équipe vous indiquera comment partager l’accès de façon sécurisée.', 'Never send your password in this form. Our team will explain how to share access securely.',
    '[{"value":"yes","label_fr":"Oui","label_en":"Yes"},{"value":"no","label_fr":"Non","label_en":"No"}]'::jsonb, 2, '{"key":"has_account","equals":"yes"}'::jsonb),
  ('account_reference', 'short_text', 'Numéro de référence de votre compte / dossier', 'Your account / file reference number', null::text, null::text,
    null::jsonb, 3, '{"key":"has_account","equals":"yes"}'::jsonb)
) as f(key, type, label_fr, label_en, help_fr, help_en, options, sort_order, show_if)
where s.slug in ('eca-wes-canada', 'eca-autres-organismes')
  and not exists (
    select 1 from public.service_requirements existing
    where existing.service_id = s.id and existing.key = f.key
  );

update public.service_requirements r
set is_required = false, sort_order = f.sort_order, show_if = f.show_if
from public.services s
join (values
  ('has_account', 0, null::jsonb),
  ('create_account_for_me', 1, '{"key":"has_account","equals":"no"}'::jsonb),
  ('can_share_access', 2, '{"key":"has_account","equals":"yes"}'::jsonb),
  ('account_reference', 3, '{"key":"has_account","equals":"yes"}'::jsonb)
) as f(key, sort_order, show_if) on true
where r.service_id = s.id and s.slug in ('eca-wes-canada', 'eca-autres-organismes') and r.key = f.key;

-- Three-step application form. Fields with no matching key remain on step 1.
alter table public.service_requirements
  add column if not exists form_step smallint not null default 1;

update public.service_requirements r
set form_step = case
  when s.slug in ('eca-wes-canada', 'eca-autres-organismes') and r.key in ('has_account', 'create_account_for_me', 'can_share_access', 'account_reference', 'reference') then 1
  when s.slug in ('eca-wes-canada', 'eca-autres-organismes') and r.key in ('full_name', 'birth_date', 'purpose', 'body', 'source_country', 'institution', 'institution_status', 'credential_type', 'academic_system', 'diplomas_list') then 2
  when r.key in ('diplomas', 'transcripts', 'passport', 'name_change', 'notes', 'translations') then 3
  when s.slug = 'evaluation-australie' and r.key in ('full_name', 'birth_date') then 1
  when s.slug = 'evaluation-australie' and r.key in ('diplomas_list', 'reference') then 2
  when s.slug = 'evaluation-australie' and r.key in ('diplomas', 'transcripts', 'passport', 'name_change', 'notes') then 3
  else 1
end
from public.services s
where r.service_id = s.id
  and s.slug in ('eca-wes-canada', 'eca-autres-organismes', 'evaluation-australie')
  and r.form_step <> case
    when s.slug in ('eca-wes-canada', 'eca-autres-organismes') and r.key in ('has_account', 'create_account_for_me', 'can_share_access', 'account_reference', 'reference') then 1
    when s.slug in ('eca-wes-canada', 'eca-autres-organismes') and r.key in ('full_name', 'birth_date', 'purpose', 'body', 'source_country', 'institution', 'institution_status', 'credential_type', 'academic_system', 'diplomas_list') then 2
    when r.key in ('diplomas', 'transcripts', 'passport', 'name_change', 'notes', 'translations') then 3
    when s.slug = 'evaluation-australie' and r.key in ('full_name', 'birth_date') then 1
    when s.slug = 'evaluation-australie' and r.key in ('diplomas_list', 'reference') then 2
    when s.slug = 'evaluation-australie' and r.key in ('diplomas', 'transcripts', 'passport', 'name_change', 'notes') then 3
    else 1
  end;

-- Keep IRCC service copy general while preserving provider names and pricing fields.
update public.services
set name_fr = 'Évaluation des diplômes pour l’immigration canadienne (IRCC)',
    name_en = 'Diploma assessment for Canadian immigration (IRCC) — WES',
    description_fr = 'Évaluation des diplômes pour les démarches d’immigration canadienne auprès de WES, organisme désigné par IRCC.',
    description_en = 'Diploma assessment for Canadian immigration through WES, an organisation designated by IRCC.'
where slug = 'eca-wes-canada'
  and name_fr = 'Évaluation des diplômes (EDE / ECA) — WES Canada'
  and name_en = 'Educational Credential Assessment (ECA) — WES Canada'
  and description_fr = 'Pour Entrée express et les programmes d’immigration d’IRCC. Ouverture et suivi du dossier WES, préparation des pièces et coordination de l’envoi des relevés par votre établissement.'
  and description_en = 'For Express Entry and IRCC immigration programmes. We open and follow your WES file, prepare the documents and coordinate the transcripts sent by your institution.';

update public.services
set description_fr = 'Évaluation des diplômes pour les démarches d’immigration canadienne auprès de l’organisme désigné de votre choix : ICAS, IQAS, CES ou ICES.',
    description_en = 'Diploma assessment for Canadian immigration through your selected designated organisation: ICAS, IQAS, CES or ICES.'
where slug = 'eca-autres-organismes'
  and description_fr = 'Même démarche qu’avec WES, auprès de l’organisme de votre choix ou exigé par votre province.'
  and description_en = 'Same process as with WES, with the body of your choice or the one required by your province.';

update public.service_requirements r
set help_text = 'Certaines situations nécessitent une vérification supplémentaire.',
    help_text_en = 'Some situations require additional review.'
from public.services s
where r.service_id = s.id and s.slug in ('eca-wes-canada', 'eca-autres-organismes')
  and r.key = 'institution_status'
  and r.help_text = 'Un établissement fermé, renommé, étranger ou difficile à identifier demande une vérification supplémentaire.'
  and r.help_text_en = 'A closed, renamed, foreign or hard-to-identify institution requires extra verification.';

update public.service_requirements r
set help_text = 'Indiquez le système correspondant à votre parcours.',
    help_text_en = 'Select the system that matches your studies.'
from public.services s
where r.service_id = s.id and s.slug in ('eca-wes-canada', 'eca-autres-organismes')
  and r.key = 'academic_system'
  and r.help_text = 'LMD : Licence-Master-Doctorat (depuis 2007). Ancien système : DEUG, Licence, Maîtrise, DEA…'
  and r.help_text_en = 'LMD: Bachelor-Master-Doctorate (since 2007). Former system: DEUG, Licence, Maîtrise, DEA…';
