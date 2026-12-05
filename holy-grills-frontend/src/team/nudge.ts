/**
 * Did that nudge actually go out?
 *
 * The RPC answers `{status}` and refuses silently in three cases that must not
 * look like success:
 *
 *   sent      — it went out
 *   skipped   — the week is closed, or the member already submitted
 *   duplicate — one was already sent to them today (the once-a-day limit)
 *
 * Reading only "did I get a reply" turned all three into "nudged" in the UI, so
 * a reviewer walked away believing a reminder had been sent when nothing was.
 */
export type NudgeOutcome = 'sent' | 'duplicate' | 'skipped' | 'failed';

export function nudgeOutcome(result: any): NudgeOutcome {
  if (!result) return 'failed';
  const status = typeof result === 'object' ? result.status : undefined;
  // No status at all still counts as sent: a server that predates the status
  // field would otherwise make every real nudge look like a failure, which is
  // the worse way to be wrong.
  if (!status) return 'sent';
  if (status === 'sent') return 'sent';
  if (status === 'duplicate') return 'duplicate';
  if (status === 'skipped') return 'skipped';
  return 'failed';
}

/** The words a reviewer sees, so silence never reads as "it worked". */
export const NUDGE_COPY: Record<NudgeOutcome, { key: string; fallback: string }> = {
  sent: { key: '', fallback: '' },
  duplicate: {
    key: 'FE_TEAM_NUDGE_ALREADY',
    fallback: 'A reminder already went to them today. That is the once-a-day limit.',
  },
  skipped: {
    key: 'FE_TEAM_NUDGE_NOTHING',
    fallback: 'Nothing to chase: the week is closed, or they have already submitted.',
  },
  failed: { key: 'FE_TEAM_NUDGE_FAILED', fallback: 'The nudge could not be sent. Try again.' },
};
