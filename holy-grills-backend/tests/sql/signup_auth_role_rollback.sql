-- Disposable role harness: exact production Auth trigger and helper loaded first.
-- The transaction must reach the deferred phase under the Auth role, then roll back.
BEGIN;
SET LOCAL ROLE supabase_auth_admin;
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('ee770002-0000-4000-8000-000000000001','signup-rollback@example.invalid','{"full_name":"Rollback signup fixture"}'::jsonb);
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
