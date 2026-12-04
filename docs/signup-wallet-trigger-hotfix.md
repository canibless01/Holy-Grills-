# Sign-up wallet invariant hotfix — 4 December 2026

The deferred wallet reward balance constraint ran as the transaction caller.
Supabase Auth creates profiles and wallets through its existing elevated trigger,
but at commit its database role cannot read the private reward ledger. Auth
reported `permission denied for schema hg_internal`, rolling back registration.

The invariant now runs as its existing owner with a fixed search path and an
explicit wallets-only trigger context. The private schema remains unavailable
to Auth, anonymous users and students; no general ledger access is granted.
No balances, existing users, prices or orders are changed.

Verification:
- Reproduced the failure in isolated PostgreSQL using the production Auth handler
  and `supabase_auth_admin`, including deferred constraints.
- The same rollback-only registration passes after the migration.
- Ambassador reward and general/team wallet grant SQL conservation suites pass.
- Live migration applied successfully; private ACL checks remain restrictive.
- Live rollback-only Auth insertion creates both profile and wallet and flushes
  deferred constraints. This does not substitute for a genuine GoTrue signup.

The regression SQL in `tests/sql/signup_auth_role_rollback.sql` requires a local
Auth-role fixture with the production signup trigger and permission model.
It intentionally rolls back all records. Do not broaden production role access
to run this fixture. Confirm the final browser journey with a real user retry.
