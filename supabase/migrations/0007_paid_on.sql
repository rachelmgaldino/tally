-- The day a lançamento was actually paid or received, which can differ from
-- its own date (paid late or early). Null on entries saved before this
-- column existed, on pending entries, transfers and card purchases: those
-- count from their own date.
alter table public.transactions
  add column paid_on date;
