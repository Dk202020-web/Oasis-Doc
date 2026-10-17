-- ============================================================
-- Catalogue v2 — Cameroonian document procedures, travel and
-- diploma equivalence, organised by real issuing authority.
--
-- Requires 0010. Safe to run more than once: rows are inserted by slug /
-- key and NEVER overwritten, so prices and texts edited later in
-- Admin → Catalogue are kept.
--
-- Amounts are starting values for commercial launch. "Frais officiels"
-- are estimates of stamps / duties collected and paid on the customer's
-- behalf; foreign bodies' fees (WES, ENIC-NARIC, ZAB…) are not collected
-- and only shown as a note. Review every amount before going live.
-- ============================================================

-- ---------- Helpers (session-only) ----------
create or replace function pg_temp.opts(variadic items text[])
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'value', split_part(i, '|', 1),
    'label_fr', split_part(i, '|', 2),
    'label_en', coalesce(nullif(split_part(i, '|', 3), ''), split_part(i, '|', 2))
  ) order by o), '[]'::jsonb)
  from unnest(items) with ordinality as t(i, o)
$$;

-- The 58 departments, grouped by region, plus "born abroad".
create or replace function pg_temp.departments()
returns jsonb language sql immutable as $$
  select pg_temp.opts(
    'djerem|Adamaoua — Djérem', 'faro-et-deo|Adamaoua — Faro-et-Déo', 'mayo-banyo|Adamaoua — Mayo-Banyo',
    'mbere|Adamaoua — Mbéré', 'vina|Adamaoua — Vina',
    'haute-sanaga|Centre — Haute-Sanaga', 'lekie|Centre — Lekié', 'mbam-et-inoubou|Centre — Mbam-et-Inoubou',
    'mbam-et-kim|Centre — Mbam-et-Kim', 'mefou-et-afamba|Centre — Méfou-et-Afamba', 'mefou-et-akono|Centre — Méfou-et-Akono',
    'mfoundi|Centre — Mfoundi', 'nyong-et-kelle|Centre — Nyong-et-Kéllé', 'nyong-et-mfoumou|Centre — Nyong-et-Mfoumou',
    'nyong-et-soo|Centre — Nyong-et-So’o',
    'boumba-et-ngoko|Est — Boumba-et-Ngoko', 'haut-nyong|Est — Haut-Nyong', 'kadey|Est — Kadey', 'lom-et-djerem|Est — Lom-et-Djérem',
    'diamare|Extrême-Nord — Diamaré', 'logone-et-chari|Extrême-Nord — Logone-et-Chari', 'mayo-danay|Extrême-Nord — Mayo-Danay',
    'mayo-kani|Extrême-Nord — Mayo-Kani', 'mayo-sava|Extrême-Nord — Mayo-Sava', 'mayo-tsanaga|Extrême-Nord — Mayo-Tsanaga',
    'moungo|Littoral — Moungo', 'nkam|Littoral — Nkam', 'sanaga-maritime|Littoral — Sanaga-Maritime', 'wouri|Littoral — Wouri',
    'benoue|Nord — Bénoué', 'faro|Nord — Faro', 'mayo-louti|Nord — Mayo-Louti', 'mayo-rey|Nord — Mayo-Rey',
    'boyo|Nord-Ouest — Boyo|North-West — Boyo', 'bui|Nord-Ouest — Bui|North-West — Bui',
    'donga-mantung|Nord-Ouest — Donga-Mantung|North-West — Donga-Mantung', 'menchum|Nord-Ouest — Menchum|North-West — Menchum',
    'mezam|Nord-Ouest — Mezam|North-West — Mezam', 'momo|Nord-Ouest — Momo|North-West — Momo',
    'ngo-ketunjia|Nord-Ouest — Ngo-Ketunjia|North-West — Ngo-Ketunjia',
    'bamboutos|Ouest — Bamboutos|West — Bamboutos', 'haut-nkam|Ouest — Haut-Nkam|West — Haut-Nkam',
    'hauts-plateaux|Ouest — Hauts-Plateaux|West — Hauts-Plateaux', 'koung-khi|Ouest — Koung-Khi|West — Koung-Khi',
    'menoua|Ouest — Menoua|West — Menoua', 'mifi|Ouest — Mifi|West — Mifi', 'nde|Ouest — Ndé|West — Ndé', 'noun|Ouest — Noun|West — Noun',
    'dja-et-lobo|Sud — Dja-et-Lobo|South — Dja-et-Lobo', 'mvila|Sud — Mvila|South — Mvila',
    'ocean|Sud — Océan|South — Océan', 'vallee-du-ntem|Sud — Vallée-du-Ntem|South — Vallée-du-Ntem',
    'fako|Sud-Ouest — Fako|South-West — Fako', 'koupe-manengouba|Sud-Ouest — Koupé-Manengouba|South-West — Kupe-Muanenguba',
    'lebialem|Sud-Ouest — Lebialem|South-West — Lebialem', 'manyu|Sud-Ouest — Manyu|South-West — Manyu',
    'meme|Sud-Ouest — Meme|South-West — Meme', 'ndian|Sud-Ouest — Ndian|South-West — Ndian',
    'abroad|Né(e) à l’étranger|Born abroad'
  )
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

create or replace function pg_temp.destinations()
returns jsonb language sql immutable as $$
  select pg_temp.opts(
    'schengen|Espace Schengen (France, Belgique, Allemagne, Italie…)|Schengen area (France, Belgium, Germany, Italy…)',
    'canada|Canada', 'usa|États-Unis|United States', 'uk|Royaume-Uni|United Kingdom',
    'china|Chine|China', 'uae|Émirats arabes unis|United Arab Emirates', 'turkey|Turquie|Turkey',
    'africa|Pays africain|African country', 'other|Autre|Other'
  )
$$;

create or replace function pg_temp.cat(p_slug text, p_fr text, p_en text, p_icon text, p_sort int, p_desc_fr text, p_desc_en text)
returns void language plpgsql as $$
begin
  insert into public.categories (slug, name_fr, name_en, icon, sort_order, description_fr, description_en, is_active)
  values (p_slug, p_fr, p_en, p_icon, p_sort, p_desc_fr, p_desc_en, true)
  on conflict (slug) do update set
    sort_order = excluded.sort_order,
    is_active = true,
    description_fr = coalesce(public.categories.description_fr, excluded.description_fr),
    description_en = coalesce(public.categories.description_en, excluded.description_en);
end $$;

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

-- Reusable field blocks
create or replace function pg_temp.identity(p_service text, p_sort int, p_who_fr text default 'du titulaire', p_who_en text default 'of the holder')
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'full_name', 'short_text', 'Nom(s) et prénom(s) ' || p_who_fr, 'Full name ' || p_who_en, true, p_sort,
    'Exactement comme sur l’acte de naissance, sans abréviation.', 'Exactly as on the birth certificate, without abbreviations.');
  perform pg_temp.req(p_service, 'birth_date', 'date', 'Date de naissance', 'Date of birth', true, p_sort + 1);
  perform pg_temp.req(p_service, 'birth_place', 'short_text', 'Lieu de naissance (ville / commune)', 'Place of birth (town / council)', true, p_sort + 2);
  perform pg_temp.req(p_service, 'birth_department', 'select', 'Département de naissance', 'Department of birth', true, p_sort + 3,
    'Détermine le tribunal ou le centre d’état civil compétent.', 'Determines the competent court or civil registry.', pg_temp.departments());
end $$;

create or replace function pg_temp.parents(p_service text, p_sort int)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'father_name', 'short_text', 'Nom complet du père', 'Father’s full name', false, p_sort,
    'Tel qu’il figure sur l’acte de naissance (laisser vide s’il n’y figure pas).', 'As shown on the birth certificate (leave empty if not shown).');
  perform pg_temp.req(p_service, 'mother_name', 'short_text', 'Nom complet de la mère', 'Mother’s full name', true, p_sort + 1);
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

create or replace function pg_temp.notes(p_service text, p_sort int)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'notes', 'long_text', 'Précisions ou instructions particulières', 'Additional details or instructions', false, p_sort);
end $$;

-- ============================================================
-- Categories
-- ============================================================
select pg_temp.cat('equivalence-diplome', 'Équivalences & études à l’étranger', 'Equivalences & studies abroad', '🎓', 0,
  'Faites reconnaître vos diplômes camerounais au Canada, en France, en Europe ou aux États-Unis, et préparez votre départ.',
  'Get your Cameroonian diplomas recognised in Canada, France, Europe or the USA, and prepare your departure.');
select pg_temp.cat('etat-civil', 'Actes d’état civil', 'Civil status records', '📜', 1,
  'Copies et duplicatas d’actes de naissance, de mariage et de décès, jugements supplétifs et rectifications.',
  'Copies and duplicates of birth, marriage and death certificates, late-registration judgments and corrections.');
select pg_temp.cat('judiciaire', 'Documents judiciaires', 'Judicial documents', '⚖️', 2,
  'Casier judiciaire, certificat de nationalité et copies de jugements délivrés par les tribunaux.',
  'Criminal record extracts, nationality certificates and court judgment copies.');
select pg_temp.cat('legalisation', 'Légalisation & certification', 'Legalisation & certification', '🏛️', 3,
  'Copies certifiées, légalisation de diplômes, MINREX et ambassades : la chaîne complète pour vos documents destinés à l’étranger.',
  'Certified copies, diploma legalisation, MINREX and embassies: the full chain for documents used abroad.');
select pg_temp.cat('identite-voyage', 'Identité & voyage', 'Identity & travel', '✈️', 4,
  'Passeport, CNI, dossiers de visa, rendez-vous, réservations et attestations de prise en charge.',
  'Passport, national ID, visa files, appointments, bookings and sponsorship letters.');
select pg_temp.cat('traduction', 'Traduction officielle', 'Official translation', '🌐', 5,
  'Traductions certifiées par traducteur agréé, acceptées par les administrations et les ambassades.',
  'Certified translations by an approved translator, accepted by administrations and embassies.');

-- Legacy demo content is retired (kept for existing orders, hidden from customers).
update public.categories set is_active = false where slug = 'obtention';
update public.services s set is_active = false
  from public.service_sections sec, public.categories c
  where s.section_id = sec.id and sec.category_id = c.id
    and s.slug is null
    and c.slug in ('obtention', 'legalisation', 'traduction', 'equivalence-diplome');
update public.service_sections sec set is_active = false
  from public.categories c
  where sec.category_id = c.id
    and sec.slug is null
    and c.slug in ('obtention', 'legalisation', 'traduction', 'equivalence-diplome');

-- ============================================================
-- 1. Équivalences & études à l'étranger
-- ============================================================
select pg_temp.sec('equivalence-diplome', 'eq-orientation', 'Orientation', 'Guidance', 0,
  'Vous ne savez pas quelle évaluation demander ? Commencez ici.', 'Not sure which evaluation you need? Start here.');
select pg_temp.sec('equivalence-diplome', 'eq-preparation', 'Préparer son dossier au Cameroun', 'Prepare your file in Cameroon', 1,
  'Les organismes étrangers exigent des documents authentiques, souvent envoyés directement par l’établissement.',
  'Foreign bodies require authentic documents, often sent directly by the institution.');
select pg_temp.sec('equivalence-diplome', 'eq-canada', 'Canada', 'Canada', 2,
  'EDE/ECA pour l’immigration (IRCC), évaluation comparative du Québec et ordres professionnels.',
  'ECA for immigration (IRCC), Québec comparative evaluation and professional regulators.');
select pg_temp.sec('equivalence-diplome', 'eq-france', 'France', 'France', 3,
  'Attestation de comparabilité ENIC-NARIC et procédure Études en France.', 'ENIC-NARIC comparability statement and Études en France procedure.');
select pg_temp.sec('equivalence-diplome', 'eq-europe', 'Autres pays d’Europe', 'Other European countries', 4);
select pg_temp.sec('equivalence-diplome', 'eq-usa', 'États-Unis', 'United States', 5);
select pg_temp.sec('equivalence-diplome', 'eq-cameroun', 'Diplôme étranger au Cameroun', 'Foreign diploma in Cameroon', 6,
  'Faire reconnaître au Cameroun un diplôme obtenu à l’étranger.', 'Get a diploma obtained abroad recognised in Cameroon.');

select pg_temp.svc('eq-orientation', 'equivalence-consultation', jsonb_build_object(
  'name_fr', 'Consultation d’orientation équivalence & études', 'name_en', 'Equivalence & study-abroad guidance session',
  'desc_fr', 'Entretien de 30 minutes (WhatsApp ou visio) : quel organisme, quels documents, quel ordre, quel budget et quels délais pour votre projet.',
  'desc_en', '30-minute session (WhatsApp or video): which body, which documents, in what order, what budget and timeline for your plan.',
  'price', 10000, 'days_min', 1, 'days_max', 3, 'featured', true, 'sort', 0));
select pg_temp.req('equivalence-consultation', 'destination', 'select', 'Pays visé', 'Target country', true, 0, null, null,
  pg_temp.opts('canada|Canada (hors Québec)|Canada (outside Québec)', 'quebec|Québec', 'france|France', 'belgium|Belgique|Belgium',
               'germany|Allemagne|Germany', 'uk|Royaume-Uni|United Kingdom', 'usa|États-Unis|United States', 'cameroon|Cameroun|Cameroon', 'undecided|Pas encore décidé|Not decided yet'));
select pg_temp.req('equivalence-consultation', 'purpose', 'select', 'Objectif', 'Goal', true, 1, null, null,
  pg_temp.opts('immigration|Immigration permanente|Permanent immigration', 'studies|Poursuite d’études|Further studies', 'work|Emploi|Employment',
               'licensing|Exercer une profession réglementée|Practise a regulated profession'));
select pg_temp.req('equivalence-consultation', 'highest_diploma', 'short_text', 'Diplôme le plus élevé (intitulé, établissement, année)', 'Highest diploma (title, institution, year)', true, 2);
select pg_temp.req('equivalence-consultation', 'availability', 'short_text', 'Disponibilités pour l’entretien', 'Availability for the session', true, 3,
  'Ex. : en semaine après 17 h', 'E.g. weekdays after 5 pm');
select pg_temp.notes('equivalence-consultation', 4);

select pg_temp.svc('eq-preparation', 'releves-officiels-pli-scelle', jsonb_build_object(
  'name_fr', 'Relevés officiels et envoi sous pli scellé', 'name_en', 'Official transcripts sent in a sealed envelope',
  'desc_fr', 'Nous retirons vos relevés de notes et attestations auprès de votre établissement, les faisons sceller et signer, puis les expédions à l’organisme (WES, université…). Exigé par la plupart des évaluateurs.',
  'desc_en', 'We collect your transcripts and certificates from your institution, have them sealed and signed, and ship them to the body (WES, university…). Required by most evaluators.',
  'price', 30000, 'days_min', 10, 'days_max', 30,
  'authority_fr', 'Université / établissement émetteur', 'authority_en', 'Issuing university / institution',
  'ext_fr', 'Frais d’établissement éventuels et envoi international (DHL / EMS) facturés en sus selon la destination.',
  'ext_en', 'Any institution fees and international shipping (DHL / EMS) are billed separately depending on the destination.',
  'featured', true, 'sort', 0));
select pg_temp.identity('releves-officiels-pli-scelle', 0);
select pg_temp.req('releves-officiels-pli-scelle', 'institution', 'short_text', 'Établissement (et faculté / école)', 'Institution (and faculty / school)', true, 4);
select pg_temp.req('releves-officiels-pli-scelle', 'study_years', 'short_text', 'Années d’études et diplômes concernés', 'Years of study and diplomas concerned', true, 5,
  'Ex. : Licence 2016-2019, Master 2019-2021', 'E.g. Bachelor 2016-2019, Master 2019-2021');
select pg_temp.req('releves-officiels-pli-scelle', 'matricule', 'short_text', 'Matricule étudiant', 'Student ID number', false, 6);
select pg_temp.req('releves-officiels-pli-scelle', 'recipient', 'long_text', 'Destinataire (organisme, adresse complète, référence de dossier)', 'Recipient (body, full address, file reference)', true, 7,
  'Ex. : WES, référence 1234567, adresse figurant dans votre compte WES.', 'E.g. WES, reference 1234567, address shown in your WES account.');
select pg_temp.req('releves-officiels-pli-scelle', 'diplomas', 'file_multi', 'Copies des diplômes et relevés', 'Copies of diplomas and transcripts', true, 8, null, null, null, 10);
select pg_temp.id_doc('releves-officiels-pli-scelle', 9);
select pg_temp.procuration('releves-officiels-pli-scelle', 10);
select pg_temp.notes('releves-officiels-pli-scelle', 11);

select pg_temp.svc('eq-preparation', 'authentification-diplome', jsonb_build_object(
  'name_fr', 'Authentification de diplôme camerounais', 'name_en', 'Cameroonian diploma authentication',
  'desc_fr', 'Suivi de la demande d’authentification auprès de l’autorité émettrice (MINESUP, Office du Baccalauréat, GCE Board, université). Ces autorités répondent aux demandes émanant d’un organisme ou d’un employeur : nous constituons et suivons le dossier.',
  'desc_en', 'Follow-up of the authentication request with the issuing authority (MINESUP, Office du Baccalauréat, GCE Board, university). These authorities answer requests made by an organisation or employer: we prepare and follow the file.',
  'price', 15000, 'days_min', 15, 'days_max', 45,
  'authority_fr', 'MINESUP / Office du Baccalauréat / GCE Board / université', 'authority_en', 'MINESUP / Office du Baccalauréat / GCE Board / university',
  'sort', 1));
select pg_temp.identity('authentification-diplome', 0);
select pg_temp.req('authentification-diplome', 'diploma_level', 'select', 'Diplôme à authentifier', 'Diploma to authenticate', true, 4, null, null,
  pg_temp.opts('bac|Baccalauréat', 'gce_al|GCE Advanced Level', 'bts_hnd|BTS / HND', 'licence|Licence / Bachelor', 'master|Master', 'doctorate|Doctorat / PhD', 'engineer|Diplôme d’ingénieur|Engineering degree', 'other|Autre|Other'));
select pg_temp.req('authentification-diplome', 'diploma_details', 'short_text', 'Intitulé, établissement et année d’obtention', 'Title, institution and year awarded', true, 5);
select pg_temp.req('authentification-diplome', 'requesting_body', 'short_text', 'Organisme ou employeur demandeur', 'Requesting organisation or employer', true, 6);
select pg_temp.req('authentification-diplome', 'diploma_copy', 'file_multi', 'Copie du diplôme (et du relevé)', 'Copy of the diploma (and transcript)', true, 7);
select pg_temp.req('authentification-diplome', 'request_letter', 'file_pdf', 'Demande ou formulaire de l’organisme', 'Request letter or form from the organisation', false, 8);
select pg_temp.id_doc('authentification-diplome', 9);
select pg_temp.procuration('authentification-diplome', 10);

select pg_temp.svc('eq-preparation', 'duplicata-diplome', jsonb_build_object(
  'name_fr', 'Duplicata, attestation de réussite ou de non-délivrance de diplôme', 'name_en', 'Diploma duplicate, pass certificate or non-issuance certificate',
  'desc_fr', 'En cas de diplôme perdu, non encore édité ou endommagé : demande auprès de l’autorité émettrice.',
  'desc_en', 'For a lost, not-yet-printed or damaged diploma: request to the issuing authority.',
  'price', 15000, 'official', 1000, 'days_min', 15, 'days_max', 60,
  'authority_fr', 'MINESUP (DCAA) / Office du Baccalauréat / GCE Board / université', 'authority_en', 'MINESUP (DCAA) / Office du Baccalauréat / GCE Board / university',
  'sort', 2));
select pg_temp.identity('duplicata-diplome', 0);
select pg_temp.req('duplicata-diplome', 'document_type', 'select', 'Document demandé', 'Requested document', true, 4, null, null,
  pg_temp.opts('duplicate|Duplicata de diplôme|Diploma duplicate', 'pass_certificate|Attestation de réussite|Pass certificate',
               'non_issuance|Attestation de non-délivrance|Non-issuance certificate', 'correction|Correction d’erreur sur le diplôme|Correction of an error on the diploma'));
select pg_temp.req('duplicata-diplome', 'diploma_details', 'short_text', 'Diplôme, session / année et centre ou établissement', 'Diploma, session / year and centre or institution', true, 5);
select pg_temp.req('duplicata-diplome', 'candidate_number', 'short_text', 'Numéro de candidat / matricule', 'Candidate number / student ID', false, 6);
select pg_temp.req('duplicata-diplome', 'supporting_docs', 'file_multi', 'Justificatifs (relevé, ancienne copie, déclaration de perte…)', 'Supporting documents (transcript, old copy, loss report…)', true, 7);
select pg_temp.id_doc('duplicata-diplome', 8);
select pg_temp.procuration('duplicata-diplome', 9);

-- Shared fields for foreign evaluations
create or replace function pg_temp.evaluation_fields(p_service text, p_reference_label_fr text, p_reference_label_en text)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'full_name', 'short_text', 'Nom(s) et prénom(s)', 'Full name', true, 0,
    'Exactement comme sur le passeport.', 'Exactly as on the passport.');
  perform pg_temp.req(p_service, 'birth_date', 'date', 'Date de naissance', 'Date of birth', true, 1);
  perform pg_temp.req(p_service, 'diplomas_list', 'long_text', 'Diplômes à évaluer', 'Diplomas to evaluate', true, 3,
    'Une ligne par diplôme : intitulé, établissement, ville, années d’études, année d’obtention.',
    'One line per diploma: title, institution, city, years of study, year awarded.');
  perform pg_temp.req(p_service, 'reference', 'short_text', p_reference_label_fr, p_reference_label_en, false, 4,
    'Si vous avez déjà ouvert un dossier en ligne.', 'If you already opened an online file.');
  perform pg_temp.req(p_service, 'diplomas', 'file_multi', 'Copies des diplômes', 'Copies of diplomas', true, 5, null, null, null, 10);
  perform pg_temp.req(p_service, 'transcripts', 'file_multi', 'Relevés de notes de toutes les années', 'Transcripts for every year', true, 6, null, null, null, 10);
  perform pg_temp.req(p_service, 'passport', 'file_multi', 'Passeport (page d’identité) ou CNI', 'Passport (identity page) or national ID', true, 7);
  perform pg_temp.req(p_service, 'name_change', 'file_multi', 'Justificatif de changement de nom (acte de mariage…)', 'Proof of name change (marriage certificate…)', false, 8,
    'Seulement si le nom diffère entre vos diplômes et votre passeport.', 'Only if the name differs between your diplomas and passport.');
  perform pg_temp.notes(p_service, 9);
end $$;

select pg_temp.svc('eq-canada', 'eca-wes-canada', jsonb_build_object(
  'name_fr', 'Évaluation des diplômes (EDE / ECA) — WES Canada', 'name_en', 'Educational Credential Assessment (ECA) — WES Canada',
  'desc_fr', 'Pour Entrée express et les programmes d’immigration d’IRCC. Ouverture et suivi du dossier WES, préparation des pièces et coordination de l’envoi des relevés par votre établissement.',
  'desc_en', 'For Express Entry and IRCC immigration programmes. We open and follow your WES file, prepare the documents and coordinate the transcripts sent by your institution.',
  'price', 35000, 'mode', 'per_unit', 'unit_fr', 'diplôme', 'unit_en', 'diploma', 'included', 1, 'unit_price', 15000, 'max_units', 10,
  'days_min', 35, 'days_max', 90, 'authority_fr', 'World Education Services (WES), organisme désigné par IRCC', 'authority_en', 'World Education Services (WES), IRCC-designated',
  'ext_fr', 'Frais WES (environ 220–250 CAD + envoi) payés directement à WES par carte bancaire.',
  'ext_en', 'WES fees (about CAD 220–250 + shipping) paid directly to WES by bank card.',
  'featured', true, 'sort', 0));
select pg_temp.evaluation_fields('eca-wes-canada', 'Numéro de référence WES', 'WES reference number');
select pg_temp.req('eca-wes-canada', 'purpose', 'select', 'Programme visé', 'Target programme', true, 2, null, null,
  pg_temp.opts('express_entry|Entrée express (fédéral)|Express Entry (federal)', 'pnp|Programme des candidats des provinces (PCP)|Provincial Nominee Program (PNP)',
               'other_ircc|Autre programme IRCC|Other IRCC programme'));

select pg_temp.svc('eq-canada', 'eca-autres-organismes', jsonb_build_object(
  'name_fr', 'EDE / ECA — autres organismes désignés (ICAS, IQAS, CES, ICES)', 'name_en', 'ECA — other designated bodies (ICAS, IQAS, CES, ICES)',
  'desc_fr', 'Même démarche qu’avec WES, auprès de l’organisme de votre choix ou exigé par votre province.',
  'desc_en', 'Same process as with WES, with the body of your choice or the one required by your province.',
  'price', 35000, 'mode', 'per_unit', 'unit_fr', 'diplôme', 'unit_en', 'diploma', 'included', 1, 'unit_price', 15000, 'max_units', 10,
  'days_min', 45, 'days_max', 120, 'authority_fr', 'Organisme désigné par IRCC', 'authority_en', 'IRCC-designated organisation',
  'ext_fr', 'Frais de l’organisme (environ 200–300 CAD) payés directement à l’organisme.', 'ext_en', 'Body fees (about CAD 200–300) paid directly to the body.',
  'sort', 1));
select pg_temp.evaluation_fields('eca-autres-organismes', 'Numéro de dossier de l’organisme', 'Body file number');
select pg_temp.req('eca-autres-organismes', 'body', 'select', 'Organisme', 'Body', true, 2, null, null,
  pg_temp.opts('icas|ICAS', 'iqas|IQAS (Alberta)', 'ces|CES (Université de Toronto)|CES (University of Toronto)', 'ices|ICES (BCIT)'));

select pg_temp.svc('eq-canada', 'evaluation-comparative-quebec', jsonb_build_object(
  'name_fr', 'Évaluation comparative des études hors Québec (MIFI)', 'name_en', 'Québec comparative evaluation of studies (MIFI)',
  'desc_fr', 'Document du ministère de l’Immigration, de la Francisation et de l’Intégration utilisé par les employeurs et certains programmes québécois.',
  'desc_en', 'Document from Québec’s immigration ministry used by employers and some Québec programmes.',
  'price', 35000, 'mode', 'per_unit', 'unit_fr', 'diplôme', 'unit_en', 'diploma', 'included', 1, 'unit_price', 15000, 'max_units', 10,
  'days_min', 60, 'days_max', 150, 'authority_fr', 'Ministère de l’Immigration, de la Francisation et de l’Intégration (MIFI)', 'authority_en', 'Québec Ministry of Immigration (MIFI)',
  'ext_fr', 'Frais du MIFI payés directement au ministère (tarif en vigueur).', 'ext_en', 'MIFI fees paid directly to the ministry (current rate).',
  'sort', 2));
select pg_temp.evaluation_fields('evaluation-comparative-quebec', 'Numéro de dossier MIFI', 'MIFI file number');
select pg_temp.req('evaluation-comparative-quebec', 'purpose', 'select', 'Objectif', 'Goal', true, 2, null, null,
  pg_temp.opts('employment|Emploi au Québec|Employment in Québec', 'immigration|Immigration au Québec|Immigration to Québec', 'other|Autre|Other'));

select pg_temp.svc('eq-canada', 'reconnaissance-professionnelle-canada', jsonb_build_object(
  'name_fr', 'Reconnaissance professionnelle au Canada (professions réglementées)', 'name_en', 'Professional recognition in Canada (regulated professions)',
  'desc_fr', 'Médecins (MCC), pharmaciens (PEBC), infirmiers, ingénieurs, enseignants… : chaque ordre a sa procédure. Nous étudions votre cas et établissons un devis.',
  'desc_en', 'Physicians (MCC), pharmacists (PEBC), nurses, engineers, teachers…: each regulator has its own process. We review your case and send a quote.',
  'mode', 'quote', 'days_min', 30, 'days_max', 180, 'authority_fr', 'Ordre professionnel ou organisme de la profession', 'authority_en', 'Professional regulator',
  'sort', 3));
select pg_temp.evaluation_fields('reconnaissance-professionnelle-canada', 'Numéro de dossier existant', 'Existing file number');
select pg_temp.req('reconnaissance-professionnelle-canada', 'profession', 'select', 'Profession', 'Profession', true, 2, null, null,
  pg_temp.opts('physician|Médecin (MCC)|Physician (MCC)', 'pharmacist|Pharmacien (PEBC)|Pharmacist (PEBC)', 'nurse|Infirmier(ère)|Nurse',
               'engineer|Ingénieur|Engineer', 'teacher|Enseignant|Teacher', 'architect|Architecte (CACB)|Architect (CACB)', 'other|Autre|Other'));
select pg_temp.req('reconnaissance-professionnelle-canada', 'province', 'short_text', 'Province visée', 'Target province', false, 2);

select pg_temp.svc('eq-france', 'enic-naric-france', jsonb_build_object(
  'name_fr', 'Attestation de comparabilité ENIC-NARIC France', 'name_en', 'ENIC-NARIC France comparability statement',
  'desc_fr', 'Situe votre diplôme par rapport au système français (emploi, concours, poursuite d’études). Dépôt en ligne sur la plateforme de France Éducation international et suivi du dossier.',
  'desc_en', 'Places your diploma within the French system (jobs, competitive exams, further studies). Online filing on France Éducation international’s platform and follow-up.',
  'price', 30000, 'mode', 'per_unit', 'unit_fr', 'diplôme', 'unit_en', 'diploma', 'included', 1, 'unit_price', 12000, 'max_units', 10,
  'days_min', 90, 'days_max', 180, 'authority_fr', 'France Éducation international (centre ENIC-NARIC France)', 'authority_en', 'France Éducation international (ENIC-NARIC France)',
  'ext_fr', 'Frais de l’ENIC-NARIC (dépôt puis instruction si recevable, tarif en vigueur) payés directement en ligne.',
  'ext_en', 'ENIC-NARIC fees (filing, then review if admissible, current rate) paid directly online.',
  'featured', true, 'sort', 0));
select pg_temp.evaluation_fields('enic-naric-france', 'Numéro de dossier ENIC-NARIC', 'ENIC-NARIC file number');
select pg_temp.req('enic-naric-france', 'purpose', 'select', 'Objectif en France', 'Goal in France', true, 2, null, null,
  pg_temp.opts('employment|Emploi|Employment', 'exam|Concours|Competitive exam', 'studies|Poursuite d’études|Further studies', 'other|Autre|Other'));
select pg_temp.req('enic-naric-france', 'translations', 'file_multi', 'Traductions en français (documents rédigés en anglais)', 'French translations (documents written in English)', false, 7,
  'Pour les diplômes anglophones (GCE, Bachelor…). Commandez-les dans « Traduction officielle » si besoin.',
  'For English-language diplomas (GCE, Bachelor…). Order them under “Official translation” if needed.');

select pg_temp.svc('eq-france', 'campus-france-etudes', jsonb_build_object(
  'name_fr', 'Procédure Études en France (Campus France Cameroun)', 'name_en', 'Études en France procedure (Campus France Cameroon)',
  'desc_fr', 'Création et vérification de votre dossier Études en France : choix des formations, pièces, lettres de motivation, préparation de l’entretien.',
  'desc_en', 'Creation and review of your Études en France file: programme choices, documents, motivation letters, interview preparation.',
  'price', 30000, 'days_min', 5, 'days_max', 15, 'authority_fr', 'Campus France Cameroun', 'authority_en', 'Campus France Cameroon',
  'ext_fr', 'Frais de dossier Campus France et frais de visa payés directement par l’étudiant.', 'ext_en', 'Campus France file fees and visa fees paid directly by the student.',
  'featured', true, 'sort', 1));
select pg_temp.req('campus-france-etudes', 'full_name', 'short_text', 'Nom(s) et prénom(s)', 'Full name', true, 0, 'Exactement comme sur le passeport.', 'Exactly as on the passport.');
select pg_temp.req('campus-france-etudes', 'target_level', 'select', 'Niveau visé', 'Target level', true, 1, null, null,
  pg_temp.opts('l1|Licence 1 (après le Bac)|First year bachelor (after Bac)', 'l2l3|Licence 2 / 3', 'master|Master', 'doctorate|Doctorat|Doctorate', 'bts_but|BTS / BUT', 'engineering|École d’ingénieurs / de commerce|Engineering / business school'));
select pg_temp.req('campus-france-etudes', 'programmes', 'long_text', 'Formations envisagées', 'Programmes considered', true, 2,
  'Établissements et intitulés, si déjà identifiés.', 'Institutions and programme titles, if already identified.');
select pg_temp.req('campus-france-etudes', 'academic_docs', 'file_multi', 'Diplômes et relevés de notes', 'Diplomas and transcripts', true, 3, null, null, null, 10);
select pg_temp.req('campus-france-etudes', 'passport', 'file_multi', 'Passeport (page d’identité)', 'Passport (identity page)', true, 4);
select pg_temp.req('campus-france-etudes', 'language_test', 'file_multi', 'Test de français (TCF, DELF/DALF) si disponible', 'French test (TCF, DELF/DALF) if available', false, 5);
select pg_temp.req('campus-france-etudes', 'cv_letters', 'file_multi', 'CV et lettres de motivation (brouillons acceptés)', 'CV and motivation letters (drafts accepted)', false, 6);
select pg_temp.notes('campus-france-etudes', 7);

select pg_temp.svc('eq-europe', 'equivalence-belgique', jsonb_build_object(
  'name_fr', 'Équivalence de diplôme — Belgique (Fédération Wallonie-Bruxelles)', 'name_en', 'Diploma equivalence — Belgium (Wallonia-Brussels Federation)',
  'desc_fr', 'Préparation et dépôt de la demande d’équivalence, obligatoire pour certaines inscriptions et professions en Belgique francophone.',
  'desc_en', 'Preparation and filing of the equivalence request, required for some enrolments and professions in French-speaking Belgium.',
  'price', 35000, 'mode', 'per_unit', 'unit_fr', 'diplôme', 'unit_en', 'diploma', 'included', 1, 'unit_price', 15000, 'max_units', 5,
  'days_min', 60, 'days_max', 150, 'authority_fr', 'Service des équivalences, Fédération Wallonie-Bruxelles', 'authority_en', 'Equivalence office, Wallonia-Brussels Federation',
  'ext_fr', 'Frais administratifs belges payés directement (tarif en vigueur). Copies légalisées et traductions éventuelles en sus.',
  'ext_en', 'Belgian administrative fees paid directly (current rate). Legalised copies and translations billed separately if needed.',
  'sort', 0));
select pg_temp.evaluation_fields('equivalence-belgique', 'Numéro de dossier', 'File number');
select pg_temp.req('equivalence-belgique', 'purpose', 'select', 'Objectif', 'Goal', true, 2, null, null,
  pg_temp.opts('studies|Inscription aux études|University enrolment', 'employment|Emploi|Employment', 'other|Autre|Other'));

select pg_temp.svc('eq-europe', 'zab-allemagne', jsonb_build_object(
  'name_fr', 'Statement of Comparability — Allemagne (ZAB)', 'name_en', 'Statement of Comparability — Germany (ZAB)',
  'desc_fr', 'Vérification préalable dans la base anabin, puis demande en ligne auprès de la ZAB. Utile pour l’emploi et le visa de travail en Allemagne.',
  'desc_en', 'Pre-check in the anabin database, then online application to the ZAB. Useful for jobs and work visas in Germany.',
  'price', 35000, 'mode', 'per_unit', 'unit_fr', 'diplôme', 'unit_en', 'diploma', 'included', 1, 'unit_price', 15000, 'max_units', 5,
  'days_min', 60, 'days_max', 120, 'authority_fr', 'Zentralstelle für ausländisches Bildungswesen (ZAB)', 'authority_en', 'Central Office for Foreign Education (ZAB)',
  'ext_fr', 'Frais ZAB (environ 200 € par demande, tarif en vigueur) payés directement à la ZAB.', 'ext_en', 'ZAB fees (about €200 per application, current rate) paid directly to the ZAB.',
  'sort', 1));
select pg_temp.evaluation_fields('zab-allemagne', 'Numéro de dossier ZAB', 'ZAB file number');
select pg_temp.req('zab-allemagne', 'purpose', 'select', 'Objectif', 'Goal', true, 2, null, null,
  pg_temp.opts('work_visa|Visa de travail / Carte bleue UE|Work visa / EU Blue Card', 'employment|Emploi|Employment', 'studies|Études|Studies'));

select pg_temp.svc('eq-europe', 'uk-enic', jsonb_build_object(
  'name_fr', 'Statement of Comparability — Royaume-Uni (UK ENIC)', 'name_en', 'Statement of Comparability — United Kingdom (UK ENIC)',
  'desc_fr', 'Comparaison officielle de votre diplôme avec le système britannique (emploi, études, visa).',
  'desc_en', 'Official comparison of your diploma with the UK system (jobs, studies, visa).',
  'price', 30000, 'mode', 'per_unit', 'unit_fr', 'diplôme', 'unit_en', 'diploma', 'included', 1, 'unit_price', 12000, 'max_units', 5,
  'days_min', 15, 'days_max', 45, 'authority_fr', 'UK ENIC', 'authority_en', 'UK ENIC',
  'ext_fr', 'Frais UK ENIC payés directement en ligne (tarif en vigueur).', 'ext_en', 'UK ENIC fees paid directly online (current rate).',
  'sort', 2));
select pg_temp.evaluation_fields('uk-enic', 'Numéro de dossier UK ENIC', 'UK ENIC reference');
select pg_temp.req('uk-enic', 'purpose', 'select', 'Objectif', 'Goal', true, 2, null, null,
  pg_temp.opts('visa|Visa (Skilled Worker, études…)|Visa (Skilled Worker, study…)', 'employment|Emploi|Employment', 'studies|Études|Studies'));

select pg_temp.svc('eq-usa', 'evaluation-usa', jsonb_build_object(
  'name_fr', 'Évaluation de diplômes — États-Unis (WES, ECE…)', 'name_en', 'Credential evaluation — United States (WES, ECE…)',
  'desc_fr', 'Évaluation « document par document » ou « cours par cours » pour les universités, employeurs et autorités américaines.',
  'desc_en', 'Document-by-document or course-by-course evaluation for US universities, employers and authorities.',
  'price', 35000, 'mode', 'per_unit', 'unit_fr', 'diplôme', 'unit_en', 'diploma', 'included', 1, 'unit_price', 15000, 'max_units', 10,
  'days_min', 20, 'days_max', 60, 'authority_fr', 'Organisme membre NACES (WES, ECE…)', 'authority_en', 'NACES member (WES, ECE…)',
  'ext_fr', 'Frais de l’organisme (selon le type d’évaluation) payés directement par carte bancaire.', 'ext_en', 'Body fees (depending on the evaluation type) paid directly by bank card.',
  'sort', 0));
select pg_temp.evaluation_fields('evaluation-usa', 'Numéro de référence', 'Reference number');
select pg_temp.req('evaluation-usa', 'evaluation_type', 'select', 'Type d’évaluation', 'Evaluation type', true, 2, 'Les universités demandent souvent « cours par cours ».', 'Universities often ask for course-by-course.',
  pg_temp.opts('document|Document par document|Document-by-document', 'course|Cours par cours (avec moyenne)|Course-by-course (with GPA)', 'unsure|Je ne sais pas|Not sure'));

select pg_temp.svc('eq-cameroun', 'equivalence-minesup', jsonb_build_object(
  'name_fr', 'Équivalence d’un diplôme étranger au Cameroun (MINESUP)', 'name_en', 'Equivalence of a foreign diploma in Cameroon (MINESUP)',
  'desc_fr', 'Constitution et dépôt du dossier auprès de la Commission nationale des équivalences : demande, authentification du diplôme, examen par la commission, délivrance.',
  'desc_en', 'Preparation and filing with the National Equivalence Commission: request, diploma authentication, commission review, issuance.',
  'price', 25000, 'official', 1000, 'days_min', 60, 'days_max', 180,
  'authority_fr', 'MINESUP — Commission nationale des équivalences', 'authority_en', 'MINESUP — National Equivalence Commission',
  'ext_fr', 'L’authentification du diplôme auprès de l’établissement étranger peut entraîner des frais supplémentaires.',
  'ext_en', 'Authenticating the diploma with the foreign institution may involve additional fees.',
  'sort', 0));
select pg_temp.identity('equivalence-minesup', 0);
select pg_temp.req('equivalence-minesup', 'foreign_diploma', 'short_text', 'Diplôme étranger (intitulé, établissement, pays, année)', 'Foreign diploma (title, institution, country, year)', true, 4);
select pg_temp.req('equivalence-minesup', 'purpose', 'select', 'Objectif', 'Goal', true, 5, null, null,
  pg_temp.opts('public_service|Fonction publique / concours|Civil service / exams', 'studies|Poursuite d’études|Further studies', 'employment|Emploi privé|Private employment', 'other|Autre|Other'));
select pg_temp.req('equivalence-minesup', 'diploma', 'file_multi', 'Diplôme étranger', 'Foreign diploma', true, 6);
select pg_temp.req('equivalence-minesup', 'transcripts', 'file_multi', 'Relevés de notes', 'Transcripts', true, 7, null, null, null, 10);
select pg_temp.req('equivalence-minesup', 'bac', 'file_multi', 'Baccalauréat ou GCE A-Level', 'Baccalauréat or GCE A-Level', true, 8);
select pg_temp.req('equivalence-minesup', 'birth_certificate', 'file_multi', 'Acte de naissance', 'Birth certificate', true, 9);
select pg_temp.id_doc('equivalence-minesup', 10);
select pg_temp.procuration('equivalence-minesup', 11);

-- ============================================================
-- 2. Actes d'état civil
-- ============================================================
select pg_temp.sec('etat-civil', 'ec-naissance', 'Naissance', 'Birth', 0);
select pg_temp.sec('etat-civil', 'ec-famille', 'Mariage & situation familiale', 'Marriage & family status', 1);
select pg_temp.sec('etat-civil', 'ec-deces', 'Décès', 'Death', 2);
select pg_temp.sec('etat-civil', 'ec-autre', 'Autre demande', 'Other request', 3);

select pg_temp.svc('ec-naissance', 'acte-naissance-copie', jsonb_build_object(
  'name_fr', 'Copie certifiée conforme d’acte de naissance', 'name_en', 'Certified copy of birth certificate',
  'desc_fr', 'Copie délivrée par le centre d’état civil qui détient le registre. Indispensable pour la plupart des démarches (CNI, passeport, concours, visa).',
  'desc_en', 'Copy issued by the civil registry holding the record. Needed for most procedures (ID card, passport, exams, visa).',
  'price', 4000, 'official', 1000, 'mode', 'per_unit', 'unit_fr', 'copie', 'unit_en', 'copy', 'included', 1, 'unit_price', 1500, 'unit_official', 500, 'max_units', 10,
  'days_min', 2, 'days_max', 7, 'express', true, 'express_fee', 4000, 'express_days', 2,
  'authority_fr', 'Centre d’état civil du lieu de naissance (mairie / BUNEC)', 'authority_en', 'Civil registry of the place of birth (council / BUNEC)',
  'featured', true, 'sort', 0));
select pg_temp.identity('acte-naissance-copie', 0);
select pg_temp.parents('acte-naissance-copie', 4);
select pg_temp.req('acte-naissance-copie', 'registry_centre', 'short_text', 'Centre d’état civil d’enregistrement', 'Civil registry where it was registered', false, 6,
  'Ex. : Mairie de Yaoundé 3e. Laissez vide si inconnu.', 'E.g. Yaoundé 3rd council. Leave empty if unknown.');
select pg_temp.req('acte-naissance-copie', 'certificate_number', 'short_text', 'Numéro de l’acte', 'Certificate number', false, 7, 'Accélère la recherche dans le registre.', 'Speeds up the registry search.');
select pg_temp.req('acte-naissance-copie', 'purpose', 'select', 'Motif de la demande', 'Reason for the request', true, 8, null, null, pg_temp.purposes());
select pg_temp.req('acte-naissance-copie', 'old_copy', 'file_multi', 'Ancienne copie de l’acte', 'Old copy of the certificate', false, 9, 'Fortement recommandée.', 'Strongly recommended.');
select pg_temp.id_doc('acte-naissance-copie', 10);
select pg_temp.procuration('acte-naissance-copie', 11, false);

select pg_temp.svc('ec-naissance', 'acte-naissance-duplicata', jsonb_build_object(
  'name_fr', 'Duplicata / copie intégrale d’acte de naissance (BUNEC)', 'name_en', 'Birth certificate duplicate / full copy (BUNEC)',
  'desc_fr', 'Lorsque l’original est perdu mais que l’acte figure au registre : demande du duplicata (paiement des droits via le Trésor public) et retrait au BUNEC.',
  'desc_en', 'When the original is lost but the record exists in the register: duplicate request (duties paid via the Public Treasury) and collection at BUNEC.',
  'price', 6000, 'official', 2000, 'days_min', 5, 'days_max', 15,
  'authority_fr', 'Bureau national de l’état civil (BUNEC)', 'authority_en', 'National Civil Status Bureau (BUNEC)', 'sort', 1));
select pg_temp.identity('acte-naissance-duplicata', 0);
select pg_temp.parents('acte-naissance-duplicata', 4);
select pg_temp.req('acte-naissance-duplicata', 'registry_centre', 'short_text', 'Centre d’état civil d’enregistrement', 'Civil registry where it was registered', true, 6);
select pg_temp.req('acte-naissance-duplicata', 'certificate_number', 'short_text', 'Numéro et date de l’acte', 'Certificate number and date', false, 7);
select pg_temp.req('acte-naissance-duplicata', 'loss_declaration', 'file_multi', 'Déclaration de perte (si disponible)', 'Loss report (if available)', false, 8);
select pg_temp.id_doc('acte-naissance-duplicata', 9);
select pg_temp.procuration('acte-naissance-duplicata', 10);

select pg_temp.svc('ec-naissance', 'jugement-suppletif-naissance', jsonb_build_object(
  'name_fr', 'Jugement supplétif d’acte de naissance', 'name_en', 'Late birth registration judgment (jugement supplétif)',
  'desc_fr', 'Pour une naissance jamais déclarée dans les délais : requête au tribunal, puis établissement de l’acte à la mairie sur la base du jugement. Procédure longue, tarif selon le dossier.',
  'desc_en', 'For a birth never registered in time: petition to the court, then the certificate is drawn up at the council based on the judgment. Lengthy procedure, price depends on the case.',
  'mode', 'quote', 'days_min', 60, 'days_max', 180,
  'authority_fr', 'Tribunal de Première Instance du lieu de naissance, puis centre d’état civil', 'authority_en', 'Court of First Instance of the place of birth, then civil registry',
  'sort', 2));
select pg_temp.identity('jugement-suppletif-naissance', 0, 'de la personne concernée', 'of the person concerned');
select pg_temp.parents('jugement-suppletif-naissance', 4);
select pg_temp.req('jugement-suppletif-naissance', 'witnesses', 'long_text', 'Deux témoins (noms, liens, téléphones)', 'Two witnesses (names, relationship, phone numbers)', true, 6,
  'Personnes majeures ayant connaissance de la naissance.', 'Adults with knowledge of the birth.');
select pg_temp.req('jugement-suppletif-naissance', 'non_registration', 'file_multi', 'Certificat de non-inscription (si déjà obtenu)', 'Certificate of non-registration (if already obtained)', false, 7);
select pg_temp.req('jugement-suppletif-naissance', 'supporting_docs', 'file_multi', 'Autres justificatifs (carnet de vaccination, certificat d’âge apparent…)', 'Other evidence (vaccination card, age assessment certificate…)', false, 8);
select pg_temp.id_doc('jugement-suppletif-naissance', 9, false);
select pg_temp.notes('jugement-suppletif-naissance', 10);

select pg_temp.svc('ec-naissance', 'reconstitution-acte', jsonb_build_object(
  'name_fr', 'Reconstitution d’acte (registre perdu ou détruit)', 'name_en', 'Reconstitution of a certificate (lost or destroyed register)',
  'desc_fr', 'Lorsque le registre lui-même a disparu : procédure judiciaire de reconstitution, puis inscription au registre de reconstitution.',
  'desc_en', 'When the register itself is lost: court reconstitution procedure, then entry in the reconstitution register.',
  'mode', 'quote', 'days_min', 60, 'days_max', 180,
  'authority_fr', 'Tribunal de Première Instance, puis centre d’état civil', 'authority_en', 'Court of First Instance, then civil registry', 'sort', 3));
select pg_temp.identity('reconstitution-acte', 0, 'de la personne concernée', 'of the person concerned');
select pg_temp.parents('reconstitution-acte', 4);
select pg_temp.req('reconstitution-acte', 'old_copy', 'file_multi', 'Ancienne copie de l’acte (si disponible)', 'Old copy of the certificate (if available)', false, 6);
select pg_temp.id_doc('reconstitution-acte', 7);
select pg_temp.notes('reconstitution-acte', 8);

select pg_temp.svc('ec-naissance', 'rectification-acte', jsonb_build_object(
  'name_fr', 'Rectification d’un acte d’état civil', 'name_en', 'Correction of a civil status record',
  'desc_fr', 'Erreur de nom, de date ou de filiation : la rectification se fait uniquement par jugement. Analyse du dossier puis devis.',
  'desc_en', 'Wrong name, date or parentage: corrections can only be made by court judgment. Case review, then quote.',
  'mode', 'quote', 'days_min', 45, 'days_max', 150,
  'authority_fr', 'Tribunal de Première Instance compétent', 'authority_en', 'Competent Court of First Instance', 'sort', 4));
select pg_temp.req('rectification-acte', 'record_type', 'select', 'Acte à rectifier', 'Record to correct', true, 0, null, null,
  pg_temp.opts('birth|Acte de naissance|Birth certificate', 'marriage|Acte de mariage|Marriage certificate', 'death|Acte de décès|Death certificate'));
select pg_temp.req('rectification-acte', 'error_description', 'long_text', 'Erreur constatée et correction souhaitée', 'Error found and correction requested', true, 1);
select pg_temp.req('rectification-acte', 'record_copy', 'file_multi', 'Copie de l’acte à rectifier', 'Copy of the record to correct', true, 2);
select pg_temp.req('rectification-acte', 'evidence', 'file_multi', 'Justificatifs de la bonne information (diplômes, CNI, actes des parents…)', 'Evidence of the correct information (diplomas, ID, parents’ records…)', true, 3, null, null, null, 10);
select pg_temp.id_doc('rectification-acte', 4);

select pg_temp.svc('ec-famille', 'acte-mariage-copie', jsonb_build_object(
  'name_fr', 'Copie certifiée conforme d’acte de mariage', 'name_en', 'Certified copy of marriage certificate',
  'desc_fr', 'Copie délivrée par le centre d’état civil où le mariage a été célébré.', 'desc_en', 'Copy issued by the civil registry where the marriage was celebrated.',
  'price', 4000, 'official', 1000, 'mode', 'per_unit', 'unit_fr', 'copie', 'unit_en', 'copy', 'included', 1, 'unit_price', 1500, 'unit_official', 500, 'max_units', 10,
  'days_min', 2, 'days_max', 7, 'express', true, 'express_fee', 4000, 'express_days', 2,
  'authority_fr', 'Centre d’état civil du lieu du mariage', 'authority_en', 'Civil registry where the marriage took place', 'sort', 0));
select pg_temp.req('acte-mariage-copie', 'spouse_1', 'short_text', 'Nom complet de l’époux', 'Husband’s full name', true, 0);
select pg_temp.req('acte-mariage-copie', 'spouse_2', 'short_text', 'Nom complet de l’épouse (nom de jeune fille)', 'Wife’s full name (maiden name)', true, 1);
select pg_temp.req('acte-mariage-copie', 'marriage_date', 'date', 'Date du mariage', 'Date of marriage', true, 2);
select pg_temp.req('acte-mariage-copie', 'registry_centre', 'short_text', 'Centre d’état civil (mairie) du mariage', 'Civil registry (council) of the marriage', true, 3);
select pg_temp.req('acte-mariage-copie', 'certificate_number', 'short_text', 'Numéro de l’acte', 'Certificate number', false, 4);
select pg_temp.req('acte-mariage-copie', 'purpose', 'select', 'Motif de la demande', 'Reason for the request', true, 5, null, null, pg_temp.purposes());
select pg_temp.req('acte-mariage-copie', 'old_copy', 'file_multi', 'Ancienne copie de l’acte', 'Old copy of the certificate', false, 6);
select pg_temp.id_doc('acte-mariage-copie', 7);

select pg_temp.svc('ec-famille', 'certificat-celibat', jsonb_build_object(
  'name_fr', 'Certificat de célibat / de non-mariage', 'name_en', 'Certificate of single status (non-marriage)',
  'desc_fr', 'Souvent exigé pour un mariage à l’étranger ou un dossier de regroupement familial.', 'desc_en', 'Often required for a marriage abroad or a family reunification file.',
  'price', 6000, 'official', 1500, 'days_min', 3, 'days_max', 10,
  'authority_fr', 'Mairie / centre d’état civil du lieu de naissance ou de résidence', 'authority_en', 'Council / civil registry of the place of birth or residence', 'sort', 1));
select pg_temp.identity('certificat-celibat', 0);
select pg_temp.parents('certificat-celibat', 4);
select pg_temp.req('certificat-celibat', 'residence', 'short_text', 'Ville et quartier de résidence', 'Town and neighbourhood of residence', true, 6);
select pg_temp.req('certificat-celibat', 'birth_certificate', 'file_multi', 'Copie de l’acte de naissance', 'Copy of the birth certificate', true, 7);
select pg_temp.id_doc('certificat-celibat', 8);
select pg_temp.procuration('certificat-celibat', 9);

select pg_temp.svc('ec-famille', 'livret-famille-duplicata', jsonb_build_object(
  'name_fr', 'Duplicata de livret de famille', 'name_en', 'Family record book duplicate',
  'desc_fr', 'En cas de perte ou de détérioration du livret de famille.', 'desc_en', 'If the family record book is lost or damaged.',
  'price', 6000, 'official', 1000, 'days_min', 5, 'days_max', 15,
  'authority_fr', 'Centre d’état civil du lieu du mariage', 'authority_en', 'Civil registry where the marriage took place', 'sort', 2));
select pg_temp.req('livret-famille-duplicata', 'spouses', 'short_text', 'Noms des époux', 'Spouses’ names', true, 0);
select pg_temp.req('livret-famille-duplicata', 'marriage_date', 'date', 'Date du mariage', 'Date of marriage', true, 1);
select pg_temp.req('livret-famille-duplicata', 'registry_centre', 'short_text', 'Centre d’état civil du mariage', 'Civil registry of the marriage', true, 2);
select pg_temp.req('livret-famille-duplicata', 'marriage_certificate', 'file_multi', 'Copie de l’acte de mariage', 'Copy of the marriage certificate', true, 3);
select pg_temp.req('livret-famille-duplicata', 'loss_declaration', 'file_multi', 'Déclaration de perte', 'Loss report', false, 4);
select pg_temp.id_doc('livret-famille-duplicata', 5);

select pg_temp.svc('ec-deces', 'acte-deces-copie', jsonb_build_object(
  'name_fr', 'Copie certifiée conforme d’acte de décès', 'name_en', 'Certified copy of death certificate',
  'desc_fr', 'Nécessaire pour les successions, pensions, assurances et rapatriements.', 'desc_en', 'Needed for inheritance, pensions, insurance and repatriation.',
  'price', 4000, 'official', 1000, 'mode', 'per_unit', 'unit_fr', 'copie', 'unit_en', 'copy', 'included', 1, 'unit_price', 1500, 'unit_official', 500, 'max_units', 10,
  'days_min', 2, 'days_max', 7, 'authority_fr', 'Centre d’état civil du lieu du décès', 'authority_en', 'Civil registry of the place of death', 'sort', 0));
select pg_temp.req('acte-deces-copie', 'deceased_name', 'short_text', 'Nom complet du défunt', 'Full name of the deceased', true, 0);
select pg_temp.req('acte-deces-copie', 'death_date', 'date', 'Date du décès', 'Date of death', true, 1);
select pg_temp.req('acte-deces-copie', 'death_place', 'short_text', 'Lieu du décès et centre d’état civil', 'Place of death and civil registry', true, 2);
select pg_temp.req('acte-deces-copie', 'relationship', 'select', 'Votre lien avec le défunt', 'Your relationship to the deceased', true, 3, null, null,
  pg_temp.opts('child|Enfant|Child', 'spouse|Conjoint(e)|Spouse', 'parent|Parent', 'sibling|Frère / sœur|Sibling', 'other|Autre (ayant droit, notaire…)|Other (heir, notary…)'));
select pg_temp.req('acte-deces-copie', 'old_copy', 'file_multi', 'Ancienne copie de l’acte', 'Old copy of the certificate', false, 4);
select pg_temp.id_doc('acte-deces-copie', 5);

select pg_temp.svc('ec-autre', 'etat-civil-autre', jsonb_build_object(
  'name_fr', 'Autre document d’état civil (sur devis)', 'name_en', 'Other civil status document (on quote)',
  'desc_fr', 'Document non listé ? Décrivez votre besoin : nous revenons vers vous avec un devis sous 24 h ouvrées.',
  'desc_en', 'Document not listed? Describe your need: we reply with a quote within 1 business day.',
  'mode', 'quote', 'sort', 0));
select pg_temp.req('etat-civil-autre', 'request', 'long_text', 'Document recherché et contexte', 'Document needed and context', true, 0);
select pg_temp.req('etat-civil-autre', 'documents', 'file_multi', 'Documents utiles', 'Useful documents', false, 1);

-- ============================================================
-- 3. Documents judiciaires
-- ============================================================
select pg_temp.sec('judiciaire', 'jud-casier', 'Casier judiciaire', 'Criminal record', 0);
select pg_temp.sec('judiciaire', 'jud-nationalite', 'Nationalité', 'Nationality', 1);
select pg_temp.sec('judiciaire', 'jud-jugements', 'Jugements', 'Judgments', 2);

select pg_temp.svc('jud-casier', 'casier-judiciaire-b3', jsonb_build_object(
  'name_fr', 'Extrait de casier judiciaire (Bulletin n°3)', 'name_en', 'Criminal record extract (Bulletin No. 3)',
  'desc_fr', 'Exigé pour l’emploi, les concours, les visas et l’immigration. Délivré par le greffe du tribunal du lieu de naissance, uniquement à l’intéressé ou à son mandataire.',
  'desc_en', 'Required for jobs, exams, visas and immigration. Issued by the court registry of the place of birth, only to the person or their authorised agent.',
  'price', 4500, 'official', 2100, 'days_min', 2, 'days_max', 5, 'express', true, 'express_fee', 4000, 'express_days', 2,
  'authority_fr', 'Greffe du Tribunal de Première Instance du lieu de naissance', 'authority_en', 'Registry of the Court of First Instance of the place of birth',
  'featured', true, 'sort', 0));
select pg_temp.identity('casier-judiciaire-b3', 0);
select pg_temp.parents('casier-judiciaire-b3', 4);
select pg_temp.req('casier-judiciaire-b3', 'marital_status', 'select', 'Situation matrimoniale', 'Marital status', true, 6, null, null,
  pg_temp.opts('single|Célibataire|Single', 'married|Marié(e)|Married', 'divorced|Divorcé(e)|Divorced', 'widowed|Veuf / veuve|Widowed'));
select pg_temp.req('casier-judiciaire-b3', 'profession', 'short_text', 'Profession', 'Occupation', true, 7);
select pg_temp.req('casier-judiciaire-b3', 'residence', 'short_text', 'Ville de résidence', 'Town of residence', true, 8);
select pg_temp.req('casier-judiciaire-b3', 'purpose', 'select', 'Motif de la demande', 'Reason for the request', true, 9, null, null, pg_temp.purposes());
select pg_temp.req('casier-judiciaire-b3', 'birth_certificate', 'file_multi', 'Copie de l’acte de naissance', 'Copy of the birth certificate', true, 10);
select pg_temp.id_doc('casier-judiciaire-b3', 11);
select pg_temp.procuration('casier-judiciaire-b3', 12);

select pg_temp.svc('jud-casier', 'casier-judiciaire-central', jsonb_build_object(
  'name_fr', 'Casier judiciaire — personnes nées à l’étranger', 'name_en', 'Criminal record — people born abroad',
  'desc_fr', 'Pour les Camerounais nés hors du Cameroun et les étrangers : le bulletin est délivré par le service central du casier judiciaire.',
  'desc_en', 'For Cameroonians born outside Cameroon and foreign nationals: the extract is issued by the central criminal record office.',
  'price', 9000, 'official', 2100, 'days_min', 5, 'days_max', 15,
  'authority_fr', 'Ministère de la Justice — casier judiciaire central (Yaoundé)', 'authority_en', 'Ministry of Justice — central criminal record (Yaoundé)', 'sort', 1));
select pg_temp.req('casier-judiciaire-central', 'full_name', 'short_text', 'Nom(s) et prénom(s)', 'Full name', true, 0);
select pg_temp.req('casier-judiciaire-central', 'birth_date', 'date', 'Date de naissance', 'Date of birth', true, 1);
select pg_temp.req('casier-judiciaire-central', 'birth_place', 'short_text', 'Lieu et pays de naissance', 'Place and country of birth', true, 2);
select pg_temp.req('casier-judiciaire-central', 'nationality', 'short_text', 'Nationalité', 'Nationality', true, 3);
select pg_temp.parents('casier-judiciaire-central', 4);
select pg_temp.req('casier-judiciaire-central', 'purpose', 'select', 'Motif de la demande', 'Reason for the request', true, 6, null, null, pg_temp.purposes());
select pg_temp.req('casier-judiciaire-central', 'birth_certificate', 'file_multi', 'Acte de naissance (traduit si nécessaire)', 'Birth certificate (translated if needed)', true, 7);
select pg_temp.id_doc('casier-judiciaire-central', 8);
select pg_temp.procuration('casier-judiciaire-central', 9);

select pg_temp.svc('jud-nationalite', 'certificat-nationalite', jsonb_build_object(
  'name_fr', 'Certificat de nationalité camerounaise', 'name_en', 'Certificate of Cameroonian nationality',
  'desc_fr', 'Exigé pour la première CNI, certains concours et dossiers administratifs. Délivré uniquement par un tribunal.',
  'desc_en', 'Required for a first national ID card, some exams and administrative files. Issued only by a court.',
  'price', 7000, 'official', 2000, 'days_min', 7, 'days_max', 30,
  'authority_fr', 'Tribunal de Première Instance du lieu de naissance ou de résidence', 'authority_en', 'Court of First Instance of the place of birth or residence',
  'featured', true, 'sort', 0));
select pg_temp.identity('certificat-nationalite', 0);
select pg_temp.parents('certificat-nationalite', 4);
select pg_temp.req('certificat-nationalite', 'residence', 'short_text', 'Ville et quartier de résidence', 'Town and neighbourhood of residence', true, 6);
select pg_temp.req('certificat-nationalite', 'birth_certificate', 'file_multi', 'Copie certifiée de l’acte de naissance', 'Certified copy of the birth certificate', true, 7);
select pg_temp.req('certificat-nationalite', 'parent_birth_certificate', 'file_multi', 'Acte de naissance d’un parent camerounais', 'Birth certificate of a Cameroonian parent', false, 8,
  'Obligatoire si vous êtes né(e) hors du Cameroun.', 'Required if you were born outside Cameroon.');
select pg_temp.req('certificat-nationalite', 'photo', 'file_image', 'Photo d’identité (fond blanc)', 'ID photo (white background)', true, 9, null, null, null, 3);
select pg_temp.id_doc('certificat-nationalite', 10, false);
select pg_temp.procuration('certificat-nationalite', 11);

select pg_temp.svc('jud-jugements', 'copie-jugement', jsonb_build_object(
  'name_fr', 'Copie, grosse ou certificat lié à un jugement', 'name_en', 'Copy, engrossment or certificate related to a judgment',
  'desc_fr', 'Divorce, jugement supplétif, hérédité, adoption… : obtention de la copie ou de la grosse au greffe, et des certificats associés (non-appel, non-opposition).',
  'desc_en', 'Divorce, late registration, inheritance, adoption…: obtaining the copy or engrossment from the registry, and related certificates (no appeal, no opposition).',
  'mode', 'quote', 'days_min', 7, 'days_max', 45,
  'authority_fr', 'Greffe de la juridiction ayant rendu la décision', 'authority_en', 'Registry of the court that issued the decision', 'sort', 0));
select pg_temp.req('copie-jugement', 'judgment_type', 'select', 'Type de décision', 'Type of decision', true, 0, null, null,
  pg_temp.opts('divorce|Divorce', 'suppletif|Jugement supplétif|Late registration judgment', 'heredity|Jugement d’hérédité|Inheritance judgment',
               'adoption|Adoption', 'other|Autre|Other'));
select pg_temp.req('copie-jugement', 'document_needed', 'select', 'Document demandé', 'Document needed', true, 1, null, null,
  pg_temp.opts('copy|Copie simple|Plain copy', 'grosse|Grosse / expédition|Engrossment', 'non_appeal|Certificat de non-appel / non-opposition|No-appeal / no-opposition certificate'));
select pg_temp.req('copie-jugement', 'court', 'short_text', 'Juridiction (tribunal, ville)', 'Court (name, town)', true, 2);
select pg_temp.req('copie-jugement', 'reference', 'short_text', 'Numéro et date du jugement', 'Judgment number and date', true, 3);
select pg_temp.req('copie-jugement', 'parties', 'long_text', 'Parties concernées', 'Parties concerned', true, 4);
select pg_temp.id_doc('copie-jugement', 5);
select pg_temp.procuration('copie-jugement', 6);

-- ============================================================
-- 4. Légalisation & certification
-- ============================================================
select pg_temp.sec('legalisation', 'leg-copies', 'Copies certifiées conformes', 'Certified true copies', 0,
  'Certification de photocopies sur présentation de l’original.', 'Certification of photocopies against the original.');
select pg_temp.sec('legalisation', 'leg-diplomes', 'Légalisation de diplômes et relevés', 'Diploma and transcript legalisation', 1,
  'Première étape : la légalisation par l’autorité qui a délivré le document.', 'First step: legalisation by the authority that issued the document.');
select pg_temp.sec('legalisation', 'leg-etranger', 'Documents destinés à l’étranger', 'Documents for use abroad', 2,
  'Le Cameroun n’applique pas l’apostille : autorité émettrice → MINREX → ambassade du pays de destination.',
  'Cameroon does not use the apostille: issuing authority → MINREX → embassy of the destination country.');
select pg_temp.sec('legalisation', 'leg-signature', 'Signatures & actes sous seing privé', 'Signatures & private deeds', 3);

select pg_temp.svc('leg-copies', 'copies-certifiees', jsonb_build_object(
  'name_fr', 'Certification conforme de copies', 'name_en', 'Certified true copies',
  'desc_fr', 'Photocopie et certification conforme de vos documents (diplômes, actes, CNI…) sur présentation des originaux.',
  'desc_en', 'Photocopying and certification of your documents (diplomas, records, ID…) against the originals.',
  'price', 2000, 'official', 500, 'mode', 'per_unit', 'unit_fr', 'document', 'unit_en', 'document', 'included', 1, 'unit_price', 1000, 'unit_official', 500, 'max_units', 30,
  'days_min', 1, 'days_max', 3, 'original', true,
  'authority_fr', 'Mairie ou commissariat', 'authority_en', 'Council or police station', 'sort', 0));
select pg_temp.req('copies-certifiees', 'documents_list', 'long_text', 'Liste des documents et nombre de copies pour chacun', 'List of documents and number of copies for each', true, 0);
select pg_temp.req('copies-certifiees', 'scans', 'file_multi', 'Scans des documents', 'Scans of the documents', true, 1, 'Pour préparer les copies ; les originaux restent à présenter.', 'To prepare the copies; originals must still be presented.', null, 10);

-- Shared fields for diploma legalisation
create or replace function pg_temp.legal_fields(p_service text, p_levels jsonb, p_authority_hint_fr text, p_authority_hint_en text)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'full_name', 'short_text', 'Nom(s) et prénom(s) du titulaire', 'Holder’s full name', true, 0);
  perform pg_temp.req(p_service, 'diploma_level', 'select', 'Diplôme', 'Diploma', true, 1, null, null, p_levels);
  perform pg_temp.req(p_service, 'diploma_details', 'short_text', 'Session / année, centre ou établissement', 'Session / year, centre or institution', true, 2, p_authority_hint_fr, p_authority_hint_en);
  perform pg_temp.req(p_service, 'destination', 'select', 'Pays où le document sera utilisé', 'Country where the document will be used', true, 3, null, null,
    pg_temp.opts('cameroon|Cameroun|Cameroon', 'schengen|Espace Schengen|Schengen area', 'canada|Canada', 'usa|États-Unis|United States', 'uk|Royaume-Uni|United Kingdom', 'other|Autre|Other'));
  perform pg_temp.req(p_service, 'scans', 'file_multi', 'Scans des documents à légaliser', 'Scans of the documents to legalise', true, 4, null, null, null, 10);
  perform pg_temp.id_doc(p_service, 5);
  perform pg_temp.notes(p_service, 6);
end $$;

select pg_temp.svc('leg-diplomes', 'legalisation-diplome-secondaire', jsonb_build_object(
  'name_fr', 'Légalisation de diplôme de l’enseignement secondaire', 'name_en', 'Secondary school diploma legalisation',
  'desc_fr', 'CEP, BEPC, CAP, Probatoire, Baccalauréat (général ou technique).', 'desc_en', 'CEP, BEPC, CAP, Probatoire, Baccalauréat (general or technical).',
  'price', 4000, 'official', 1000, 'mode', 'per_unit', 'unit_fr', 'document', 'unit_en', 'document', 'included', 1, 'unit_price', 3000, 'unit_official', 1000, 'max_units', 10,
  'days_min', 3, 'days_max', 10, 'original', true,
  'authority_fr', 'Office du Baccalauréat / MINESEC (délégation régionale)', 'authority_en', 'Office du Baccalauréat / MINESEC (regional delegation)', 'sort', 0));
select pg_temp.legal_fields('legalisation-diplome-secondaire',
  pg_temp.opts('cep|CEP', 'bepc|BEPC', 'cap|CAP', 'probatoire|Probatoire', 'bac|Baccalauréat', 'other|Autre|Other'),
  'Ex. : Baccalauréat C, session 2018, Lycée de Biyem-Assi', 'E.g. Baccalauréat C, 2018 session, Lycée de Biyem-Assi');

select pg_temp.svc('leg-diplomes', 'legalisation-gce', jsonb_build_object(
  'name_fr', 'Légalisation GCE (O-Level, A-Level) et FSLC', 'name_en', 'GCE (O-Level, A-Level) and FSLC legalisation',
  'desc_fr', 'Certificats du sous-système anglophone.', 'desc_en', 'Certificates of the English-speaking subsystem.',
  'price', 4000, 'official', 1000, 'mode', 'per_unit', 'unit_fr', 'document', 'unit_en', 'document', 'included', 1, 'unit_price', 3000, 'unit_official', 1000, 'max_units', 10,
  'days_min', 5, 'days_max', 15, 'original', true,
  'authority_fr', 'Cameroon GCE Board (Buea)', 'authority_en', 'Cameroon GCE Board (Buea)', 'sort', 1));
select pg_temp.legal_fields('legalisation-gce',
  pg_temp.opts('fslc|First School Leaving Certificate (FSLC)', 'gce_ol|GCE Ordinary Level', 'gce_al|GCE Advanced Level', 'technical|GCE technique|Technical GCE'),
  'Ex. : GCE A-Level, June 2019, centre number…', 'E.g. GCE A-Level, June 2019, centre number…');

select pg_temp.svc('leg-diplomes', 'legalisation-diplome-superieur', jsonb_build_object(
  'name_fr', 'Légalisation de diplôme de l’enseignement supérieur', 'name_en', 'Higher education diploma legalisation',
  'desc_fr', 'BTS, HND, DUT, Licence, Bachelor, Master, Diplôme d’ingénieur, Doctorat/PhD.', 'desc_en', 'BTS, HND, DUT, Licence, Bachelor, Master, Engineering degree, Doctorate/PhD.',
  'price', 5000, 'official', 1000, 'mode', 'per_unit', 'unit_fr', 'document', 'unit_en', 'document', 'included', 1, 'unit_price', 4000, 'unit_official', 1000, 'max_units', 10,
  'days_min', 5, 'days_max', 15, 'original', true,
  'authority_fr', 'Université / institution émettrice (MINESUP pour BTS et HND)', 'authority_en', 'Issuing university / institution (MINESUP for BTS and HND)',
  'featured', true, 'sort', 2));
select pg_temp.legal_fields('legalisation-diplome-superieur',
  pg_temp.opts('bts_hnd|BTS / HND', 'dut|DUT', 'licence|Licence / Bachelor', 'master|Master', 'engineer|Diplôme d’ingénieur|Engineering degree', 'doctorate|Doctorat / PhD|Doctorate / PhD', 'other|Autre|Other'),
  'Ex. : Master en droit, 2021, Université de Douala', 'E.g. Master in Law, 2021, University of Douala');

select pg_temp.svc('leg-diplomes', 'legalisation-releves', jsonb_build_object(
  'name_fr', 'Légalisation de relevés de notes et attestations', 'name_en', 'Transcript and certificate legalisation',
  'desc_fr', 'Relevés de notes, attestations de réussite et d’inscription.', 'desc_en', 'Transcripts, pass certificates and enrolment certificates.',
  'price', 4000, 'official', 1000, 'mode', 'per_unit', 'unit_fr', 'document', 'unit_en', 'document', 'included', 1, 'unit_price', 3000, 'unit_official', 1000, 'max_units', 20,
  'days_min', 5, 'days_max', 15, 'original', true,
  'authority_fr', 'Établissement ou autorité émettrice', 'authority_en', 'Issuing institution or authority', 'sort', 3));
select pg_temp.legal_fields('legalisation-releves',
  pg_temp.opts('transcript|Relevé de notes|Transcript', 'pass_certificate|Attestation de réussite|Pass certificate', 'enrolment|Attestation d’inscription|Enrolment certificate', 'other|Autre|Other'),
  'Ex. : relevés L1 à L3, 2016-2019, Université de Yaoundé I', 'E.g. transcripts years 1-3, 2016-2019, University of Yaoundé I');

select pg_temp.svc('leg-etranger', 'legalisation-minrex', jsonb_build_object(
  'name_fr', 'Légalisation au MINREX (Legalis)', 'name_en', 'MINREX legalisation (Legalis)',
  'desc_fr', 'Obligatoire pour tout document camerounais utilisé à l’étranger. Enregistrement sur Legalis, paiement de la vignette, dépôt et retrait au MINREX. Le document doit déjà être légalisé par l’autorité émettrice.',
  'desc_en', 'Mandatory for any Cameroonian document used abroad. Legalis registration, vignette payment, filing and collection at MINREX. The document must already be legalised by the issuing authority.',
  'price', 10000, 'official', 20000, 'mode', 'per_unit', 'unit_fr', 'document', 'unit_en', 'document', 'included', 1, 'unit_price', 6000, 'unit_official', 20000, 'max_units', 20,
  'days_min', 3, 'days_max', 10, 'original', true,
  'authority_fr', 'Ministère des Relations Extérieures — Yaoundé ou antenne de Douala', 'authority_en', 'Ministry of External Relations — Yaoundé or Douala office',
  'featured', true, 'sort', 0));
select pg_temp.req('legalisation-minrex', 'full_name', 'short_text', 'Nom(s) et prénom(s) du titulaire', 'Holder’s full name', true, 0);
select pg_temp.req('legalisation-minrex', 'documents_list', 'long_text', 'Documents à légaliser', 'Documents to legalise', true, 1,
  'Un document par ligne (ex. : Master — Université de Douala ; acte de naissance ; casier judiciaire).', 'One document per line (e.g. Master — University of Douala; birth certificate; criminal record).');
select pg_temp.req('legalisation-minrex', 'destination', 'select', 'Pays de destination', 'Destination country', true, 2, null, null, pg_temp.destinations());
select pg_temp.req('legalisation-minrex', 'prior_legalisation', 'select', 'Les documents sont-ils déjà légalisés par l’autorité émettrice ?', 'Are the documents already legalised by the issuing authority?', true, 3,
  'Sinon, ajoutez le service de légalisation correspondant à votre panier.', 'If not, add the matching legalisation service to your cart.',
  pg_temp.opts('yes|Oui, tous|Yes, all of them', 'partly|En partie|Partly', 'no|Non|No', 'unsure|Je ne sais pas|Not sure'));
select pg_temp.req('legalisation-minrex', 'scans', 'file_multi', 'Scans des documents', 'Scans of the documents', true, 4, null, null, null, 10);
select pg_temp.id_doc('legalisation-minrex', 5);
select pg_temp.procuration('legalisation-minrex', 6);

select pg_temp.svc('leg-etranger', 'legalisation-ambassade', jsonb_build_object(
  'name_fr', 'Légalisation consulaire (ambassade du pays de destination)', 'name_en', 'Consular legalisation (destination country’s embassy)',
  'desc_fr', 'Dernière étape de la chaîne, après le MINREX. Chaque ambassade fixe ses propres frais, pièces et délais : devis après vérification.',
  'desc_en', 'Last step of the chain, after MINREX. Each embassy sets its own fees, documents and timelines: quote after checking.',
  'mode', 'quote', 'days_min', 5, 'days_max', 30, 'original', true,
  'authority_fr', 'Ambassade ou consulat du pays de destination au Cameroun', 'authority_en', 'Embassy or consulate of the destination country in Cameroon',
  'ext_fr', 'Frais consulaires selon l’ambassade (ex. : plusieurs dizaines de milliers de FCFA par document).', 'ext_en', 'Consular fees depend on the embassy (e.g. tens of thousands of FCFA per document).',
  'sort', 1));
select pg_temp.req('legalisation-ambassade', 'embassy_country', 'short_text', 'Ambassade concernée (pays)', 'Embassy concerned (country)', true, 0);
select pg_temp.req('legalisation-ambassade', 'documents_list', 'long_text', 'Documents à légaliser', 'Documents to legalise', true, 1, 'Un document par ligne.', 'One document per line.');
select pg_temp.req('legalisation-ambassade', 'minrex_done', 'select', 'Légalisation MINREX déjà faite ?', 'MINREX legalisation already done?', true, 2, null, null,
  pg_temp.opts('yes|Oui|Yes', 'no|Non — à ajouter|No — to be added'));
select pg_temp.req('legalisation-ambassade', 'scans', 'file_multi', 'Scans des documents', 'Scans of the documents', true, 3, null, null, null, 10);
select pg_temp.id_doc('legalisation-ambassade', 4);

select pg_temp.svc('leg-signature', 'legalisation-signature', jsonb_build_object(
  'name_fr', 'Légalisation de signature (déclaration sur l’honneur, procuration, attestation)', 'name_en', 'Signature legalisation (sworn statement, power of attorney, letter)',
  'desc_fr', 'Rédaction du document si besoin et accompagnement pour la légalisation : le signataire doit se présenter en personne avec sa CNI.',
  'desc_en', 'Drafting of the document if needed and assistance with legalisation: the signatory must attend in person with their ID.',
  'price', 3500, 'official', 1000, 'mode', 'per_unit', 'unit_fr', 'document', 'unit_en', 'document', 'included', 1, 'unit_price', 2500, 'unit_official', 1000, 'max_units', 10,
  'days_min', 1, 'days_max', 3, 'presence', true,
  'authority_fr', 'Mairie ou commissariat', 'authority_en', 'Council or police station', 'sort', 0));
select pg_temp.req('legalisation-signature', 'document_type', 'select', 'Type de document', 'Document type', true, 0, null, null,
  pg_temp.opts('sworn|Déclaration sur l’honneur|Sworn statement', 'poa|Procuration|Power of attorney', 'sponsor|Attestation d’hébergement / de prise en charge|Accommodation / sponsorship letter',
               'parental|Autorisation parentale|Parental authorisation', 'other|Autre|Other'));
select pg_temp.req('legalisation-signature', 'drafting', 'select', 'Rédaction', 'Drafting', true, 1, null, null,
  pg_temp.opts('ready|J’ai déjà le document|I already have the document', 'draft|Rédigez-le pour moi|Draft it for me'));
select pg_temp.req('legalisation-signature', 'content', 'long_text', 'Contenu ou objet du document', 'Content or purpose of the document', true, 2);
select pg_temp.req('legalisation-signature', 'document', 'file_multi', 'Document à légaliser (si déjà rédigé)', 'Document to legalise (if already drafted)', false, 3);
select pg_temp.id_doc('legalisation-signature', 4);

select pg_temp.svc('leg-signature', 'legalisation-autre', jsonb_build_object(
  'name_fr', 'Autre légalisation (sur devis)', 'name_en', 'Other legalisation (on quote)',
  'desc_fr', 'Document médical, d’entreprise, notarié… Décrivez-le : devis sous 24 h ouvrées.',
  'desc_en', 'Medical, company, notarial document… Describe it: quote within 1 business day.',
  'mode', 'quote', 'original', true, 'sort', 1));
select pg_temp.req('legalisation-autre', 'request', 'long_text', 'Document et usage prévu', 'Document and intended use', true, 0);
select pg_temp.req('legalisation-autre', 'scans', 'file_multi', 'Scans', 'Scans', false, 1);

-- ============================================================
-- 5. Identité & voyage
-- ============================================================
select pg_temp.sec('identite-voyage', 'iv-passeport', 'Passeport biométrique', 'Biometric passport', 0,
  'Pré-enrôlement en ligne (PASSCAM), rendez-vous et constitution du dossier. L’enrôlement biométrique se fait en personne.',
  'Online pre-enrolment (PASSCAM), appointment and file preparation. Biometric enrolment is done in person.');
select pg_temp.sec('identite-voyage', 'iv-cni', 'Carte nationale d’identité', 'National ID card', 1);
select pg_temp.sec('identite-voyage', 'iv-visa', 'Visa & voyage', 'Visa & travel', 2);

create or replace function pg_temp.passport_fields(p_service text)
returns void language plpgsql as $$
begin
  perform pg_temp.identity(p_service, 0);
  perform pg_temp.req(p_service, 'profession', 'short_text', 'Profession', 'Occupation', true, 4);
  perform pg_temp.req(p_service, 'enrolment_city', 'short_text', 'Ville d’enrôlement souhaitée', 'Preferred enrolment city', true, 5);
  perform pg_temp.req(p_service, 'birth_certificate', 'file_multi', 'Copie certifiée de l’acte de naissance', 'Certified copy of the birth certificate', true, 6);
  perform pg_temp.req(p_service, 'national_id', 'file_multi', 'CNI (recto-verso)', 'National ID (both sides)', true, 7);
  perform pg_temp.req(p_service, 'marriage_certificate', 'file_multi', 'Acte de mariage', 'Marriage certificate', false, 8,
    'Pour les femmes mariées portant le nom de l’époux.', 'For married women using their husband’s name.');
  perform pg_temp.req(p_service, 'profession_proof', 'file_multi', 'Justificatif de profession', 'Proof of occupation', false, 9);
end $$;

select pg_temp.svc('iv-passeport', 'passeport-premiere-demande', jsonb_build_object(
  'name_fr', 'Passeport — première demande', 'name_en', 'Passport — first application',
  'desc_fr', 'Pré-enrôlement PASSCAM, paiement des droits, prise de rendez-vous et vérification complète du dossier avant votre passage au centre d’enrôlement.',
  'desc_en', 'PASSCAM pre-enrolment, fee payment, appointment booking and full file check before you attend the enrolment centre.',
  'price', 15000, 'official', 110000, 'days_min', 3, 'days_max', 15, 'presence', true,
  'authority_fr', 'Délégation générale à la Sûreté nationale (DGSN) — PASSCAM', 'authority_en', 'General Delegation for National Security (DGSN) — PASSCAM',
  'featured', true, 'sort', 0));
select pg_temp.passport_fields('passeport-premiere-demande');

select pg_temp.svc('iv-passeport', 'passeport-renouvellement', jsonb_build_object(
  'name_fr', 'Passeport — renouvellement', 'name_en', 'Passport — renewal',
  'desc_fr', 'Passeport expiré ou bientôt expiré, pages pleines.', 'desc_en', 'Expired or soon-to-expire passport, full pages.',
  'price', 15000, 'official', 110000, 'days_min', 3, 'days_max', 15, 'presence', true,
  'authority_fr', 'DGSN — PASSCAM', 'authority_en', 'DGSN — PASSCAM', 'sort', 1));
select pg_temp.passport_fields('passeport-renouvellement');
select pg_temp.req('passeport-renouvellement', 'old_passport', 'file_multi', 'Ancien passeport (page d’identité)', 'Old passport (identity page)', true, 10);

select pg_temp.svc('iv-passeport', 'passeport-perte-vol', jsonb_build_object(
  'name_fr', 'Passeport — perte ou vol', 'name_en', 'Passport — lost or stolen',
  'desc_fr', 'Remplacement d’un passeport perdu ou volé, avec la déclaration établie au commissariat.', 'desc_en', 'Replacement of a lost or stolen passport, with the police report.',
  'price', 20000, 'official', 110000, 'days_min', 5, 'days_max', 20, 'presence', true,
  'authority_fr', 'DGSN — PASSCAM', 'authority_en', 'DGSN — PASSCAM', 'sort', 2));
select pg_temp.passport_fields('passeport-perte-vol');
select pg_temp.req('passeport-perte-vol', 'loss_declaration', 'file_multi', 'Déclaration de perte ou de vol', 'Loss or theft report', true, 10);

select pg_temp.svc('iv-cni', 'cni-premiere-demande', jsonb_build_object(
  'name_fr', 'CNI — première demande', 'name_en', 'National ID — first application',
  'desc_fr', 'Pré-enrôlement, vérification des pièces et rendez-vous. La prise d’empreintes et de photo se fait en personne.',
  'desc_en', 'Pre-enrolment, document check and appointment. Fingerprints and photo are taken in person.',
  'price', 7500, 'official', 10000, 'days_min', 2, 'days_max', 10, 'presence', true,
  'authority_fr', 'DGSN — centre d’identification', 'authority_en', 'DGSN — identification centre', 'sort', 0));
select pg_temp.identity('cni-premiere-demande', 0);
select pg_temp.req('cni-premiere-demande', 'profession', 'short_text', 'Profession', 'Occupation', true, 4);
select pg_temp.req('cni-premiere-demande', 'residence', 'short_text', 'Adresse de résidence', 'Residential address', true, 5);
select pg_temp.req('cni-premiere-demande', 'birth_certificate', 'file_multi', 'Copie certifiée de l’acte de naissance', 'Certified copy of the birth certificate', true, 6);
select pg_temp.req('cni-premiere-demande', 'nationality_certificate', 'file_multi', 'Certificat de nationalité', 'Nationality certificate', true, 7,
  'Pas encore obtenu ? Ajoutez « Certificat de nationalité » à votre panier.', 'Not yet obtained? Add “Nationality certificate” to your cart.');

select pg_temp.svc('iv-cni', 'cni-renouvellement', jsonb_build_object(
  'name_fr', 'CNI — renouvellement ou perte', 'name_en', 'National ID — renewal or loss',
  'desc_fr', 'CNI expirée, perdue ou à modifier.', 'desc_en', 'Expired, lost or ID card needing changes.',
  'price', 7500, 'official', 10000, 'days_min', 2, 'days_max', 10, 'presence', true,
  'authority_fr', 'DGSN — centre d’identification', 'authority_en', 'DGSN — identification centre', 'sort', 1));
select pg_temp.identity('cni-renouvellement', 0);
select pg_temp.req('cni-renouvellement', 'reason', 'select', 'Motif', 'Reason', true, 4, null, null,
  pg_temp.opts('expired|Expiration|Expiry', 'lost|Perte ou vol|Loss or theft', 'change|Changement d’informations|Change of details'));
select pg_temp.req('cni-renouvellement', 'old_id', 'file_multi', 'Ancienne CNI ou déclaration de perte', 'Old ID card or loss report', true, 5);
select pg_temp.req('cni-renouvellement', 'birth_certificate', 'file_multi', 'Copie certifiée de l’acte de naissance', 'Certified copy of the birth certificate', true, 6);

select pg_temp.svc('iv-visa', 'visa-dossier', jsonb_build_object(
  'name_fr', 'Constitution et vérification de dossier de visa', 'name_en', 'Visa file preparation and review',
  'desc_fr', 'Liste de pièces personnalisée, remplissage des formulaires, vérification de chaque document et préparation à l’entretien.',
  'desc_en', 'Tailored document checklist, form filling, review of every document and interview preparation.',
  'price', 25000, 'days_min', 3, 'days_max', 7, 'express', true, 'express_fee', 10000, 'express_days', 2,
  'ext_fr', 'Frais de visa et frais du centre (TLScontact, VFS Global, ambassade) payés directement par le demandeur.',
  'ext_en', 'Visa fees and visa centre fees (TLScontact, VFS Global, embassy) paid directly by the applicant.',
  'featured', true, 'sort', 0));
select pg_temp.req('visa-dossier', 'destination', 'select', 'Destination', 'Destination', true, 0, null, null, pg_temp.destinations());
select pg_temp.req('visa-dossier', 'visa_type', 'select', 'Type de visa', 'Visa type', true, 1, null, null,
  pg_temp.opts('tourism|Tourisme / visite familiale|Tourism / family visit', 'business|Affaires|Business', 'study|Études|Study', 'work|Travail|Work',
               'family|Regroupement familial|Family reunification', 'transit|Transit', 'medical|Soins médicaux|Medical treatment'));
select pg_temp.req('visa-dossier', 'travel_date', 'date', 'Date de départ prévue', 'Planned departure date', true, 2);
select pg_temp.req('visa-dossier', 'travellers', 'number', 'Nombre de voyageurs', 'Number of travellers', true, 3);
select pg_temp.req('visa-dossier', 'previous_refusal', 'select', 'Refus de visa antérieur ?', 'Previous visa refusal?', true, 4, null, null,
  pg_temp.opts('no|Non|No', 'yes|Oui|Yes'));
select pg_temp.req('visa-dossier', 'passport', 'file_multi', 'Passeport (page d’identité)', 'Passport (identity page)', true, 5);
select pg_temp.req('visa-dossier', 'existing_docs', 'file_multi', 'Documents déjà réunis', 'Documents already gathered', false, 6, null, null, null, 10);
select pg_temp.notes('visa-dossier', 7);

select pg_temp.svc('iv-visa', 'visa-rendez-vous', jsonb_build_object(
  'name_fr', 'Prise de rendez-vous visa (TLScontact, VFS Global, ambassade)', 'name_en', 'Visa appointment booking (TLScontact, VFS Global, embassy)',
  'desc_fr', 'Création du compte et réservation du premier créneau disponible selon vos disponibilités.', 'desc_en', 'Account creation and booking of the first available slot matching your availability.',
  'price', 10000, 'days_min', 1, 'days_max', 14,
  'ext_fr', 'Frais de service du centre de visa payés directement.', 'ext_en', 'Visa centre service fees paid directly.', 'sort', 1));
select pg_temp.req('visa-rendez-vous', 'destination', 'select', 'Destination', 'Destination', true, 0, null, null, pg_temp.destinations());
select pg_temp.req('visa-rendez-vous', 'city', 'select', 'Ville du rendez-vous', 'Appointment city', true, 1, null, null,
  pg_temp.opts('yaounde|Yaoundé', 'douala|Douala'));
select pg_temp.req('visa-rendez-vous', 'passport_number', 'short_text', 'Numéro de passeport', 'Passport number', true, 2);
select pg_temp.req('visa-rendez-vous', 'availability', 'long_text', 'Vos disponibilités', 'Your availability', true, 3, 'Dates et jours où vous pouvez vous présenter.', 'Dates and days when you can attend.');

select pg_temp.svc('iv-visa', 'reservation-vol-visa', jsonb_build_object(
  'name_fr', 'Réservation de vol pour demande de visa', 'name_en', 'Flight reservation for a visa application',
  'desc_fr', 'Réservation vérifiable (sans achat du billet) à joindre au dossier de visa.', 'desc_en', 'Verifiable reservation (no ticket purchase) for your visa file.',
  'price', 10000, 'mode', 'per_unit', 'unit_fr', 'voyageur', 'unit_en', 'traveller', 'included', 1, 'unit_price', 7500, 'max_units', 9,
  'days_min', 1, 'days_max', 2, 'sort', 2));
select pg_temp.req('reservation-vol-visa', 'route', 'short_text', 'Trajet (départ → arrivée)', 'Route (from → to)', true, 0, 'Ex. : Douala → Paris', 'E.g. Douala → Paris');
select pg_temp.req('reservation-vol-visa', 'departure_date', 'date', 'Date de départ', 'Departure date', true, 1);
select pg_temp.req('reservation-vol-visa', 'return_date', 'date', 'Date de retour', 'Return date', false, 2);
select pg_temp.req('reservation-vol-visa', 'travellers_names', 'long_text', 'Noms des voyageurs (comme sur les passeports)', 'Travellers’ names (as on passports)', true, 3);

select pg_temp.svc('iv-visa', 'assurance-voyage', jsonb_build_object(
  'name_fr', 'Assurance voyage (Schengen et international)', 'name_en', 'Travel insurance (Schengen and international)',
  'desc_fr', 'Attestation conforme aux exigences consulaires (couverture minimale Schengen de 30 000 €). Tarif selon la durée, l’âge et la destination.',
  'desc_en', 'Certificate meeting consular requirements (Schengen minimum cover €30,000). Price depends on duration, age and destination.',
  'mode', 'quote', 'days_min', 1, 'days_max', 2, 'sort', 3));
select pg_temp.req('assurance-voyage', 'destination', 'select', 'Destination', 'Destination', true, 0, null, null, pg_temp.destinations());
select pg_temp.req('assurance-voyage', 'start_date', 'date', 'Début du séjour', 'Start of stay', true, 1);
select pg_temp.req('assurance-voyage', 'end_date', 'date', 'Fin du séjour', 'End of stay', true, 2);
select pg_temp.req('assurance-voyage', 'travellers', 'long_text', 'Voyageurs (noms et dates de naissance)', 'Travellers (names and dates of birth)', true, 3);

select pg_temp.svc('iv-visa', 'attestation-prise-en-charge', jsonb_build_object(
  'name_fr', 'Attestation de prise en charge légalisée', 'name_en', 'Legalised sponsorship letter',
  'desc_fr', 'Rédaction de l’attestation par laquelle un garant s’engage à financer le séjour ou les études, puis légalisation de sa signature (présence du garant requise).',
  'desc_en', 'Drafting of the letter in which a sponsor commits to fund the stay or studies, then legalisation of their signature (sponsor must attend).',
  'price', 7500, 'official', 1000, 'days_min', 2, 'days_max', 5, 'presence', true,
  'authority_fr', 'Mairie ou commissariat', 'authority_en', 'Council or police station', 'sort', 4));
select pg_temp.req('attestation-prise-en-charge', 'beneficiary', 'short_text', 'Bénéficiaire (nom complet)', 'Beneficiary (full name)', true, 0);
select pg_temp.req('attestation-prise-en-charge', 'sponsor', 'short_text', 'Garant (nom complet et profession)', 'Sponsor (full name and occupation)', true, 1);
select pg_temp.req('attestation-prise-en-charge', 'relationship', 'short_text', 'Lien entre le garant et le bénéficiaire', 'Relationship between sponsor and beneficiary', true, 2);
select pg_temp.req('attestation-prise-en-charge', 'purpose', 'select', 'Objet', 'Purpose', true, 3, null, null,
  pg_temp.opts('studies|Études|Studies', 'visit|Visite / tourisme|Visit / tourism', 'other|Autre|Other'));
select pg_temp.req('attestation-prise-en-charge', 'sponsor_id', 'file_multi', 'CNI du garant', 'Sponsor’s national ID', true, 4);
select pg_temp.req('attestation-prise-en-charge', 'income_proof', 'file_multi', 'Justificatifs de revenus du garant (bulletins, relevés bancaires)', 'Sponsor’s proof of income (payslips, bank statements)', true, 5, null, null, null, 10);

select pg_temp.svc('iv-visa', 'voyage-autre', jsonb_build_object(
  'name_fr', 'Autre démarche de voyage (sur devis)', 'name_en', 'Other travel procedure (on quote)',
  'desc_fr', 'Laissez-passer, visa de sortie, autorisation parentale de sortie du territoire… Décrivez votre besoin.',
  'desc_en', 'Travel pass, exit visa, parental travel authorisation… Describe your need.',
  'mode', 'quote', 'sort', 5));
select pg_temp.req('voyage-autre', 'request', 'long_text', 'Votre besoin', 'Your need', true, 0);
select pg_temp.req('voyage-autre', 'documents', 'file_multi', 'Documents utiles', 'Useful documents', false, 1);

-- ============================================================
-- 6. Traduction officielle
-- ============================================================
select pg_temp.sec('traduction', 'tr-officielles', 'Français ↔ anglais', 'French ↔ English', 0,
  'Les deux langues officielles du Cameroun.', 'Cameroon’s two official languages.');
select pg_temp.sec('traduction', 'tr-autres', 'Autres langues', 'Other languages', 1);

create or replace function pg_temp.translation_fields(p_service text)
returns void language plpgsql as $$
begin
  perform pg_temp.req(p_service, 'document_type', 'select', 'Type de document', 'Document type', true, 0, null, null,
    pg_temp.opts('birth|Acte de naissance / état civil|Birth / civil status record', 'diploma|Diplôme|Diploma', 'transcript|Relevé de notes|Transcript',
                 'criminal|Casier judiciaire|Criminal record', 'judgment|Jugement|Judgment', 'certificate|Attestation / certificat|Certificate',
                 'company|Document d’entreprise|Company document', 'bank|Relevé bancaire|Bank statement', 'other|Autre|Other'));
  perform pg_temp.req(p_service, 'names_spelling', 'long_text', 'Orthographe exacte des noms propres', 'Exact spelling of proper names', false, 2,
    'Noms, lieux et établissements tels qu’ils doivent apparaître.', 'Names, places and institutions as they must appear.');
  perform pg_temp.req(p_service, 'scans', 'file_multi', 'Documents à traduire', 'Documents to translate', true, 3,
    'Le nombre de pages commandé doit correspondre aux pages à traduire.', 'The number of pages ordered must match the pages to translate.', null, 15);
end $$;

select pg_temp.svc('tr-officielles', 'traduction-fr-en', jsonb_build_object(
  'name_fr', 'Traduction certifiée français → anglais', 'name_en', 'Certified translation French → English',
  'desc_fr', 'Traduction par traducteur agréé, cachet et signature, acceptée par les ambassades et organismes anglophones.',
  'desc_en', 'Translation by an approved translator, stamped and signed, accepted by embassies and English-speaking bodies.',
  'price', 10000, 'mode', 'per_unit', 'unit_fr', 'page', 'unit_en', 'page', 'included', 1, 'unit_price', 7000, 'max_units', 100,
  'days_min', 2, 'days_max', 4, 'express', true, 'express_fee', 5000, 'express_days', 1,
  'authority_fr', 'Traducteur officiel agréé', 'authority_en', 'Approved official translator', 'featured', true, 'sort', 0));
select pg_temp.translation_fields('traduction-fr-en');

select pg_temp.svc('tr-officielles', 'traduction-en-fr', jsonb_build_object(
  'name_fr', 'Traduction certifiée anglais → français', 'name_en', 'Certified translation English → French',
  'desc_fr', 'Pour les documents du sous-système anglophone (GCE, Bachelor…) destinés à la France, à la Belgique ou au Québec.',
  'desc_en', 'For English-subsystem documents (GCE, Bachelor…) used in France, Belgium or Québec.',
  'price', 10000, 'mode', 'per_unit', 'unit_fr', 'page', 'unit_en', 'page', 'included', 1, 'unit_price', 7000, 'max_units', 100,
  'days_min', 2, 'days_max', 4, 'express', true, 'express_fee', 5000, 'express_days', 1,
  'authority_fr', 'Traducteur officiel agréé', 'authority_en', 'Approved official translator', 'sort', 1));
select pg_temp.translation_fields('traduction-en-fr');

select pg_temp.svc('tr-autres', 'traduction-autres-langues', jsonb_build_object(
  'name_fr', 'Traduction certifiée — autres langues', 'name_en', 'Certified translation — other languages',
  'desc_fr', 'Espagnol, allemand, italien, portugais, arabe, chinois… depuis ou vers le français ou l’anglais.',
  'desc_en', 'Spanish, German, Italian, Portuguese, Arabic, Chinese… from or into French or English.',
  'price', 20000, 'mode', 'per_unit', 'unit_fr', 'page', 'unit_en', 'page', 'included', 1, 'unit_price', 15000, 'max_units', 100,
  'days_min', 3, 'days_max', 7, 'express', true, 'express_fee', 10000, 'express_days', 2,
  'authority_fr', 'Traducteur agréé de la langue concernée', 'authority_en', 'Approved translator for the language', 'sort', 0));
select pg_temp.translation_fields('traduction-autres-langues');
select pg_temp.req('traduction-autres-langues', 'language_pair', 'select', 'Langues', 'Languages', true, 1, null, null,
  pg_temp.opts('to_es|Vers l’espagnol|Into Spanish', 'to_de|Vers l’allemand|Into German', 'to_it|Vers l’italien|Into Italian', 'to_pt|Vers le portugais|Into Portuguese',
               'to_ar|Vers l’arabe|Into Arabic', 'to_zh|Vers le chinois|Into Chinese', 'from_es|Depuis l’espagnol|From Spanish', 'from_de|Depuis l’allemand|From German',
               'from_it|Depuis l’italien|From Italian', 'from_pt|Depuis le portugais|From Portuguese', 'from_ar|Depuis l’arabe|From Arabic', 'from_zh|Depuis le chinois|From Chinese',
               'other|Autre combinaison|Other combination'));
