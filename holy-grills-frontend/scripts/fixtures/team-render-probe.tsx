import { renderToStaticMarkup } from 'react-dom/server';
import TickRow, { LateNotes, tapIntent } from '@/team/TickRow';

// Two designs a day: six days settle at twelve taps, but "done" is six days.
const counted = {
  target_id: 't1', title: 'Designs submitted', need: 2, makeup_days: 2, proof_days: 0,
  counts: { '2026-11-23': 2, '2026-11-24': 2, '2026-11-25': 2, '2026-11-26': 2, '2026-11-27': 2, '2026-11-28': 2 } as Record<string, number>,
  missed: [], today: true, today_count: 2, expected: 6, evidence_days: [], late_days: [],
};
const partial = { ...counted, counts: { '2026-11-23': 2, '2026-11-24': 1, '2026-11-25': 0 } as Record<string, number>, expected: 3 };

export const renders = {
  full: () => renderToStaticMarkup(<TickRow tick={counted as any} onTick={() => {}} />),
  partial: () => renderToStaticMarkup(<TickRow tick={partial as any} onTick={() => {}} />),
  notes: () => renderToStaticMarkup(<LateNotes title="Daily Status posting" notes={{ '2026-11-24': 'was at a funeral' }} />),
};
export { tapIntent };
