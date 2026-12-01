# Plan payments: going live

The only card payments on Bookplus are **businesses paying for their Bookplus
plan** (a free trial, then a monthly subscription). Clients never pay by card
through Bookplus: they pay the business directly, and Bookplus takes no
commission. Plan payments are built and deployed, but **switched off**. This is
the list of everything that must be true before they are switched on, and how
to switch them on (and off again).

Nothing here is done by code alone: most items need the owner, PayGate or a
lawyer. Tick them off in the admin console as they are done: **Admin console →
Settings → Go-live checklist**. Each item there records who confirmed it, when,
and a note.

## 1. Launch gates (Settings → Go-live checklist)

| Gate | Who | What "done" means |
|---|---|---|
| PayGate approval | Owner | PayGate's **written** approval of recurring billing: PayVault enabled, and a card saved on terminal 1 can be charged on terminal 2 (and which terminal deletes it). |
| Prices approved | Owner | The owner has approved the Basic plan's prices (Settings → Plan prices). |
| Legal clearance | Owner | The legal position for charging businesses monthly is on record. |
| Terms reviewed | Lawyer | The lawyer has reviewed the plan clauses (section 2). |
| Live test passed | Builder + owner | Section 6 done on the live account. |

## 2. Legal text (lawyer)

Switch: `subscriptionBillingEnabled` in `packages/config/features.mjs` (off).
While off, the business terms keep only "we will tell you about any fee before
it applies". When on, they add:

- `terms.mjs`: business terms "Your Bookplus plan" (kept free, the trial,
  prices fixed at the trial, the first payment with 3D Secure, **the authority
  to charge the saved card every month until cancelled**, failed payments,
  14 days' notice of a price rise, cancelling, refunds of errors, deleting the
  saved card), and "Fees" pointing at it (no booking fee, no commission);
- `privacy.mjs` (business): the plan and the saved-card token, why, PayGate,
  how long;
- `notice.mjs` (business): "Paying for your Bookplus plan" (who is paid, the
  currency, the country, card security, where the cancelling and refund rules
  are: what PayGate checks on the website).

They are written to match what the code does (each clause notes the code it
rests on). Decisions marked `DECISION` in `terms.mjs` are built as written: the
7-day retry window and what pausing means, cancelling at the end of the paid
month with no part-month refunds, and deleting the saved card at PayGate when
the plan ends or the card is replaced. They are still the owner's decisions to
confirm. For the lawyer: the recurring-charge authority, no part-month refunds,
pausing for non-payment, replacing a card by paying the next month, VAT on the
plan price (Settings → Plan prices), how long financial records are kept ("for
as long as the law requires" until a period is confirmed; the proposal is 5
years, `ACCOUNTING_RECORDS_YEARS` in `apps/api/src/constants/retention.js`), and
whether to add any liability, indemnity or governing-law clause (removed in
September 2026 pending legal advice).

After the review, update the "last updated" dates (`TERMS_LAST_UPDATED`,
`PRIVACY_LAST_UPDATED`, `NOTICE_LAST_UPDATED`).

## 3. PayGate terminals

PayGate gives two terminals, each with a PGID, an Encryption Key and a login
for map.paygate.co.za:

- **"One time and tokenization"** (3D Secure, terminal 1): a business's first
  payment and any payment with a new card, which also saves the card.
- **"NON3DS"** (terminal 2): charging a business's saved card each month, with
  nobody present (`PAYGATE_RECURRING_*`, section 7).

The map.paygate.co.za logins are for people (transactions, refunds, settlement
reports), never for the server. Never paste a terminal's details into chat, a
ticket or the repository.

On the server, in `/app/.env.production`:

```
PAYGATE_ID=
PAYGATE_PASSWORD=
PAYGATE_CALLBACK_BASE_URL=https://api.bookplus.pro
MFA_ENCRYPTION_KEY=
```

- `PAYGATE_ID`: terminal 1's PGID.
- `PAYGATE_PASSWORD`: terminal 1's Encryption Key.
- `MFA_ENCRYPTION_KEY`: make it once with `openssl rand -hex 32`, before any
  admin turns on two-step sign-in, and never change it.

Optional: `MFA_SESSION_HOURS` (default 12) and `PAYGATE_ENCRYPTION_KEY` (below).

Reload the API so it reads the file (`docker compose restart` does not):

```
cd /app
docker compose up -d --force-recreate server
```

Then **check the connection**: admin console → Settings → Go-live checklist →
"Check the PayGate connection". It opens a N$5.00 test session at PayGate that
nobody pays and shows, check by check, whether PayGate accepts the ID and
password, signs with the key Bookplus checks, and can reach Bookplus. If it
says PayGate signs with a different key, add `PAYGATE_ENCRYPTION_KEY=<the
terminal's Encryption Key>`, reload the API and check again.

## 4. Switching on

1. `SUBSCRIPTION_BILLING_ENABLED=true` in `/app/.env.production`, then reload
   the API as above.
2. In the code: `packages/config/features.mjs` → `subscriptionBillingEnabled:
   true`, merged through a pull request (merging to main deploys). It adds the
   plan clauses to the legal pages.
3. Show plans to businesses: admin console → Money → Subscriptions.

## 5. How plan payments work

Off until `SUBSCRIPTION_BILLING_ENABLED=true`. It follows the Business
Subscription Terms (November 2026): 60 days free, then N$79.99 for the first
paid month (46.67% off), then N$149.99 a month. These are the starting values
of a new installation (`PlatformSettings.DEFAULTS`); on the live server a
director sets them in the admin console (Settings → Plan prices), and each
business keeps the prices it registered with. The sign-up page shows them, with
the billing dates, once plans are shown to businesses
(`GET /api/subscriptions/plan`).

**Starting the plan.** A business on its free trial (or whose trial has ended,
or whose plan ended) presses **Account → Your plan → Add card and start plan**:
it pays its first month on PayGate's page with terminal 1 ("One time and
tokenization", the `PAYGATE_*` settings above, 3D Secure), and PayGate saves
the card in its vault. Adding a card early never shortens the trial: the paid
month starts when it ends. Bookplus keeps PayGate's card token and the brand,
last 4 digits and expiry; never the card number.

**Monthly payments.** An hourly job (one API instance at a time) charges the
saved card on terminal 2 ("NON3DS", `PAYGATE_RECURRING_*`) when the paid month
is up, for the month that starts there. The owner is reminded by email and
in the app 3 days before each payment (amount, date, card), and gets a receipt
for each one.

- **Not through:** the plan is past due (the business is still listed). The
  card is tried again 1, 2 and 4 days after the first failure, and the owner
  can pay with another card meanwhile. Still unpaid 5 days after the first
  failure (the grace period): the plan is **paused** (`User.billingPausedAt`):
  clients cannot make new online bookings with it, and its openings are left
  out of search, until the unpaid month is paid with a card. A pause does not
  cancel the plan or what is owed: the oldest unpaid month is paid first, then
  the saved (new) card is charged for any other months owed, one per hourly
  run. The business stays listed (its page
  says it isn't taking online bookings), keeps its dashboard, calendar,
  clients and booking history, and can still add bookings to its own
  calendar. Nothing is deleted.
- **The free trial ending:** the owner is reminded 7 days and 1 day before.
  If it ends with no month paid, new online bookings are paused the same way
  until the first month is paid. A plan that ends after a cancel is paused
  too, until a plan is started again.
- **Price rise** (the introductory month ending): the owner is told as soon
  as the introductory month is paid (up to 31 days before the first payment at
  the standard price). If that notice did not go out at least 14 days before,
  that month is charged at the old price. A revision of the price list only
  applies to new businesses; the terms promise 30 days' notice before a
  revised fee applies to an existing one, which would need building first.
- **Cancel:** nothing more is charged, the plan runs to the end of the paid
  month, then ends. "Keep my plan" undoes it until then. Cancelling with a
  month unpaid ends the plan at once (a paused business stays hidden until it
  starts a plan again).
- **Replace card:** the owner pays the next month on PayGate's page with the
  new card (the oldest unpaid one while past due or paused); the new card
  replaces the saved one.
- **Saved cards are deleted at PayGate** when a plan ends, a card is replaced,
  the account is closed, or a director keeps the business free. A queue
  (`VaultDeletion`) retries for about two days; if PayGate still refuses, the
  team gets an alert to delete it by hand at map.paygate.co.za.

**Never charged twice.** A plan is claimed before its card is charged and never
charged while a payment for it is open. If PayGate cannot be reached in the
middle of a charge, the outcome is unknown: the payment is **flagged**, the
team is alerted, and that business is not charged again until someone checks
the transaction at map.paygate.co.za (by its `BS…` reference). A payment that
went through but could not be applied (for example a new card and the monthly
payment both paid the same month) is also flagged, not applied twice. The admin
console (Money → Subscriptions) shows how many are flagged; refund or apply each
by hand after checking it at PayGate.

It is offered only when all of these are true:

1. `SUBSCRIPTION_BILLING_ENABLED=true` in `/app/.env.production` (default off;
   while off, every card route for plans answers 404 and nothing is charged).
2. Plans are shown to businesses (admin console → Money → Subscriptions), or
   the business is a **test business** (section 6).
3. Both terminals are set: `PAYGATE_ID` / `PAYGATE_PASSWORD`, and
   `PAYGATE_RECURRING_ID` / `PAYGATE_RECURRING_PASSWORD` (below).
4. **PayVault is on for both terminals** at PayGate, and PayGate has
   confirmed in writing that a card saved on terminal 1 (with the first
   payment, 3D Secure) can be charged on terminal 2 (NON3DS,
   merchant-initiated, no CVV), and which terminal deletes it (the code
   deletes on terminal 1).

The PayHost formats themselves (saving a card with the first payment,
charging it each month, deleting it) are in `apps/api/src/services/paygate.js`
("vault" section), taken from PayHost's WSDL and checked on PayGate's test
gateway with its public test account and test cards: saving the card and
reading it back (VaultId, masked number, expiry, brand), a merchant-initiated
charge (PayGate refuses it on a 3D Secure terminal, which is why the monthly
payment uses NON3DS), and deleting a card. PayGate's public test account
without 3D Secure did not accept its documented password, so the first real
monthly charge is checked live (step below).

**First live check, before telling businesses:** the test-business run in
section 6 (a Bookplus-owned business pays its first month with a real card and
its next month is charged at once on the NON3DS terminal), watched in the API
log and at map.paygate.co.za. If PayGate answers that the token is unknown on
that terminal, the two terminals do not share the vault: switch
`SUBSCRIPTION_BILLING_ENABLED` off and ask PayGate to link them.

## 6. Test run

1. **PayGate's test account** (the public PayHost test credentials from
   PayGate's documentation): a business starts its plan (approved card, then a
   declined one and "Try again"), a monthly charge goes through, a failed one
   is retried, the card is replaced, the plan is cancelled and kept.
2. **Live, small, with a test business** (plans stay hidden from everyone
   else):
   1. Put the NON3DS terminal on the server (section 7), set
      `SUBSCRIPTION_BILLING_ENABLED=true` and reload the API. While plans are
      hidden, the hourly billing job only touches test businesses: no other
      business is reminded, paused or charged.
   2. Admin console → Money → Subscriptions: on a business Bookplus owns,
      **Make test business** (a director, with a reason). Only it sees
      **Account → Your plan**.
   3. **End trial now**, then sign in as that business and **Add card and
      start plan** with a real card (terminal 1, 3D Secure). The card is saved.
   4. **Charge next month now**: the saved card is charged straight away on
      the NON3DS terminal, as the monthly payment would be. The message says
      what PayGate answered. If PayGate says the card token is unknown, the two
      terminals do not share the vault: switch `SUBSCRIPTION_BILLING_ENABLED`
      off and ask PayGate to link them.
   5. Refund both payments at map.paygate.co.za and see them on the card
      statement; then cancel the plan (or **Keep free**) and **Stop testing**.

   Every step is in the audit log (`subscription.test_start`,
   `test_end_trial`, `test_charge_now`, `test_stop`). "Charge next month now"
   brings the paid-up date forward to now, so use it only on a test business.

Before launch: off-site backups running (`ops/backup/README.md`),
`ALERT_WEBHOOK_URL` set so payment errors reach the team, and at least two
admins with the money roles, each with two-step sign-in on.

## 7. Putting the NON3DS terminal on the server

Only when switching plans on. Run on the server; each `read -rs` asks for a
value without showing it, and nothing below prints it:

```
cd /app
[ -e .env.production.bak ] || cp -p .env.production .env.production.bak
read -rs -p 'NON3DS PGID: ' RID; echo
read -rs -p 'NON3DS Encryption Key: ' RKEY; echo
sed -i '/^PAYGATE_RECURRING_\(ID\|PASSWORD\)=/d' .env.production
{ [ -z "$(tail -c1 .env.production)" ] || echo; printf 'PAYGATE_RECURRING_ID=%s\nPAYGATE_RECURRING_PASSWORD=%s\n' "$RID" "$RKEY"; } >> .env.production
unset RID RKEY
grep -cE '^PAYGATE_RECURRING_(ID|PASSWORD)=.+' .env.production   # 2
chmod 600 .env.production
docker compose up -d --force-recreate server
```

If that terminal signs with a different key than its Encryption Key, add
`PAYGATE_RECURRING_ENCRYPTION_KEY` the same way. Remove `.env.production.bak`
with `shred -u` once the API is running.

PayGate's callbacks for plans go to `/api/subscriptions/paygate/notify` and
`/return` on `PAYGATE_CALLBACK_BASE_URL`. Each one is checked by its checksum
and then by asking PayGate, and applying a payment twice changes nothing.
Every step is in the financial audit log: `subscription.checkout_start`,
`first_payment`, `card_payment`, `renewal_start`, `renewal_payment`,
`payment_failed`, `paused`, `cancel`, `keep`, `ended`, `card_deleted`.

## Switching off again

Set `SUBSCRIPTION_BILLING_ENABLED=false` and reload the API. Nothing more is
charged and the card routes for plans answer 404. While it is off, PayGate's
callbacks for plans are refused, so switch off when no first payment is in
progress; a payment that was can be checked at map.paygate.co.za by its `BS…`
reference.
