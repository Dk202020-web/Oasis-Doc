# SasPay Mobile Money

## Supabase Dashboard setup

1. Paste `supabase/migrations/0020_saspay_payments.sql` into the SQL Editor and run it once.
2. In Edge Functions, create `create-payment`, `payment-status`, and `saspay-webhook`; paste each matching `index.ts` from `supabase/functions/` and deploy.
3. Keep **Verify JWT ON** for `create-payment` and `payment-status`. Turn **Verify JWT OFF** for `saspay-webhook`.
4. Add these Edge Function secrets: `SASPAY_API_KEY`, `SASPAY_WEBHOOK_SECRET`, `SASPAY_ENABLED` (`true` to enable payments).
5. In the SasPay dashboard, set the webhook URL to `https://zokxutfayydcuollfyqv.supabase.co/functions/v1/saspay-webhook` and subscribe to `transaction.success`, `transaction.failed`, and `transaction.cancelled`.

Use a `sk_test_` key for sandbox or a `sk_live_` key for live. Sandbox Cameroon test numbers use a final digit of `0` for success, `1` for failure, `2` for insufficient balance, and `9` for pending. The customer pays SasPay fees on top of the order amount. On the confirmation page, customers can still pay manually through WhatsApp.
