-- Telegram bot intake for NurLife CRM. Only the server-side service role may access sessions.
create table if not exists public.telegram_bot_sessions (
  chat_id bigint primary key,
  telegram_user_id bigint not null,
  state text not null check (state in ('name', 'phone', 'request')),
  full_name text,
  phone text,
  updated_at timestamptz not null default now()
);

create index if not exists telegram_bot_sessions_updated_at_idx
  on public.telegram_bot_sessions (updated_at);

alter table public.telegram_bot_sessions enable row level security;
revoke all on public.telegram_bot_sessions from anon, authenticated;
grant all on public.telegram_bot_sessions to service_role;
