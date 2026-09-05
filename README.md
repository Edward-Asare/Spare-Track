# SpareTrack

SpareTrack is a sales and debtor tracker for a spare parts shop. Shop staff record cash and credit sales, see who still owes money, and collect later payments against that debt.

It is intentionally small. There is no inventory, purchasing, suppliers, payroll, or accounting. Access is limited to users an administrator creates. There is no public sign-up.

## Tech stack

- React 19 and TypeScript
- Vite
- Tailwind CSS v4
- React Router
- Supabase (Postgres, Auth, Row Level Security)

## Features

- Email and password login (no self-registration)
- Dashboard for today's sales
- Record a sale with one or more items, quantities, unit prices, and a single payment for the whole transaction
- Cash sales need no customer and do not create a customer record
- Partial and unpaid sales require a customer
- Sales history with search, date, and payment-status filters
- Debtors list with aggregated outstanding balances
- Record later payments against a customer's oldest credit sales first
- Daily sales by `sale_date`, with later debt payments listed separately

## Installation

```bash
npm install
```

Copy the environment template and add your Supabase values:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

## Environment variables

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Project URL from **Project Settings → API** |
| `VITE_SUPABASE_ANON_KEY` | `anon` `public` key from the same page |

Never put the `service_role` key in `.env`, the frontend, or any `VITE_` variable. That key bypasses Row Level Security.

## Supabase setup

1. Create a project at [supabase.com](https://supabase.com).
2. Open **Project Settings → API** and copy the project URL and `anon` `public` key into `.env`.
3. Apply the database migrations (see below).
4. Turn off public sign-up (see **Creating users**).
5. Create staff accounts in **Authentication → Users**.

## Database setup

The schema lives in `supabase/migrations/` and must be applied in order:

1. `20260905140900_create_customers_sales_payments.sql` — tables, constraints, indexes, RLS
2. `20260905153500_record_customer_payment.sql` — atomic later-payment function
3. `20260905161600_security_hardening.sql` — owner stamping and payment alignment
4. `20260905174500_payment_integrity.sql` — payment insert guard and cash-conversion protection
5. `20260905183700_multi_item_sales.sql` — `sale_items`, multi-item record/update RPCs, and backfill

### Option A: Supabase CLI

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

### Option B: SQL Editor

In the Supabase Dashboard, open **SQL Editor** and run each migration file from top to bottom, in the order above.

### Tables

| Table | Purpose |
| --- | --- |
| `customers` | Credit customers only. Cash sales never insert a row here. |
| `sales` | Shop sales (one row per transaction). `customer_id` is NULL for cash sales. |
| `sale_items` | Line items that belong to a sale. Outstanding debt lives on the sale, not on each item. |
| `payments` | Later collections against outstanding credit. Always tied to a sale. |

Foreign keys:

- `customers.user_id` → `auth.users`
- `sales.user_id` → `auth.users`
- `sales.customer_id` → `customers` (nullable, `ON DELETE RESTRICT`)
- `sale_items.sale_id` → `sales` (`ON DELETE CASCADE`)
- `payments.user_id` → `auth.users`
- `payments.customer_id` → `customers` (`ON DELETE RESTRICT`)
- `payments.sale_id` → `sales` (`NOT NULL`, `ON DELETE CASCADE`)

Checks keep quantity positive, money non-negative, `sale_items.line_total = round(quantity * unit_price, 2)`, `sales.total_amount` equal to the sum of its line totals, `outstanding_amount = total_amount - amount_paid`, and `payment_status` in `paid` / `partial` / `unpaid` consistent with those amounts. Credit sales (`partial` or `unpaid`) require a customer. Cash sales stay `paid` with `customer_id` NULL.

## RLS setup

Row Level Security is enabled and forced on `customers`, `sales`, `sale_items`, and `payments`. The `anon` role has no table access. Authenticated users can only read and write their own rows (`user_id = auth.uid()`). `sale_items` are limited to rows whose parent sale belongs to the caller.

Ownership is stamped from the JWT on insert and update, so a client cannot attach rows to another user. Sales cannot point at another user's customer. Payments must belong to the caller's customer and sale.

Later payments are applied only through `record_customer_payment`. Direct inserts into `payments` are rejected. A credit sale that already has later payments cannot be converted into a cash sale. New and edited sales go through `record_sale` and `update_sale` so the sale, its line items, and any customer row are written in one transaction.

After changing functions or policies, PostgREST is notified to reload the schema.

## Creating users manually

SpareTrack does not include registration. Create each account in the Supabase Dashboard:

1. Open **Authentication → Users**.
2. Click **Add user**.
3. Choose **Create new user**.
4. Enter the user's email address and a password.
5. Enable **Auto Confirm User** so they can log in immediately.
6. Save the user.

Give the email and password to the user over a private channel. They sign in at `/login`.

### Disable public registration

1. Open **Authentication → Sign In / Providers** (or **Authentication → Settings**).
2. Turn off **Allow new users to sign up**.

Keep Email login enabled so existing users can still sign in.

## Running locally

```bash
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`). Sign in with a user created in Supabase.

Unauthenticated visits to `/dashboard`, `/sales`, `/sales/new`, `/debtors`, and `/daily-sales` redirect to `/login`. Sessions persist in the browser. **Log out** in the sidebar ends the session.

## Production build

```bash
npm run build
npm run preview
```

`npm run build` type-checks with `tsc -b` and writes static files to `dist/`. `npm run preview` serves that folder locally.

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` before building. Vite inlines them at build time.

## Deployment

Deploy the `dist` folder as a static site. This is a single-page app, so unknown paths must serve `index.html`.

1. Apply all Supabase migrations to the production project.
2. Disable public sign-up and create staff users.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the host's environment.
4. Build and deploy `dist`.

### Vercel

This repo includes `vercel.json` with a rewrite to `index.html`. Import the project, add the two `VITE_` environment variables, and deploy.

### Netlify

`public/_redirects` is copied into `dist` and rewrites all routes to `index.html`. Add the same two environment variables in **Site configuration → Environment variables**.

### Nginx

```nginx
location / {
  try_files $uri $uri/ /index.html;
}
```

## Payment and debt rules

- Cash / paid-in-full: no customer fields, `customer_id` stays NULL, no customer row.
- Partial and pay-later: customer name is required. The same name and phone reuse an existing customer.
- A customer can have many credit sales. Debtors shows the sum of `outstanding_amount`.
- Later payments go through `record_customer_payment`, oldest sale first, and cannot exceed the outstanding balance.
- When outstanding reaches 0, the customer leaves the Debtors list.
- Daily sales uses `sale_date`. Later collections appear under **Debt Payments Received**, not as new sales.
# Spare-Track
# Spare-Track
