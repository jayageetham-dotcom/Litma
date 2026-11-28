-- Tester's checks for migration 20261128140000_journals_private.sql on a local Postgres with
-- scripts/journal-lab/db-stub.sql and every migration applied (scripts/journal-lab/db-check.sh).
-- Each check prints PASS/FAIL. Never run against the Supabase project.
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
create or replace function pg_temp.expect_error(sql text, want text) returns text language plpgsql as $$
begin
  execute sql;
  return 'FAIL (no error): ' || sql;
exception when others then
  return case when sqlstate = want then 'PASS ' || sqlstate || ' ' || sqlerrm else 'FAIL ' || sqlstate || ' ' || sqlerrm || ' (want ' || want || '): ' || sql end;
end $$;
create or replace function pg_temp.expect_ok(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return 'PASS ok: ' || left(sql, 90);
exception when others then
  return 'FAIL ' || sqlstate || ' ' || sqlerrm || ': ' || sql;
end $$;

insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'a@example.test'), ('22222222-2222-2222-2222-222222222222', 'b@example.test');

-- legacy rows made before the rule: drop the trigger, add shared journals, then re-run the migration
drop trigger documents_journals_private on public.documents;
insert into public.documents (id, user_id, title, kind, is_public, share_id, updated_at)
values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'old shared journal', 'diary', true, 'oldshare0001', '2026-01-01T00:00:00Z'),
       ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'old unshared journal, id kept', 'diary', false, 'oldshare0002', '2026-01-02T00:00:00Z'),
       ('aaaaaaaa-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'shared story', 'story', true, 'storyshare03', '2026-01-03T00:00:00Z');
\i supabase/migrations/20261128140000_journals_private.sql
select case when count(*) = 0 then 'PASS legacy journal shares revoked' else 'FAIL legacy journal shares left: ' || count(*) end from public.documents where kind = 'diary' and (is_public or share_id is not null);
select case when updated_at = '2026-01-01T00:00:00Z' then 'PASS revoke kept updated_at (touch paused)' else 'FAIL revoke changed updated_at to ' || updated_at end from public.documents where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select case when is_public and share_id = 'storyshare03' then 'PASS other kinds keep their shares' else 'FAIL story share changed' end from public.documents where id = 'aaaaaaaa-0000-0000-0000-000000000003';
select case when tgenabled = 'O' then 'PASS documents_touch enabled again' else 'FAIL documents_touch state ' || tgenabled::text end from pg_trigger where tgname = 'documents_touch';

-- as the writer, through RLS (like PostgREST)
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select pg_temp.expect_error($$insert into public.documents (user_id, title, kind, is_public, share_id) values ('11111111-1111-1111-1111-111111111111', 'j', 'diary', true, 'x1')$$, '23514');
select pg_temp.expect_error($$insert into public.documents (user_id, title, kind, share_id) values ('11111111-1111-1111-1111-111111111111', 'j', 'diary', 'x2')$$, '23514');
select pg_temp.expect_error($$insert into public.documents (user_id, title, kind, is_public) values ('11111111-1111-1111-1111-111111111111', 'j', 'diary', true)$$, '23514');
select pg_temp.expect_ok($$insert into public.documents (id, user_id, title, kind) values ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'new journal', 'diary')$$);
select pg_temp.expect_error($$update public.documents set is_public = true, share_id = 'x3' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '23514');
select pg_temp.expect_error($$update public.documents set share_id = 'x4' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '23514');
select pg_temp.expect_ok($$update public.documents set content = '{"type":"doc"}', title = 'renamed', is_public = false, share_id = null where id = 'bbbbbbbb-0000-0000-0000-000000000001'$$);
select case when updated_at > now() - interval '1 minute' then 'PASS journal update still touches updated_at' else 'FAIL updated_at not touched' end from public.documents where id = 'bbbbbbbb-0000-0000-0000-000000000001';
-- the offline outbox sends upserts
select pg_temp.expect_ok($$insert into public.documents (id, user_id, title, kind, is_public) values ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'upsert', 'diary', false) on conflict (id) do update set title = excluded.title$$);
select pg_temp.expect_error($$insert into public.documents (id, user_id, title, kind, is_public, share_id) values ('bbbbbbbb-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'upsert', 'diary', true, 'x5') on conflict (id) do update set is_public = excluded.is_public, share_id = excluded.share_id$$, '23514');
-- a shared story turned into a journal
select pg_temp.expect_error($$update public.documents set kind = 'diary' where id = 'aaaaaaaa-0000-0000-0000-000000000003'$$, '23514');
-- a story can still be shared and unshared
select pg_temp.expect_ok($$insert into public.documents (id, user_id, title, kind) values ('bbbbbbbb-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'story', 'story')$$);
select pg_temp.expect_ok($$update public.documents set is_public = true, share_id = 'storynew0001' where id = 'bbbbbbbb-0000-0000-0000-000000000002'$$);
select pg_temp.expect_ok($$update public.documents set is_public = false, share_id = null where id = 'bbbbbbbb-0000-0000-0000-000000000002'$$);
-- a journal turned into a story can be shared (the rule follows the kind)
select pg_temp.expect_ok($$update public.documents set kind = 'story' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$$);
select pg_temp.expect_ok($$update public.documents set is_public = true, share_id = 'wasjournal01' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$$);
-- and back to a journal while shared: refused
select pg_temp.expect_error($$update public.documents set kind = 'diary' where id = 'bbbbbbbb-0000-0000-0000-000000000001'$$, '23514');
-- the writer can't call the trigger function directly
select pg_temp.expect_error($$select public.journals_stay_private()$$, '42501');
reset role;

-- visitors: no journal readable by share id, through the table or shared_document()
set role anon;
select case when count(*) = 0 then 'PASS anon reads no journal' else 'FAIL anon reads ' || count(*) || ' journals' end from public.documents where kind = 'diary';
reset role;
select case when to_regprocedure('public.shared_document(text)') is null then 'SKIP shared_document(text) not found'
  else (select case when public.shared_document('oldshare0001') is null then 'PASS shared_document gives nothing for a revoked journal link' else 'FAIL shared_document still serves the old journal link' end) end;
