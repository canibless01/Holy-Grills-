import { useEffect, useRef, useState } from 'react';
import { Loader2, Award } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { msg } from '@/lib/messages';
import { Field, Modal, TextInput } from './AdminShared';

export default function RecognitionRewardModal({ review, month, onClose, onDone }: { review: any; month: string; onClose: () => void; onDone: () => void }) {
  const [data, setData] = useState<any>(null);
  const [code, setCode] = useState('');
  const [hp, setHp] = useState<string | number>(0);
  const [wallet, setWallet] = useState<string | number>(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const writing = useRef(false);
  useEffect(() => {
    let active = true;
    liveApi.ambassadors.recognitionTypes().then(value => {
      if (!active) return;
      setData(value); const first = value?.types?.[0];
      if (first) { setCode(first.code); setHp(first.default_hp); setWallet(first.default_wallet_credit || 0); }
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, []);
  const selected = data?.types?.find(type => type.code === code);
  const adjusted = !!selected && (Number(hp) !== Number(selected.default_hp) || Number(wallet) !== Number(selected.default_wallet_credit));
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (writing.current) return;
    writing.current = true; setBusy(true); setError('');
    try {
      await liveApi.ambassadors.awardRecognition(review.ambassador_id, { month, recognition: code, hp: Number(hp), wallet_credit: Number(wallet), note, adjustment_note: note.trim() });
      onDone(); onClose();
    } catch (e: any) { setError(e.message); }
    finally { writing.current = false; setBusy(false); }
  };
  const saveDefault = async () => {
    if (writing.current) return;
    writing.current = true; setBusy(true); setError('');
    try {
      const result = await liveApi.ambassadors.setRecognitionWalletDefault(code, Number(wallet), selected?.updated_at);
      setData(previous => ({ ...previous, types: previous.types.map(type => type.code === code ? result.type : type) }));
    } catch (e: any) { setError(e.message); }
    finally { writing.current = false; setBusy(false); }
  };
  return <Modal open onClose={() => { if (!busy) onClose(); }} title={msg('FE_RECOGNITION_TITLE', 'Recognition reward')}>
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-2xl bg-primary/10 p-4 flex items-center gap-3"><Award className="h-5 w-5 text-primary" /><div><b>{review.profile?.full_name || review.ambassador_id}</b><p className="text-xs text-muted-foreground">{month}</p></div></div>
      {!data ? <p role="status">{msg('FE_AMB_LOADING_PACKAGES', 'Loading reward packages…')}</p> : <>
        <Field label={msg('FE_RECOGNITION_AWARD', 'Award')}><select className="w-full mt-1 rounded-xl border border-border p-3 text-sm" disabled={busy} value={code} onChange={e => {
          const type = data.types.find(item => item.code === e.target.value); setCode(type.code); setHp(type.default_hp); setWallet(type.default_wallet_credit || 0);
        }}>{data.types.map(type => <option value={type.code} key={type.code}>{type.label}</option>)}</select></Field>
        <div className="grid grid-cols-2 gap-3"><Field label={msg('FE_ADMIN_AMBASSADOR_GRANT_HP', 'Holy Points (HP)')}><TextInput type="number" min={0} max={1000000} step={1} required disabled={busy} value={hp} onChange={e => setHp(e.target.value)} /></Field>
          <Field label={msg('FE_AMB_WALLET_CREDIT', 'Wallet credit')}><TextInput type="number" min={0} max={1000000} step={0.01} required disabled={busy} value={wallet} onChange={e => setWallet(e.target.value)} /></Field></div>
        {data.can_edit_defaults && <button type="button" disabled={busy} className="text-xs font-bold text-primary underline" onClick={saveDefault}>{msg('FE_RECOGNITION_SAVE_DEFAULT', 'Save this wallet amount as the award default for all campuses')}</button>}
        <Field label={adjusted ? msg('FE_RECOGNITION_ADJUSTMENT', 'Reason for changing the default') : msg('FE_RECOGNITION_NOTE', 'Review note (optional)')}><textarea required={adjusted} rows={3} maxLength={500} disabled={busy} value={note} onChange={e => setNote(e.target.value)} className="w-full mt-1 rounded-xl border border-border p-3 text-sm" /></Field>
        <p className="text-xs text-muted-foreground">{msg('FE_RECOGNITION_TERMS', 'HP and wallet credit are issued together. Retrying the same award cannot pay twice. Already issued amounts cannot be edited.')}</p>
      </>}
      {error && <p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
      <button disabled={!selected || busy || adjusted && !note.trim()} className="w-full rounded-full bg-gradient-cta text-white py-3 font-bold disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : msg('FE_RECOGNITION_APPROVE', 'Approve recognition reward')}</button>
    </form>
  </Modal>;
}
