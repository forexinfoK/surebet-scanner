-- Einmalig im Supabase SQL Editor ausführen:
-- Die RLS-Policy begrenzt den Zugriff weiterhin auf den angemeldeten Benutzer.
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.scanner_tips to authenticated;
notify pgrst, 'reload schema';

-- Erlaubt angemeldeten Benutzern, ausschließlich ihre eigenen Tipp-Einträge zu löschen (für 'Auswertung zurücksetzen').
drop policy if exists "Users can delete own scanner tips" on public.scanner_tips;
create policy "Users can delete own scanner tips"
on public.scanner_tips for delete to authenticated
using (auth.uid() = user_id);
