-- 1. Create Showroom Tables
create table vehicles (
  id text primary key,
  chassis text not null,
  make_model text not null,
  year int not null,
  cc int not null,
  color text,
  status text not null default 'In Showroom',
  fob_jpy numeric default 0,
  freight_usd numeric default 0,
  fx_jpy numeric default 1.85,
  fx_usd numeric default 278.5,
  customs_pkr numeric default 0,
  clearing_pkr numeric default 0,
  landed_cost_pkr numeric not null,
  asking_price_pkr numeric default 0,
  sold_price_pkr numeric default 0,
  booking_advance_pkr numeric default 0,
  customer_name text,
  customer_phone text,
  created_by text,
  created_at timestamptz default now()
);

create table journal_entries (
  id text primary key,
  entry_date date not null default current_date,
  description text not null,
  reference text,
  created_by text,
  created_at timestamptz default now()
);

create table journal_lines (
  id uuid default gen_random_uuid() primary key,
  entry_id text references journal_entries(id) on delete cascade,
  account_code text not null,
  account_name text not null,
  debit numeric default 0,
  credit numeric default 0
);

create table audit_logs (
  id uuid default gen_random_uuid() primary key,
  user_email text not null,
  action text not null,
  details text,
  created_at timestamptz default now()
);

-- 2. Enable Security so ONLY logged-in showroom staff can access data
alter table vehicles enable row level security;
alter table journal_entries enable row level security;
alter table journal_lines enable row level security;
alter table audit_logs enable row level security;

create policy "Authenticated staff access vehicles" on vehicles for all to authenticated using (true) with check (true);
create policy "Authenticated staff access entries" on journal_entries for all to authenticated using (true) with check (true);
create policy "Authenticated staff access lines" on journal_lines for all to authenticated using (true) with check (true);
create policy "Authenticated staff access logs" on audit_logs for all to authenticated using (true) with check (true);

-- 3. Enable Live Real-Time Sync across all phones & laptops
alter publication supabase_realtime add table vehicles;
alter publication supabase_realtime add table journal_entries;
alter publication supabase_realtime add table audit_logs;
