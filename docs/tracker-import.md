# Old tracker import: the rules

The old tracker is the Google Sheet's "Master" tab, downloaded as CSV. It comes into the bookings once, as finished past orders. The rules live in code in `components/Dashboard/lib/trackerImport.ts`, which `scripts/import-tracker.mjs` uses (there's no admin page for it: Claude runs it on request). This page says the same rules in words.

## Each row

- **Date:** the second "Month" column. The first one is the sheet's month label, used only to check each month's total.
- **Paid:** "Paid" means paid. Anything else stays Not paid. Imported orders never show in to-dos, reminders or the unpaid count, and never cancel themselves.
- **No name:** the order comes in as "No name".
- **Empty lines:** skipped.

## Services

| In the sheet | Comes in as |
|---|---|
| Call - 30 Mins / Call - 1 Hour | Call · 30 Menit / 60 Menit |
| Extra Call - 15 Minutes | Call · Tambahan 15 Menit |
| Off Hour Call 30min | Call · 30 Menit, at the price paid, note "off hours" |
| Chat - 1 / 3 Question | Chat · 1 / 3 Pertanyaan |
| PROMO … chat 1 / 3 question | the same chat, at the price paid (no "Promo") |
| Meetup - 1st Hour | Meetup · Jam Pertama |
| Meetup - Next hour, 2026 Meetup Next Hour | Meetup · Jam Berikutnya, at the price paid (the old Rp 300K, the 2026 Rp 360K) |
| (2026) Extra Meetup - 30 / 45 mins | Meetup · Tambahan 30 / 45 Menit |
| New Year Reading | New Year Reading (its own service) |
| Operation Happy Birthday | Pay as you like, at the price paid, noted "Birthday promo" |
| Bundle Call 30min Purchase | Call bundle · 11 calls (its own service, only from the tracker; no longer sold), at the price paid |
| Bundle Call 30min Usage | Call · 30 Menit at Rp 0, noted "From bundle", linked to its bundle (see below) |

## Call bundles

One bundle is 11 calls (Mayanov, 2026-12-07). A customer's calls from bundles, in the sheet's order, fill that customer's bundles in the order bought, 11 each: calls 1–11 are the first bundle, 12–22 the second, and so on. (The sheet's "dah terakhir" on row 1154 comes out as call 11 of 11.) A call can come a little before the next bundle was paid for; `check` says how many. Each call is saved with `bundleRef` (the bundle's booking id) and `bundleCall` (1–11), the bundle with `bundleSize` 11. In the admin, the bundle's booking shows "Calls used X of 11", and each call shows the bundle it came from. The bundle's money counts once, in the month it was bought, under Call bundle; its calls count as Calls at Rp 0. Calls beyond what the bundles hold would be held ("Bundle calls with no bundle left"); there are none.

## "Others", read from the note

- **Event:** a note with "event", "DP" or "pelunasan". It's named from the note, e.g. "Event · Grand Dafam". A deposit and its balance ("DP event X" and "pelunasan event X") come in as one order, on the deposit's day, with both amounts in the note.
- **Tip:** a note that is only "tip". A tip isn't a service: it goes on the same customer's order on the same day (the nearest row above, otherwise below) as that order's tip, kept apart from its price. The admin shows it in the booking and counts it in the Money report. A tip with no such order is held ("Tips with no order").
- **Monthly zodiac:** a note with "zodiac": Monthly zodiac, a service of its own (never booked on the website or added in the admin).
- **chat bule $20, $20, 20$:** 5-Card Deep, Global (the English site).
- **INT call 30 min:** Call · 30 Menit, Global (the same as a Live Session).
- **chat 2 pertanyaan:** Chat · 2 Pertanyaan.
- **additional / extra 30 min:** Meetup · Tambahan 30 Menit.
- **Any other note:** Other, named from the note.
- **No note:** Other, noted "no note in the tracker" (Mayanov, 2026-12-07). For some customers Mayanov said what these were; their rules are kept outside the repo with their names, in `~/.mayanov/tracker-customers.json` (`{ "<name>": "closest" | "call60" | … }`):
  - `closest`: the service whose price is the nearest at or below the amount (Chat 1 question Rp 140,000, Call 30 min Rp 220,000, Chat 3 questions Rp 315,000, Call 1 hour Rp 360,000, Meetup first hour Rp 450,000: the sheet's prices 2024–2026); the rest is the order's tip.
    A meetup can be longer: the first hour plus next hours (Rp 300,000 each) and an extra 30 or 45 minutes (Rp 180,000 / Rp 225,000), the longest there is for the amount (e.g. Rp 750,000 = first hour + 1 next hour). These are the meetup prices until the 2026 ones (June 2026).
  - a service (`call60`, `chat1`, `call30`, `chat3`, `meetup`): that service, the rest its tip. A row below that service's price is a tip on the customer's order before it (same day, like the tip rows).
  A `closest` row below every price stays Other; `check` lists it.
- **Per row** (the same file, `rows`, by sheet row): `tip` (a tip on that person's order that day, like the tip rows), `extra:<more time>` (more time on that order: it becomes one longer order, e.g. "Sesi Tatap Muka · Jam Pertama + Tambahan 30 Menit", at the price paid), or `extra+tip:<more time>` (the usual price of that time, the rest its tip). Usual prices: a meetup hour (Jam Berikutnya) was Rp 300,000, Rp 360,000 from the 2026 prices (10 June 2026); 30 min is half of it, 45 min three quarters, 1,5 Jam one and a half. `check` lists a price paid that isn't the usual one.
- **kurang bayar:** the rest of an order's price, paid after: added to the price of the same customer's order that day (the nearest row above, else below), noted "kurang bayar Rp … paid after". One with no such order is held.

## Importing again

Each order's id comes from its contents. An order already imported (by its sheet row) is left alone; a row whose order the rules have changed since is updated in place (price, note), never added twice. `dry` lists both.

## Running it

```
node scripts/import-tracker.mjs check <file.csv>    # what comes in; no database
node scripts/import-tracker.mjs dry <file.csv>      # also reads what the database has
node scripts/import-tracker.mjs write <file.csv>    # saves, as one import (prints its id)
node scripts/import-tracker.mjs undo <importId>     # takes that import back out
```

- Each order's id comes from its contents, so writing twice adds nothing twice.
- Keep the CSV outside the repo: it holds customer details.
