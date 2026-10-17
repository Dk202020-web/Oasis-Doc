-- ============================================================
-- Shorter, honest timelines
--
-- The displayed timeline is now OUR handling time (preparing, filing,
-- obtaining), capped at 3 weeks. The official body's own processing time
-- (WES, ENIC-NARIC, MINESUP commission…), which we do not control, is
-- shown separately in the service details. Court procedures on quote get
-- their timeline with the quote.
--
-- Only rows still holding the catalogue's original values are changed, so
-- timelines edited in Admin → Services & tarifs are kept.
-- Requires 0013. Safe to run more than once.
-- ============================================================

alter table public.services
  add column if not exists body_delay_fr text,
  add column if not exists body_delay_en text;

-- ---------- Evaluations: we file within 1–3 weeks; the body decides ----------
update public.services s
set processing_days_min = v.dmin,
    processing_days_max = v.dmax,
    body_delay_fr = coalesce(s.body_delay_fr, v.body_fr),
    body_delay_en = coalesce(s.body_delay_en, v.body_en)
from (values
  ('eca-wes-canada', 90, 5, 15, 'Environ 7 semaines chez WES après réception de tous les documents.', 'About 7 weeks at WES once all documents are received.'),
  ('eca-autres-organismes', 120, 5, 15, 'De 8 à 16 semaines selon l’organisme.', '8 to 16 weeks depending on the body.'),
  ('evaluation-comparative-quebec', 150, 5, 15, 'Plusieurs mois au MIFI selon la période.', 'Several months at MIFI depending on the period.'),
  ('enic-naric-france', 180, 5, 15, 'Environ 3 à 4 mois à l’ENIC-NARIC.', 'About 3 to 4 months at ENIC-NARIC.'),
  ('equivalence-belgique', 150, 5, 15, 'Plusieurs mois selon la Fédération Wallonie-Bruxelles.', 'Several months at the Wallonia-Brussels Federation.'),
  ('zab-allemagne', 120, 5, 15, 'Environ 3 mois à la ZAB.', 'About 3 months at the ZAB.'),
  ('uk-enic', 45, 5, 10, 'Quelques semaines chez UK ENIC.', 'A few weeks at UK ENIC.'),
  ('evaluation-usa', 60, 5, 15, 'Quelques semaines selon l’organisme et l’option choisie.', 'A few weeks depending on the body and option chosen.'),
  ('equivalence-minesup', 180, 10, 21, 'Décision après passage en Commission nationale des équivalences (calendrier du MINESUP).', 'Decision after the National Equivalence Commission meets (MINESUP schedule).'),
  ('authentification-diplome', 45, 7, 21, 'Réponse de l’autorité émettrice selon son calendrier.', 'The issuing authority answers on its own schedule.'),
  ('duplicata-diplome', 60, 10, 21, 'Délivrance selon le calendrier de l’autorité émettrice.', 'Issued on the issuing authority’s schedule.')
) as v(slug, seeded_max, dmin, dmax, body_fr, body_en)
where s.slug = v.slug and s.processing_days_max = v.seeded_max;

-- ---------- Our own procedures: capped at 3 weeks ----------
update public.services s
set processing_days_min = v.dmin, processing_days_max = v.dmax
from (values
  ('releves-officiels-pli-scelle', 30, 7, 21),
  ('certificat-nationalite', 30, 7, 21),
  ('passeport-premiere-demande', 15, 3, 10),
  ('passeport-renouvellement', 15, 3, 10),
  ('passeport-perte-vol', 20, 5, 15),
  ('certificat-propriete', 20, 5, 15),
  ('livret-famille-duplicata', 15, 5, 10),
  ('casier-judiciaire-central', 15, 5, 10),
  ('acte-naissance-duplicata', 15, 5, 10),
  ('legalisation-diplome-superieur', 15, 5, 10),
  ('legalisation-releves', 15, 5, 10),
  ('legalisation-gce', 15, 5, 10),
  ('campus-france-etudes', 15, 5, 10),
  ('visa-rendez-vous', 14, 1, 7),
  ('certificat-police', 15, 5, 10)
) as v(slug, seeded_max, dmin, dmax)
where s.slug = v.slug and s.processing_days_max = v.seeded_max;

-- ---------- Court procedures on quote: timeline given with the quote ----------
update public.services s
set processing_days_min = null,
    processing_days_max = null,
    body_delay_fr = coalesce(s.body_delay_fr, v.body_fr),
    body_delay_en = coalesce(s.body_delay_en, v.body_en)
from (values
  ('jugement-suppletif-naissance', 180, 'Dépend du calendrier d’audience du tribunal.', 'Depends on the court’s hearing schedule.'),
  ('reconstitution-acte', 180, 'Dépend du calendrier d’audience du tribunal.', 'Depends on the court’s hearing schedule.'),
  ('rectification-acte', 150, 'Dépend du calendrier d’audience du tribunal.', 'Depends on the court’s hearing schedule.'),
  ('reconnaissance-professionnelle-canada', 180, 'Propre à chaque ordre professionnel.', 'Specific to each professional regulator.'),
  ('copie-jugement', 45, 'Dépend du greffe concerné.', 'Depends on the court registry.'),
  ('legalisation-ambassade', 30, 'Propre à chaque ambassade.', 'Specific to each embassy.')
) as v(slug, seeded_max, body_fr, body_en)
where s.slug = v.slug and s.processing_days_max = v.seeded_max;
