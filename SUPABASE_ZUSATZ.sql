-- Einmalig im Supabase SQL Editor ausführen:
-- Die RLS-Policy begrenzt den Zugriff weiterhin auf den angemeldeten Benutzer.
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.scanner_tips to authenticated;
notify pgrst, 'reload schema';
