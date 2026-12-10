-- Consultation appointments and a Cameroon-appropriate qualification list.
-- Run after 0011_catalog_v2.sql.

do $$
declare
  v_service uuid;
begin
  select id into v_service from public.services where slug = 'equivalence-consultation';
  if v_service is null then
    raise notice 'equivalence-consultation service not found; migration has nothing to update';
    return;
  end if;

  update public.service_requirements
  set type = 'select',
      label_fr = 'Diplôme le plus élevé obtenu',
      label_en = 'Highest qualification completed',
      help_text = 'Choisissez le niveau le plus élevé obtenu. Vous pourrez préciser l’intitulé, l’établissement et l’année dans les notes.',
      help_text_en = 'Choose your highest completed level. Add the exact title, institution and year in the notes.',
      options = '[
        {"value":"none","label_fr":"Aucun diplôme obtenu","label_en":"No qualification yet"},
        {"value":"cep_fslc","label_fr":"CEP / CEPE / FSLC","label_en":"CEP / CEPE / FSLC"},
        {"value":"bepc_cap_olevel","label_fr":"BEPC / CAP / GCE O-Level","label_en":"BEPC / CAP / GCE O-Level"},
        {"value":"probatoire_bep_bt","label_fr":"Probatoire / BEP / BT","label_en":"Probatoire / BEP / BT"},
        {"value":"bac_alevel","label_fr":"Baccalauréat / GCE A-Level","label_en":"Baccalaureate / GCE A-Level"},
        {"value":"bts_hnd_dut","label_fr":"BTS / HND / DUT / DSEP","label_en":"BTS / HND / DUT / DSEP"},
        {"value":"licence_bachelor","label_fr":"Licence / Bachelor","label_en":"Licence / Bachelor"},
        {"value":"master1_maitrise","label_fr":"Maîtrise / Master 1 / DEA / DESS","label_en":"Maîtrise / Master 1 / DEA / DESS"},
        {"value":"master2_mba","label_fr":"Master 2 / MSc / MBA / diplôme d’ingénieur","label_en":"Master 2 / MSc / MBA / Engineering degree"},
        {"value":"doctorat_phd","label_fr":"Doctorat / PhD","label_en":"Doctorate / PhD"},
        {"value":"other","label_fr":"Autre diplôme ou titre professionnel","label_en":"Other qualification or professional credential"}
      ]'::jsonb,
      sort_order = 2
  where service_id = v_service and key = 'highest_diploma';

  update public.service_requirements
  set key = 'consultation_date', type = 'date',
      label_fr = 'Date souhaitée pour la consultation', label_en = 'Preferred consultation date',
      help_text = 'La date sera confirmée par notre équipe.',
      help_text_en = 'Our team will confirm the date.', sort_order = 3
  where service_id = v_service and key = 'availability';

  update public.service_requirements
  set sort_order = 6
  where service_id = v_service and key = 'notes';

  insert into public.service_requirements
    (service_id, key, type, label_fr, label_en, help_text, help_text_en, is_required, sort_order, options)
  values
    (v_service, 'consultation_format', 'select', 'Format de la consultation', 'Consultation format',
     'Choisissez une rencontre au bureau ou en visioconférence.', 'Choose an office meeting or video call.', true, 4,
     '[{"value":"office","label_fr":"À notre bureau","label_en":"At our office"},{"value":"zoom","label_fr":"En ligne — Zoom","label_en":"Online — Zoom"},{"value":"google_meet","label_fr":"En ligne — Google Meet","label_en":"Online — Google Meet"}]'::jsonb),
    (v_service, 'consultation_time', 'select', 'Heure souhaitée', 'Preferred time',
     'Heures proposées, heure du Cameroun (WAT).', 'Suggested times, Cameroon time (WAT).', true, 5,
     '[{"value":"09:00","label_fr":"09 h 00","label_en":"9:00 AM"},{"value":"10:00","label_fr":"10 h 00","label_en":"10:00 AM"},{"value":"11:00","label_fr":"11 h 00","label_en":"11:00 AM"},{"value":"14:00","label_fr":"14 h 00","label_en":"2:00 PM"},{"value":"15:00","label_fr":"15 h 00","label_en":"3:00 PM"},{"value":"16:00","label_fr":"16 h 00","label_en":"4:00 PM"}]'::jsonb)
  on conflict (service_id, key) where key is not null do update set
    type = excluded.type, label_fr = excluded.label_fr, label_en = excluded.label_en,
    help_text = excluded.help_text, help_text_en = excluded.help_text_en,
    is_required = excluded.is_required, sort_order = excluded.sort_order, options = excluded.options;
end $$;
