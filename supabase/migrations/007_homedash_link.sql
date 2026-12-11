-- HomeDash shows the Expense Tracker inside its Budget section without a sign-in.
-- Each HomeDash device proves itself with a token derived from its secret sync code;
-- only the SHA-256 of that token is stored. The et-homedash edge function (service role)
-- is the only reader and writer: row level security is on with no policies.
create table if not exists public.et_homedash_links (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.et_homedash_links enable row level security;
revoke all on public.et_homedash_links from anon, authenticated;
