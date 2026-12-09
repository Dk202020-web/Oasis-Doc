-- Small, clearly labelled catalogue item for live Mobile Money payment checks.
-- Safe to run more than once; existing rows are left unchanged.

insert into public.categories (
  slug, name_fr, name_en, icon, sort_order,
  description_fr, description_en, is_active
)
select
  'paiement-test', 'Test de paiement', 'Payment test', '🧪', 999,
  'Service temporaire pour tester le paiement Mobile Money.',
  'Temporary service for testing Mobile Money payments.', true
where not exists (
  select 1 from public.categories where slug = 'paiement-test'
);

insert into public.service_sections (
  category_id, slug, name_fr, name_en, sort_order, is_active
)
select
  c.id, 'test-mobile-money', 'Test Mobile Money', 'Mobile Money test', 999, true
from public.categories c
where c.slug = 'paiement-test'
  and not exists (
    select 1 from public.service_sections where slug = 'test-mobile-money'
  );

insert into public.services (
  section_id, slug, name_fr, name_en, description_fr, description_en,
  price_xaf, pricing_mode, official_fees_xaf, included_units, max_units,
  sort_order, is_featured, is_active
)
select
  s.id,
  'test-paiement-mobile-money',
  'Test de paiement Mobile Money — 100 FCFA',
  'Mobile Money payment test — 100 XAF',
  'Commande de test pour vérifier le paiement Mobile Money. Aucun document ni prestation n’est fourni.',
  'Test order to verify Mobile Money payment. No documents or service work are provided.',
  100, 'fixed', 0, 1, 1, 999, false, true
from public.service_sections s
where s.slug = 'test-mobile-money'
  and not exists (
    select 1 from public.services where slug = 'test-paiement-mobile-money'
  );
