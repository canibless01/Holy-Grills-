import { renderToStaticMarkup } from 'react-dom/server';
import TickRow, { LateNotes, tapIntent } from '@/team/TickRow';

const tick = {
  target_id: 't1', title: 'Daily Status posting', need: 1, makeup_days: 2, proof_days: 0,
  counts: { '2026-11-24': 1, '2026-11-25': 0 } as Record<string, number>,
  missed: ['2026-11-25'], today: false, today_count: 0, expected: 2,
  evidence_days: [], late_days: ['2026-11-24'],
};

export const renders = {
  chase: () => renderToStaticMarkup(<TickRow tick={tick as any} name="Chioma" onChase={() => {}} compact />),
  mine: () => renderToStaticMarkup(<TickRow tick={tick as any} name="Chioma" onTick={() => {}} />),
  notes: () => renderToStaticMarkup(<LateNotes title="Daily Status posting" notes={{ '2026-11-24': 'was at a funeral' }} />),
};
export { tapIntent };
