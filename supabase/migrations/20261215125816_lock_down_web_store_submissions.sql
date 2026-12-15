-- Lock down the idempotency ledger used by the public Telegram checkout.
-- The checkout route calls this function with the server-only service_role key.
-- Browser clients must use the authenticated server endpoint instead of direct table/RPC access.

alter table public.web_store_submissions enable row level security;

revoke all privileges on table public.web_store_submissions from public, anon, authenticated;

revoke all privileges on function public.submit_web_store_order(uuid, text, text, text, text, jsonb)
  from public, anon, authenticated;

grant execute on function public.submit_web_store_order(uuid, text, text, text, text, jsonb)
  to service_role;
