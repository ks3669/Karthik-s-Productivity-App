-- Turns off "Delete my account". Accounts already deleted cannot be brought back.
-- Deleting someone in the Supabase dashboard then leaves their id on lines in other people's notes.
begin;
drop function if exists public.delete_my_account();
drop trigger if exists forget_person on auth.users;
drop function if exists contributions.forget_person();
drop function if exists contributions.forget_backups(uuid);
notify pgrst, 'reload schema';
commit;
