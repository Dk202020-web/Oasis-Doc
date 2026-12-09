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
  and external_fees_note_fr = 'Frais WES (environ 220–250 CAD + envoi) payés directement à WES par carte bancaire.'
  and external_fees_note_en = 'WES fees (about CAD 220–250 + shipping) paid directly to WES by bank card.';

update public.services
set external_fees_note_fr = 'Frais de l’organisme : environ 200 à 300 CAD (≈ 90 000 à 135 000 FCFA, taux 1 CAD = 450 FCFA), payés directement à l’organisme.',
    external_fees_note_en = 'Assessing body fees: about 200–300 CAD (≈ 90,000–135,000 FCFA at 1 CAD = 450 FCFA), paid directly to the body.'
where slug = 'eca-autres-organismes'
  and external_fees_note_fr = 'Frais de l’organisme (environ 200–300 CAD) payés directement à l’organisme.'
  and external_fees_note_en = 'Body fees (about CAD 200–300) paid directly to the body.';
