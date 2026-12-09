-- SasPay rejected the 100 XAF payment test because its minimum is 200 XAF.
-- Raise the temporary test service price so new test orders meet that minimum.

update public.services
set price_xaf = 200,
    name_fr = 'Test de paiement Mobile Money — 200 FCFA',
    name_en = 'Mobile Money payment test — 200 XAF'
where slug = 'test-paiement-mobile-money';
