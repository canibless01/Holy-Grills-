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
--  Approval and payment stay one act here. Splitting them needs a payment
--  column and a second transition; the screen already offers "mark as already
--  handed over" at approval time, and pretending otherwise would be a bigger
--  claim than the code can currently support. Stated plainly rather than left
--  for a reader to discover.
--
--  Re-runnable: one CREATE OR REPLACE.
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
                         ELSE 'Approved and awaiting payment. Approve it again as paid, or mark it paid, once the money has changed hands.' END);
END
$function$;

COMMENT ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) IS
  'Approves a cash component and records it in the expenditure ledger. Moves no balance: cash is handed over by a person. basis is actual when p_paid, commitment otherwise.';

REVOKE ALL ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) TO service_role;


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
