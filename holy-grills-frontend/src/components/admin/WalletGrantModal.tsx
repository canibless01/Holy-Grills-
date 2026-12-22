import { useRef, useState } from 'react';
import { Loader2, Wallet } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { useCmsCreateIntent } from '@/lib/useCmsCreateIntent';
import { msg } from '@/lib/messages';
import { formatWalletMoney } from '@/lib/hgUtils';
import { Field, Modal, TextInput } from './AdminShared';

export default function WalletGrantModal({ user, proposal, onClose, onDone }: {
  user: { id: string; full_name?: string }; proposal?: any; onClose: () => void; onDone: () => void;
}) {
  const intent = useCmsCreateIntent();
  const [value, setValue] = useState<string | number>(proposal?.cash_amount || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const writing = useRef(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (writing.current) return;
    writing.current = true; setBusy(true); setError('');
    try {
      if (proposal) await liveApi.admin.approveTeamReward(proposal.id, { payout_method: 'wallet', expected_amount: Number(value), note: reason.trim() });
      else await liveApi.admin.grantWalletCredit(user.id, intent.body({ recipient_id: user.id, amount: Number(value), reason: reason.trim() }));
      intent.clear(); onDone(); onClose();
    } catch (e: any) { setError(e.message); }
    finally { writing.current = false; setBusy(false); }
  };
  return <Modal open onClose={() => { if (!busy) onClose(); }} title={msg('FE_WALLET_GRANT_TITLE', 'Grant wallet credit')}>
    <form className="space-y-4" onSubmit={submit}>
      <div className="rounded-2xl bg-primary/10 p-4 flex gap-3 items-center"><Wallet className="h-5 w-5 text-primary" />
        <div><p className="font-extrabold text-sm">{user.full_name || user.id}</p><p className="text-xs text-muted-foreground">{msg('FE_WALLET_GRANT_RECIPIENT', 'Credit this person’s Holy Grills wallet.')}</p></div></div>
      <Field label={msg('FE_AMB_WALLET_AMOUNT', 'Wallet amount (₦)')}>
        <TextInput type="number" required min={0.01} max={1000000} step={0.01} value={value} readOnly={!!proposal} disabled={busy} onChange={e => setValue(e.target.value)} />
      </Field>
      {proposal && <p className="text-xs text-muted-foreground">{msg('FE_WALLET_TEAM_PAYOUT_NOTE', 'This settles the proposal’s cash component into their wallet. It does not record a cash handover.')}</p>}
      <Field label={msg('FE_WALLET_GRANT_REASON', 'Reason for this credit')}>
        <textarea required maxLength={500} rows={3} disabled={busy} value={reason} onChange={e => setReason(e.target.value)} className="w-full mt-1 rounded-xl border border-border p-3 text-sm" />
      </Field>
      <p className="text-xs text-muted-foreground">{msg('FE_AMB_WALLET_TERMS', 'Wallet credit does not expire. It can be spent or transferred under the normal wallet rules; it is not a paid top-up and earns no top-up HP.')}</p>
      {error && <p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
      <button disabled={busy || !reason.trim() || Number(value) <= 0} className="w-full rounded-full bg-gradient-cta text-white py-3 font-bold disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : `${msg('FE_WALLET_GRANT_CONFIRM', 'Credit wallet')} · ${formatWalletMoney(value)}`}
      </button>
    </form>
  </Modal>;
}
