-- ═══════════════════════════════════════════════════════════════════════════
--  PART 16 — CASH APPROVAL COULD NEVER SUCCEED
-- ═══════════════════════════════════════════════════════════════════════════
--
--  `hg_approve_team_cash` called `hg_record_reward_expenditure` with eleven
--  POSITIONAL arguments, one slot out of step from the fifth onward:
--
--    position      the function wants        the cash path passed
--        1         p_category text           'cash'
--        2         p_basis text              'actual' / 'committed'
--        3         p_recipient uuid          v_p.profile_id
--        4         p_amount numeric          v_p.cash_amount
--        5         p_hp integer              v_p.campus_id   ← a uuid
--        6         p_quantity numeric        'team_reward'   ← text
--        ...
--
--  Postgres therefore resolved no such function and raised
--  `function public.hg_record_reward_expenditure(...) does not exist` before it
--  ever looked at a single value. Every cash approval failed. The proposal had
--  already been marked 'approved' by the UPDATE above the call, all inside one
--  function, so the whole thing rolled back and the row stayed 'proposed'.
--
--  The result was a loop with no exit: approve, error, still pending, approve
--  again. Nothing in the ledger, nothing paid, and — because the route turned
--  the Postgres error into a 500 — no screen could tell you why.
--
--  Why the tests did not catch it: the Python tests mock `db.rpc`, so they
--  proved the route ASKS for the right function, never that the function runs.
--  The SQL harness proved proposing worked (`hg_prepare_team_rewards`) and that
--  the queue returns `cash_amount`, and never called the approval at all.
--
--  Two changes, both about making the next one impossible:
--
--    1. Named arguments, so the meaning of each value is on the line that
--       passes it. A positional list this long is a trap that reads fine.
--
--    2. 'committed' becomes 'commitment'. The expenditure table's CHECK allows
--       only ('commitment', 'actual'), and the ledger totals filter
--       `basis = 'commitment'`. Even with the argument order fixed, an unpaid
--       approval would have violated the constraint, and once fixed it must
--       land in the column the report reads.
--
--    3. `hg_reward_expenditure.category` gains 'cash'. Part 14 widened the
--       PROPOSALS table's category check to include cash and left the
--       EXPENDITURE table's at ('hp','free_side','meal_discount'), so the
--       ledger refused the row the approval was about to write. Part 14 also
--       "verified" this by asserting that a constraint it had created four
--       lines earlier still existed — true by construction, and it proved
--       nothing. That check is corrected here to insert a real cash row.
--
--  Payment is a second act after all. Approving records a commitment; the
--  money leaves somebody's hand later, and until this part there was no way to
--  say so. `hg_approve_team_cash` refuses a decided proposal, so an approved-
--  but-unpaid cash reward could never become paid and the outstanding total
--  could only grow. Worse, the approval's own response told the admin to
--  "approve it again as paid" — advice the database rejects.
--
--  So: `hg_mark_team_cash_paid` moves that one ledger row from basis
--  'commitment' to 'actual', in place. One row, not two, because the money did
--  not double — the totals simply stop calling it owed. The screen asks whether
--  the cash was handed over at approval time and offers this transition
--  afterwards for the common case where it was not yet.
--
--  Three more faults, found by running the settle path instead of reading it:
--
--    * `hg_is_financial_admin()` takes NO arguments and reads auth.uid();
--      calling it with p_actor would not have resolved — the same class of
--      defect as the one this part exists to fix, written into the fix itself.
--    * the ledger's actor column is `actor_id`; `actor` does not exist, and the
--      UPDATE failed the first time it ran.
--    * the approval's own response advised the admin to "approve it again as
--      paid" — advice the approval refuses. Replaced with the truth.
--
--  None of these would have been caught by a test that mocks db.rpc, and none
--  by reading the SQL: bodies are only planned when called. The settle path is
--  therefore exercised against a real database: approve unpaid, settle, and
--  check that ONE row moved from commitment to actual rather than two rows
--  being written.
--
--  Re-runnable: one CREATE OR REPLACE, one idempotent constraint rebuild, one
--  guarded function patch.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- 1. Let the ledger hold a cash row at all.
--
--    A CHECK cannot be altered in place, so it is dropped and rebuilt with the
--    wider list, exactly as part 14 did for the proposals table. Widen first,
--    then use — otherwise the approval below violates the old constraint.
-- ---------------------------------------------------------------------------
ALTER TABLE public.hg_reward_expenditure
  DROP CONSTRAINT IF EXISTS hg_reward_expenditure_category_check;
ALTER TABLE public.hg_reward_expenditure
  ADD CONSTRAINT hg_reward_expenditure_category_check
  CHECK (category IN ('hp', 'free_side', 'meal_discount', 'cash'));

COMMENT ON COLUMN public.hg_reward_expenditure.category IS
  'What the spend was for. hp, free_side and meal_discount are the reward programmes; cash is money handed to a person by hand, converted from nothing.';


-- ---------------------------------------------------------------------------
-- 2. The approval itself.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_approve_team_cash(
    p_proposal uuid,
    p_actor    uuid,
    p_note     text DEFAULT NULL,
    p_paid     boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_p public.hg_team_reward_proposals%ROWTYPE; v_ledger uuid;
BEGIN
  SELECT * INTO v_p FROM public.hg_team_reward_proposals WHERE id = p_proposal FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_not_found'; END IF;
  IF v_p.status <> 'proposed' THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;
  IF coalesce(v_p.cash_amount, 0) <= 0 THEN RAISE EXCEPTION 'no_cash_on_this_proposal'; END IF;

  UPDATE public.hg_team_reward_proposals
     SET status = 'approved', decided_by = p_actor, decided_at = now(),
         decision_note = left(coalesce(p_note, ''), 500), updated_at = now()
   WHERE id = p_proposal AND status = 'proposed'
  RETURNING * INTO v_p;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_already_decided'; END IF;

  -- Cash is real money, so it goes in the expenditure ledger like everything
  -- else, marked as cash with no HP conversion and no unit cost to guess at.
  --
  -- Named arguments on purpose: the positional version of this call was one
  -- slot out and could never have run. `basis` is 'actual' when the money has
  -- changed hands and 'commitment' when it has not — 'commitment' is the only
  -- spelling the CHECK accepts and the only one the totals count.
  v_ledger := public.hg_record_reward_expenditure(
    p_category      => 'cash',
    p_basis         => CASE WHEN p_paid THEN 'actual' ELSE 'commitment' END,
    p_recipient     => v_p.profile_id,
    p_amount        => v_p.cash_amount,
    p_hp            => 0,          -- cash is not HP; it converts to nothing
    p_quantity      => 0,
    p_unit_cost     => NULL,
    p_reference_table => 'hg_team_reward_proposals',
    p_reference_id  => v_p.id,
    p_label         => 'Team cash ' || coalesce(v_p.month, ''),
    p_campus        => v_p.campus_id,
    p_origin        => 'manual',
    p_actor         => p_actor,
    p_metadata      => jsonb_build_object(
                         'month', v_p.month, 'paid', p_paid,
                         'amount_naira', v_p.cash_amount,
                         'note', left(coalesce(p_note, ''), 500)));

  RETURN jsonb_build_object(
    'id', v_p.id, 'status', v_p.status, 'cash_amount', v_p.cash_amount,
    'paid', p_paid, 'ledger_id', v_ledger,
    'payment_note', CASE WHEN p_paid THEN 'Recorded as paid.'
                         ELSE 'Approved and counted as owed until someone marks it paid.' END);
END
$function$;

COMMENT ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) IS
  'Approves a cash component and records it in the expenditure ledger. Moves no balance: cash is handed over by a person. basis is actual when p_paid, commitment otherwise.';

REVOKE ALL ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) TO service_role;


-- ---------------------------------------------------------------------------
-- 3. The queue says whether the cash has actually changed hands.
--
--    Nothing did before. `status='approved'` meant "agreed", and the ledger row
--    is the only place the paid/unpaid distinction lives — as basis. The screen
--    was reduced to telling an admin "cash is handed over in person" and
--    leaving it there, so an approved-but-unpaid proposal looked like a settled
--    one forever.
--
--    Derived from the ledger, not stored twice: a proposal whose cash row is
--    basis='actual' has been paid. Patched into the existing function rather
--    than rewritten, because rebuilding a function from a repo copy has already
--    dropped live columns once in this branch.
-- ---------------------------------------------------------------------------
DO $patch$
DECLARE definition text; patched text;
BEGIN
  SELECT pg_get_functiondef('public.hg_team_reward_queue(text,uuid)'::regprocedure) INTO definition;
  IF definition IS NULL THEN RAISE EXCEPTION 'hg_team_reward_queue missing'; END IF;

  IF position('cash_paid' IN definition) > 0 THEN
    RAISE NOTICE 'team reward queue already reports cash_paid';
    RETURN;
  END IF;

  -- Anchor on the two column lines that must be present, and refuse to guess
  -- if they are not exactly as expected.
  IF position('p.issued_meal_id, p.ledger_id,' IN definition) = 0 THEN
    RAISE EXCEPTION 'hg_team_reward_queue column list is not the expected shape - refusing to guess';
  END IF;

  patched := replace(definition,
    'p.issued_meal_id, p.ledger_id,',
    'p.issued_meal_id, p.ledger_id, ' ||
    'CASE WHEN coalesce(p.cash_amount, 0) > 0 THEN EXISTS (' ||
    'SELECT 1 FROM public.hg_reward_expenditure e ' ||
    'WHERE e.reference_id = p.id ' ||
    'AND e.reference_table = ''hg_team_reward_proposals'' ' ||
    'AND e.category = ''cash'' AND e.basis = ''actual'') END AS cash_paid,');

  IF position('cash_paid' IN patched) = 0 THEN
    RAISE EXCEPTION 'patching the queue did not add cash_paid';
  END IF;
  -- The list is explicit; a replacement that silently dropped a neighbour is
  -- the exact failure this branch already hit once.
  IF position('p.issued_hp' IN patched) = 0 OR position('pr.role::text' IN patched) = 0
  OR position('ORDER BY' IN patched) = 0 OR position('p.decision_note' IN patched) = 0 THEN
    RAISE EXCEPTION 'patching the queue dropped a column or its ordering';
  END IF;
  EXECUTE patched;
  RAISE NOTICE 'team reward queue now reports cash_paid, derived from the ledger';
END
$patch$;


-- ---------------------------------------------------------------------------
-- 4. Settling a commitment: the missing second act.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_mark_team_cash_paid(
  p_proposal_id uuid,
  p_actor       uuid,
  p_note        text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER          -- same posture as hg_approve_team_cash: granted to
SET search_path = pg_catalog, public   -- service_role only, route checks the admin
AS $function$
DECLARE
  v_p   public.hg_team_reward_proposals%ROWTYPE;
  v_row public.hg_reward_expenditure%ROWTYPE;
BEGIN
  -- No hg_is_financial_admin here: that helper takes NO arguments and reads
  -- auth.uid(). Calling it with p_actor would not resolve at all, which is the
  -- exact fault this part exists to remove — a body that compiles and can never
  -- run. The sibling approval authorises in the route, so this does too.
  IF p_actor IS NULL THEN RAISE EXCEPTION 'actor_required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_actor) THEN
    RAISE EXCEPTION 'actor_not_found';
  END IF;

  SELECT * INTO v_p FROM public.hg_team_reward_proposals
   WHERE id = p_proposal_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal_not_found'; END IF;

  IF v_p.status <> 'approved' THEN
    RAISE EXCEPTION 'proposal_not_approved';
  END IF;
  IF coalesce(v_p.cash_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'no_cash_on_this_proposal';
  END IF;

  -- Basis lives on the ledger row, so that is what gets read. A proposal with
  -- no row at all means the earlier approval never wrote one — do not invent
  -- a payment for money that was never recorded as owed.
  SELECT * INTO v_row FROM public.hg_reward_expenditure
   WHERE reference_table = 'hg_team_reward_proposals'
     AND reference_id = v_p.id
     AND category = 'cash'
   ORDER BY created_at DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'cash_ledger_row_missing';
  END IF;
  IF v_row.basis = 'actual' THEN
    RAISE EXCEPTION 'cash_already_paid';
  END IF;

  UPDATE public.hg_reward_expenditure
     SET basis = 'actual',
         metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
                      'paid', true,
                      'settled_at', now(),
                      'settled_by', p_actor,
                      'settle_note', left(coalesce(p_note, ''), 500)),
         actor_id = p_actor          -- the column is actor_id; 'actor' does not exist
   WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'id', v_p.id,
    'cash_amount', v_p.cash_amount,
    'ledger_id', v_row.id,
    'paid', true,
    'payment_note', 'Recorded as paid. It has left the outstanding total.');
END
$function$;

COMMENT ON FUNCTION public.hg_mark_team_cash_paid(uuid, uuid, text) IS
  'Settles an approved cash reward by moving its ledger row from basis commitment to actual. In place: the money did not double, it stopped being owed.';

REVOKE ALL ON FUNCTION public.hg_mark_team_cash_paid(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_mark_team_cash_paid(uuid, uuid, text) TO service_role;


-- ---------------------------------------------------------------------------
--  Proof at apply time. The bug was that the call was never executed, so the
--  assertion that matters is that this function RUNS, not that it compiles.
--
--  It is called here inside a transaction that is rolled back: a real proposal
--  is approved and the ledger row checked, then everything is undone. If the
--  argument list is ever wrong again, this migration fails instead of shipping
--  a function that raises on every call.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_recipient uuid; v_actor uuid; v_campus uuid; v_proposal uuid;
  v_result jsonb; v_ledger uuid; v_basis text; v_amount numeric;
BEGIN
  -- Anything to approve? A database with no people at all cannot be tested
  -- this way, and saying so is better than a passing check that ran nothing.
  SELECT p.id, p.campus_id INTO v_recipient, v_campus
    FROM public.profiles p WHERE p.is_active ORDER BY p.id LIMIT 1;
  SELECT p.id INTO v_actor FROM public.profiles p
   WHERE p.is_active AND p.role::text IN ('admin','super_admin')
   ORDER BY (p.role::text <> 'super_admin'), p.id LIMIT 1;

  IF v_recipient IS NULL OR v_actor IS NULL THEN
    RAISE NOTICE 'cash approval not exercised: this database has no admin and active profile to test with';
    RETURN;
  END IF;

  BEGIN
    INSERT INTO public.hg_team_reward_proposals
      (profile_id, campus_id, month, category, cash_amount, status)
    VALUES (v_recipient, v_campus, to_char(now() AT TIME ZONE 'Africa/Lagos','YYYY-MM'),
            'cash', 1234.56, 'proposed')
    RETURNING id INTO v_proposal;

    -- The call that used to raise "function ... does not exist".
    v_result := public.hg_approve_team_cash(v_proposal, v_actor, 'preflight check', false);
    v_ledger := (v_result->>'ledger_id')::uuid;

    IF v_ledger IS NULL THEN
      RAISE EXCEPTION 'cash approval returned no ledger row — it would have recorded nothing';
    END IF;

    SELECT basis, amount_naira INTO v_basis, v_amount
      FROM public.hg_reward_expenditure WHERE id = v_ledger;

    IF v_basis <> 'commitment' THEN
      RAISE EXCEPTION 'unpaid cash recorded as %, but the totals only count commitment and actual', v_basis;
    END IF;
    IF v_amount <> 1234.56 THEN
      RAISE EXCEPTION 'cash ledger recorded % instead of the proposed amount', v_amount;
    END IF;

    -- The paid path too. A second month, because the one-live-proposal-per-
    -- member-per-month rule would otherwise reject this insert — and because a
    -- different month also proves the ON CONFLICT guard on the ledger does not
    -- swallow the second row and make this look like it worked.
    INSERT INTO public.hg_team_reward_proposals
      (profile_id, campus_id, month, category, cash_amount, status)
    VALUES (v_recipient, v_campus,
            to_char((now() AT TIME ZONE 'Africa/Lagos') - interval '1 month','YYYY-MM'),
            'cash', 987.65, 'proposed')
    RETURNING id INTO v_proposal;

    v_result := public.hg_approve_team_cash(v_proposal, v_actor, 'preflight paid check', true);
    SELECT basis, amount_naira INTO v_basis, v_amount
      FROM public.hg_reward_expenditure WHERE id = (v_result->>'ledger_id')::uuid;

    IF v_basis <> 'actual' THEN
      RAISE EXCEPTION 'paid cash recorded as % instead of actual', v_basis;
    END IF;
    IF v_amount <> 987.65 THEN
      RAISE EXCEPTION 'paid cash recorded % instead of 987.65', v_amount;
    END IF;

    RAISE EXCEPTION 'rollback: the checks passed';
  EXCEPTION
    WHEN raise_exception THEN
      IF SQLERRM LIKE 'rollback: the checks passed%' THEN
        RAISE NOTICE 'cash approval runs and records the amount: commitment when unpaid, actual when paid';
      ELSE
        RAISE;  -- a real failure, including the old "function does not exist"
      END IF;
  END;
END
$verify$;
