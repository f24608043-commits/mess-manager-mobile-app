-- Migration 007: Add last_seen_at column to mess_devices for heartbeat tracking
-- This allows devices to be marked as online/offline based on recent activity

-- Add last_seen_at column
alter table public.mess_devices
  add column if not exists last_seen_at timestamptz;

-- Create index for efficient queries on active devices
create index if not exists idx_mess_devices_last_seen on public.mess_devices(last_seen_at desc);

-- Notify PostgREST to reload schema
notify pgrst, 'reload schema';
