-- updated_at tracking for mutable tables so incremental sync can detect changes
-- (created_at alone misses updates like meal completion, payment status, approvals).

create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'items','suppliers','recipes','users','purchases','meals','meal_plans',
    'stock_adjustments','stock_transfers','notifications','budgets','expenses',
    'stock_issues','wastage','organizations'
  ] loop
    execute format('alter table %I add column if not exists updated_at timestamptz', t);
    execute format('drop trigger if exists trg_%I_updated_at on %I', t, t);
    execute format(
      'create trigger trg_%I_updated_at before update on %I for each row execute function set_updated_at()',
      t, t);
  end loop;
end $$;
