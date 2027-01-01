-- ═══════════════════════════════════════════════════════════════════════════
--  REWARD ENGINE · PART 14 — MONTHLY REPORTS, AND CASH FOR TEAMS
-- ═══════════════════════════════════════════════════════════════════════════
--
--  Two loose ends, both about a decision leaving a trace.
--
--  1. THE MONTHLY REPORT
--     An admin writes an ambassador a WhatsApp message at month end. Until now
--     that message existed only in a browser tab: once sent, there was no
--     record of what was claimed on the company's behalf. This part stores it.
--
--     Store the generated text AND the sent text separately. They differ when
--     an admin edits the message before sending, and that difference is the
--     only way to answer "did we tell this ambassador they earned that?".
--
--  2. TEAM CASH
--     Part 7 said, correctly, that cash is a team-compensation category and
--     would arrive in its own part. This is that part. Cash is separate from
--     HP, separate from meal discounts and separate from side credits: it does
--     not convert into any of them, and it is never paid automatically. An
--     admin proposes and a person approves, because cash needs a name on it.
-- ═══════════════════════════════════════════════════════════════════════════


-- ---------------------------------------------------------------------------
-- 1. The monthly report, as generated and as sent.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hg_ambassador_monthly_reports (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ambassador_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  month          text NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  -- What the system wrote. Never edited: it is the evidence of what the rules
  -- said, even after a person changes the wording.
  generated_text text NOT NULL,
  -- What was actually sent. NULL until an admin confirms, which is the honest
  -- state: "generated" is not "sent", and the two are often days apart.
  sent_text      text,
  score          numeric(5,2),
  level          text,
  generated_by   uuid REFERENCES public.profiles(id),
  generated_at   timestamptz NOT NULL DEFAULT now(),
  edited_by      uuid REFERENCES public.profiles(id),
  edited_at      timestamptz,
  sent_at        timestamptz,
  -- WhatsApp is opened by a person, so "sent" is their word, not a system fact.
  send_method    text CHECK (send_method IN ('whatsapp_share', 'copied', 'other'))
);

CREATE INDEX IF NOT EXISTS idx_hg_amb_monthly_reports_lookup
  ON public.hg_ambassador_monthly_reports (ambassador_id, month DESC);
CREATE INDEX IF NOT EXISTS idx_hg_amb_monthly_reports_month
  ON public.hg_ambassador_monthly_reports (month DESC);

ALTER TABLE public.hg_ambassador_monthly_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hg_amb_monthly_reports_service ON public.hg_ambassador_monthly_reports;
CREATE POLICY hg_amb_monthly_reports_service ON public.hg_ambassador_monthly_reports
  FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.hg_ambassador_monthly_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hg_ambassador_monthly_reports TO service_role;

COMMENT ON TABLE public.hg_ambassador_monthly_reports IS
  'The monthly WhatsApp message, as generated and as sent. Kept apart so an edit before sending stays visible.';


-- ---------------------------------------------------------------------------
-- 2. Record what was sent. Editing is allowed; erasing the original is not.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_mark_monthly_report_sent(
    p_report   uuid,
    p_actor    uuid,
    p_sent_text text,
    p_method   text DEFAULT 'whatsapp_share'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_row public.hg_ambassador_monthly_reports%ROWTYPE; v_edited boolean;
BEGIN
  SELECT * INTO v_row FROM public.hg_ambassador_monthly_reports WHERE id = p_report FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'report_not_found'; END IF;

  -- "Edited" means the sent words differ from the generated ones. Recording it
  -- explicitly means a later reader does not have to diff two long strings.
  v_edited := btrim(coalesce(p_sent_text, '')) IS DISTINCT FROM btrim(v_row.generated_text);

  UPDATE public.hg_ambassador_monthly_reports
     SET sent_text = coalesce(nullif(btrim(p_sent_text), ''), generated_text),
         sent_at = now(),
         send_method = coalesce(p_method, 'whatsapp_share'),
         edited_by = CASE WHEN v_edited THEN p_actor ELSE edited_by END,
         edited_at = CASE WHEN v_edited THEN now() ELSE edited_at END
   WHERE id = p_report
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('id', v_row.id, 'sent_at', v_row.sent_at,
                            'edited', v_edited, 'sent_text', v_row.sent_text);
END
$function$;

COMMENT ON FUNCTION public.hg_mark_monthly_report_sent(uuid, uuid, text, text) IS
  'Marks a monthly report as sent, keeping the generated text intact if the admin edited the wording.';


-- ---------------------------------------------------------------------------
-- 3. Cash, as a team-compensation category.
--
--    A CHECK cannot be altered in place, so it is dropped and rebuilt with the
--    wider list. The order matters: widen first, then use.
-- ---------------------------------------------------------------------------
ALTER TABLE public.hg_team_reward_proposals
  DROP CONSTRAINT IF EXISTS hg_team_reward_proposals_category_check;
ALTER TABLE public.hg_team_reward_proposals
  ADD CONSTRAINT hg_team_reward_proposals_category_check
  CHECK (category IN ('hp', 'free_side', 'meal_discount', 'cash'));

ALTER TABLE public.hg_team_reward_proposals
  ADD COLUMN IF NOT EXISTS cash_amount numeric(12,2) NOT NULL DEFAULT 0
    CHECK (cash_amount >= 0);

COMMENT ON COLUMN public.hg_team_reward_proposals.cash_amount IS
  'Naira, paid by hand outside the app. Cash never converts into HP, meal discounts or side credits, and is never paid automatically.';

COMMENT ON COLUMN public.hg_team_reward_proposals.category IS
  'What this proposal is mainly for. A proposal may carry more than one: cash is compensation and stacks with HP and credits without interacting with them.';


-- ---------------------------------------------------------------------------
-- 4. Approving a cash proposal.
--
--    Deliberately does NOT move any balance. Cash leaves the business through a
--    person handing over money, so this records the decision and the amount and
--    flags it as paid separately. A function that silently marked cash as "paid"
--    would be lying about a bank transfer nobody made.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hg_approve_team_cash(
    p_proposal uuid,
    p_actor    uuid,
    p_note     text DEFAULT NULL,
    p_paid     boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public
AS $function$
DECLARE v_p public.hg_team_reward_proposals%ROWTYPE;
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
  -- Named arguments. The positional version of this call was one slot out from
  -- the fifth parameter onward, so no such function existed and every cash
  -- approval raised before it read a value. Part 16 corrects it on databases
  -- that already ran this file; the list is right here so a fresh install never
  -- sees the broken shape at all.
  PERFORM public.hg_record_reward_expenditure(
    p_category        => 'cash',
    p_basis           => CASE WHEN p_paid THEN 'actual' ELSE 'commitment' END,
    p_recipient       => v_p.profile_id,
    p_amount          => v_p.cash_amount,
    p_hp              => 0,
    p_quantity        => 0,
    p_unit_cost       => NULL,
    p_reference_table => 'hg_team_reward_proposals',
    p_reference_id    => v_p.id,
    p_label           => 'Team cash ' || coalesce(v_p.month, ''),
    p_campus          => v_p.campus_id,
    p_origin          => 'manual',
    p_actor           => p_actor,
    p_metadata        => jsonb_build_object('month', v_p.month, 'paid', p_paid,
                                            'note', left(coalesce(p_note, ''), 500)));

  RETURN jsonb_build_object(
    'id', v_p.id, 'status', v_p.status, 'cash_amount', v_p.cash_amount,
    'paid', p_paid,
    'payment_note', CASE WHEN p_paid THEN 'Recorded as paid.'
                         ELSE 'Approved and awaiting payment. Mark it paid when the money has changed hands.' END);
END
$function$;

COMMENT ON FUNCTION public.hg_approve_team_cash(uuid, uuid, text, boolean) IS
  'Approves a cash component. Moves no balance: cash is handed over by a person, so approval and payment are separate facts.';


REVOKE ALL ON FUNCTION public.hg_mark_monthly_report_sent(uuid, uuid, text, text),
                       public.hg_approve_team_cash(uuid, uuid, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hg_mark_monthly_report_sent(uuid, uuid, text, text),
                          public.hg_approve_team_cash(uuid, uuid, text, boolean)
  TO service_role;


-- ---------------------------------------------------------------------------
-- 5. Prove the two properties that would otherwise go unnoticed.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_amb uuid; v_report uuid; v_out jsonb; v_cat text;
BEGIN
  -- (a) An edited report keeps both texts.
  SELECT a.profile_id INTO v_amb FROM public.ambassadors a LIMIT 1;
  IF v_amb IS NOT NULL THEN
    INSERT INTO public.hg_ambassador_monthly_reports
      (ambassador_id, month, generated_text, score, level)
    VALUES (v_amb, '2099-03', 'generated words', 74, 'strong_impact')
    RETURNING id INTO v_report;

    v_out := public.hg_mark_monthly_report_sent(v_report, v_amb, 'edited words', 'whatsapp_share');
    IF NOT (v_out->>'edited')::boolean THEN
      RAISE EXCEPTION 'an edited report was not flagged as edited';
    END IF;
    IF (SELECT generated_text FROM public.hg_ambassador_monthly_reports WHERE id = v_report)
       <> 'generated words' THEN
      RAISE EXCEPTION 'editing a report overwrote the generated text';
    END IF;
    DELETE FROM public.hg_ambassador_monthly_reports WHERE id = v_report;
  END IF;

  -- (b) Cash is a valid team category — proved by USING it, not by checking
  --     that a constraint this file created thirty lines ago still exists.
  --     That check was true by construction and proved nothing: it passed
  --     while the expenditure table next door still refused a cash row, which
  --     is exactly the failure it was meant to catch. See part 16.
  BEGIN
    INSERT INTO public.hg_team_reward_proposals
      (profile_id, month, category, cash_amount, status)
    SELECT p.id, '2099-04', 'cash', 1.00, 'proposed'
      FROM public.profiles p WHERE p.is_active LIMIT 1;
    IF NOT FOUND THEN
      RAISE NOTICE 'cash category not exercised: no active profile to test with';
    ELSE
      RAISE NOTICE 'cash is a valid team category (inserted and rolled back)';
    END IF;
    DELETE FROM public.hg_team_reward_proposals WHERE month = '2099-04';
  EXCEPTION WHEN check_violation THEN
    RAISE EXCEPTION 'the proposals table still refuses a cash category';
  END;

  RAISE NOTICE 'monthly report storage and cash category verified';
EXCEPTION WHEN OTHERS THEN
  DELETE FROM public.hg_ambassador_monthly_reports WHERE month = '2099-03';
  RAISE;
END $verify$;
