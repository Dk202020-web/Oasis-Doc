# Oasis-Doc

A multi-service marketplace for document legalisation, obtention, and
certified translation — React + Vite + Tailwind frontend, Supabase
backend (Postgres + Auth + Storage + RLS).

This is a **functional v1 scaffold**: real auth, real catalog, real
cart/checkout, real admin panel, with basic/utility styling (as
requested) so you can polish the UI yourself. A handful of example
services are pre-seeded so you can test end-to-end immediately.

---

## 1. Create your Supabase project

1. Go to https://supabase.com, create a free account, then **New
   Project**. Pick any name/region/password (save the DB password
   somewhere safe).
2. Wait ~2 minutes for it to finish provisioning.
3. In the left sidebar, go to **Settings → API**. You'll need:
   - **Project URL**
   - **anon public** key

## 2. Run the database migration

1. In your Supabase project, open the **SQL Editor** (left sidebar).
2. Open `supabase/migrations/0001_init.sql` from this project, copy its
   entire contents, paste into a new SQL Editor query, and click **Run**.
   This creates every table, the RLS policies, the auto-admin triggers,
   and the two private storage buckets.
3. (Optional but recommended for testing) Open `supabase/seed.sql`,
   copy its contents, paste into a new query, and **Run**. This creates
   example categories/sections/services (Légalisation, Obtention,
   Traduction) with a mix of text, date, image, PDF and multi-file
   requirement fields, so you have real data to click through.
4. To enable the diploma-equivalence workflow and its complete localized
   country list, run migrations `0002` through `0006` in filename order.
5. **Required:** run `0007` through `0016` in order. (If you ever re-run
   one of them, re-run all the following ones too: later migrations
   update the `submit_order()` checkout function.)
   - `0008_security_hardening.sql` locks down roles, deliverable downloads
     and order creation.
   - `0009_solidify.sql` hides private settings, adds the customer message
     on requests and de-duplicates notification emails.
   - `0010_pricing_engine.sql` adds the pricing model (service fee +
     official fees + units + express, "on quote" services), delivery modes
     and the final `submit_order()` used by the cart.
   - `0011_catalog_v2.sql` loads the full catalogue (6 categories,
     52 services with their form fields). It never overwrites rows that
     already exist, so prices edited in **Admin → Services & tarifs** are
     kept if you run it again. The old demo services are hidden, not
     deleted, so past orders still display.
   - `0012_agency_features.sql` adds linked procedures (translation,
     MINREX… offered in one click on a service), "What's included"
     checklists, the "Documents administratifs" category, the police
     certificate, property certificate and MINREX translation, and the
     applicant profile on the special criminal record.
   - `0013_equivalence_details.sql` restores the diploma details on every
     evaluation service (country, searchable university/faculty list,
     institution status, credential type, academic system) and their
     price surcharges, editable per choice in the catalogue manager.
   - `0014_shorter_timelines.sql` shows our own handling time (3 weeks
     max) and moves the official body's processing time to the service
     details.
   - `0015_security_hardening.sql` makes new tracking references
     unguessable and limits public settings reads to WhatsApp contacts.
   - `0016_cameroon_equivalence_tariffs.sql` loads the agency's equivalence
     tariffs by Cameroonian institution (all-in price, per-document price
     or all-in + commission), the BTS diploma retrieval / issuing services
     and a new "Commission" price line (`services.commission_xaf`, editable
     in Admin → Services & tarifs).
   - `0019_ircc_owner_updates.sql` updates IRCC equivalence pricing and
     forms, adds Australia, and updates the WhatsApp contacts. Migrations
     `0017` and `0018` are reserved for security and payments.
   - **Skip `supabase/seed.sql`** on a real project: it is superseded by
     `0011`.
6. **Supabase → Authentication → URL Configuration:** set the Site URL to
   your deployed address and add `<site>/connexion` and
   `<site>/reinitialiser-mot-de-passe` (plus the `http://localhost:5173`
   equivalents) to the redirect URLs, so email confirmation and password
   reset links land on the right page.

**Deploy order when upgrading:** run the migrations → deploy the
`submit-order` Edge Function → deploy the frontend.

## 3. Create your admin account

The very first admin has to be granted manually (by design — see
"How roles work" below):

1. In the app (once running, see step 5) go to **Inscription** and
   create a normal account with your own email.
2. Back in Supabase, open **Table Editor → users**, find your row, and
   change `role` from `user` to `admin`. Save.
3. Refresh the app — you'll now see an **Admin** link in the navbar.

From then on, you can add further admins from **Admin → Co-admins**
in the dashboard — no more manual DB edits needed for that.

## 4. Configure the frontend

1. Make sure you have **Node.js 18+** installed.
2. In this project folder:
   ```bash
   cp .env.example .env
   ```
3. Open `.env` and fill in the two values from step 1:
   ```
   VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR-ANON-PUBLIC-KEY
   VITE_SITE_URL=https://oasis-doc.com
   ```
   `VITE_SITE_URL` is the public address used for page links shared on
   WhatsApp/Facebook and for Google. If the domain changes, also update
   `index.html`, `public/robots.txt` and `public/sitemap.xml`.

## 5. Run it locally

```bash
npm install
npm run dev
```

Open the URL it prints (usually http://localhost:5173).

## 6. Deploy (Cloudflare Pages, per the spec's recommended stack)

1. Push this project to a GitHub repo.
2. In Cloudflare Pages, create a new project from that repo.
3. Build settings:
   - Build command: `npm run build`
   - Output directory: `dist`
4. Add the same environment variables (`VITE_SUPABASE_URL`,
   `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`) in the Cloudflare Pages
   project settings.
5. Deploy.

### Custom domain (oasis-doc.com)

1. Cloudflare Pages → the project → **Custom domains** → add
   `oasis-doc.com`, then `www.oasis-doc.com`.
2. Supabase → Authentication → URL Configuration: Site URL
   `https://oasis-doc.com`, and add `https://oasis-doc.com/connexion` and
   `https://oasis-doc.com/reinitialiser-mot-de-passe` to the redirect URLs.
3. Supabase Edge Function secrets: `ALLOWED_ORIGINS=https://oasis-doc.com,https://www.oasis-doc.com`
   and `SITE_URL=https://oasis-doc.com`.
4. `public/_headers` already tells Google not to index the old
   `oasis-doc.pages.dev` address.

---

## How roles work

- Everyone who signs up gets `role = 'user'` by default.
- The **first** admin is granted by editing their row directly in the
  Supabase Table Editor (step 3 above) — matches the "admin only via
  DB edit" requirement from the spec, and closes off any
  privilege-escalation path through the app itself.
- **Co-admins**: any existing admin can go to **Admin → Co-admins** and
  add another person's email. A database trigger then automatically
  sets that person's `role` to `admin` — immediately if they already
  have a confirmed account, or the moment they confirm their email if
  they don't yet. Keep **email confirmation enabled** in Supabase Auth:
  with it off, Supabase auto-confirms every signup, so anyone could
  register an invited address they don't own and become admin.
  Co-admins have full admin access, same as the original admin.

## WhatsApp payment hand-off

- The number customers send payment screenshots to is
  **+237678117309** by default, stored in the `settings` table
  (`key = 'whatsapp_number'`).
- It's shown on the order confirmation screen right after checkout,
  on the "Comment ça marche" page (step 2), and on the Contact page.
- Change it anytime from **Admin → Réglages** — no redeploy needed.

## Email notifications

- Configure the notification recipient in **Admin → Réglages**.
- Deploy the `submit-order` Supabase Edge Function and set the Supabase
  function secrets `RESEND_API_KEY` and `EMAIL_FROM` (a verified sender
  address in Resend). The Supabase project provides `SUPABASE_URL`,
  `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions.
- Optional secret `ALLOWED_ORIGINS` (comma-separated, e.g.
  `https://oasis-doc.com,http://localhost:5173`) restricts which
  sites may call the function. Each new order emails the admin only once.
- New orders email the admin; when an admin uploads a deliverable, the
  customer receives a private download link that expires after 48 hours.
  Optional secret `SITE_URL` (default `https://oasis-doc.com`) is used for
  the links back to the site in those emails.
- WhatsApp remains a click-to-open hand-off. Automatic WhatsApp delivery
  requires a WhatsApp Business API provider and approved business setup.

## Requirement field types (admin catalog manager)

When adding a field to a service (**Admin → Catalogue** → select a
service → "+ Ajouter un champ"), the admin picks one of:

| Type | Behaviour |
|---|---|
| `short_text` | single-line text input |
| `long_text` | multi-line textarea |
| `date` | date picker |
| `file_image` | single image upload |
| `file_pdf` | single PDF upload |
| `file_multi` | multiple files, any accepted format |

The catalog manager currently uses simple browser prompts for adding
categories/sections/services/fields, to keep v1 lean — swap these for
proper modal forms whenever you're ready to polish the UI.

## What's intentionally simple in v1 (per your "basic styling, I'll
## polish it myself" instruction)

- Plain Tailwind utility classes, no custom design system.
- No animations/transitions beyond hover states.
- Admin catalog CRUD uses `prompt()`/`confirm()` dialogs instead of
  full modal forms — fast to build, easy to replace.
- Cart lives in memory only (not persisted across a hard refresh),
  since it can hold `File` objects that can't be saved to
  localStorage. If that becomes a problem, swap it for IndexedDB.

## Project structure

```
src/
  components/     shared UI (Navbar, Footer, RequirementField, guards…)
  context/        Auth, Cart, Language (FR/EN) React contexts
  lib/            small helpers (WhatsApp link builder)
  pages/          one file per public page
  pages/admin/    admin panel pages (dashboard, requests, catalog, co-admins, settings)
supabase/
  migrations/     SQL schema + RLS policies + triggers (run once)
  seed.sql        example catalog data (optional, for testing)
  functions/      optional Edge Function stub (not wired up by default)
```

## Open items from the original spec (non-blocking, your call)

- Exact brand hex codes — `tailwind.config.js` currently uses values
  approximated from the logo; swap them in one place anytime.
- FAQ / Privacy / Terms page copy is placeholder text — replace in
  `src/pages/FAQ.jsx`, `Privacy.jsx`, `Terms.jsx`.
- No in-app payment gateway in v1 (confirmed) — WhatsApp hand-off as
  specced.
