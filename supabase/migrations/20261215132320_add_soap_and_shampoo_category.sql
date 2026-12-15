insert into public.categories (name, parent_id, sort_order, is_active)
select 'Мыло и шампуни', null, 100, true
where not exists (
  select 1
  from public.categories
  where parent_id is null
    and lower(btrim(name)) = lower('Мыло и шампуни')
);
