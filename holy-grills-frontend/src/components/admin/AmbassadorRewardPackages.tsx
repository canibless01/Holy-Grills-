import { useCallback, useEffect, useRef, useState } from 'react';
import { Gift, Loader2, Pencil, Wallet } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { formatWalletMoney } from '@/lib/hgUtils';
import { msg } from '@/lib/messages';
import { useCampus } from '@/lib/campusContext';
import { Card, Field, Modal, TextInput } from './AdminShared';
import { toast } from '@/components/ui/use-toast';

const grades = ['starter', 'active', 'strong_impact', 'exceptional'];
const gradeName = (grade: string) => grade.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
const fields = ['hp_amount', 'free_sides', 'meal_discount', 'wallet_credit', 'validity_days'];
const labels = () => ({
  hp_amount: msg('FE_ADMIN_AMBASSADOR_GRANT_HP', 'Holy Points (HP)'),
  free_sides: msg('FE_ADMIN_AMBASSADOR_GRANT_FREE_SIDE', 'Free side credits'),
  meal_discount: msg('FE_ADMIN_AMBASSADOR_GRANT_MEAL', 'Meal discount'),
  wallet_credit: msg('FE_AMB_WALLET_CREDIT', 'Wallet credit'),
  validity_days: msg('FE_AMB_DISCOUNT_VALIDITY', 'Side and meal reward validity (days)'),
});

export default function AmbassadorRewardPackages({ onSaved }: { onSaved: () => void }) {
  const { adminCampusId } = useCampus();
  return <PackageWorkspace key={adminCampusId || 'global'} onSaved={onSaved} />;
}

function PackageWorkspace({ onSaved }: { onSaved: () => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const busy = useRef(false);
  const generation = useRef(0);
  const load = useCallback(async () => {
    const current = ++generation.current;
    setError('');
    try {
      const next = await liveApi.ambassadors.rewardPackages();
      if (!Array.isArray(next?.packages)) throw new Error(msg('FE_AMB_PACKAGES_UNAVAILABLE', 'Reward packages could not be loaded. Please retry.'));
      if (current === generation.current) setData(next);
    } catch (e: any) {
      if (current === generation.current) setError(e.message);
    }
  }, []);
  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);
  const edit = (grade: string) => {
    setConflict(false);
    const own = data.packages.find(p => p.level === grade && (p.campus_id || null) === (data.campus_id || null));
    const inherited = data.packages.find(p => p.level === grade && p.campus_id == null);
    const base = own || inherited || {};
    setEditing({ grade, expected_updated_at: own?.updated_at || null });
    setDraft({ hp_amount: base.hp_amount || 0, free_sides: base.free_sides || 0,
      meal_discount: base.meal_discount || 0, wallet_credit: base.wallet_credit || 0,
      validity_days: base.validity_days || 60, is_active: base.is_active ?? true });
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true; setSaving(true);
    try {
      const values = { ...draft };
      for (const key of fields) values[key] = Number(values[key]);
      await liveApi.ambassadors.saveRewardPackage(editing.grade, { values, expected_updated_at: editing.expected_updated_at });
      setEditing(null); await load(); onSaved();
      toast({ title: msg('FE_AMB_PACKAGE_SAVED', 'Future reward package updated') });
    } catch (e: any) { if (e.status === 409) setConflict(true); toast({ title: e.message, variant: 'destructive' }); }
    finally { busy.current = false; setSaving(false); }
  };
  return <Card className="p-4 sm:p-5 space-y-4">
    <div className="flex gap-3 items-start"><span className="rounded-2xl bg-primary/10 p-3 text-primary"><Gift className="h-5 w-5" /></span>
      <div><h3 className="font-heading text-lg font-extrabold">{msg('FE_AMB_PACKAGES_TITLE', 'Monthly reward packages')}</h3>
        <p className="text-sm text-muted-foreground mt-1">{msg('FE_AMB_PACKAGES_NOTE', 'Set each grade’s perks. Changes apply to future grants; rewards already issued stay unchanged.')}</p>
        <p className="text-xs text-primary font-bold mt-2">{data?.campus_id ? msg('FE_AMB_PACKAGE_CAMPUS', 'Campus packages override the global default.') : msg('FE_AMB_PACKAGE_GLOBAL', 'Global defaults apply wherever a campus has no override.')}</p>
      </div>
    </div>
    {error ? <div role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm">{error}<button onClick={load} className="ml-3 font-bold text-primary">{msg('FE_AMB_RETRY', 'Retry')}</button></div>
      : !data ? <p role="status" className="text-sm text-muted-foreground">{msg('FE_AMB_LOADING_PACKAGES', 'Loading reward packages…')}</p>
      : <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{grades.map(grade => {
        const own = data.packages.find(p => p.level === grade && p.campus_id === data.campus_id && p.is_active);
        const pack = own || data.packages.find(p => p.level === grade && !p.campus_id && p.is_active);
        return <section key={grade} className="min-w-0 rounded-2xl border border-border bg-background p-3 sm:p-4">
          <div className="flex items-start justify-between gap-2"><h4 className="font-heading font-extrabold text-sm">{gradeName(grade)}</h4>
            <button aria-label={`${msg('FE_AMB_EDIT_PACKAGE', 'Edit package')}: ${gradeName(grade)}`} onClick={() => edit(grade)} className="rounded-lg border border-border p-1.5 text-primary"><Pencil className="h-3.5 w-3.5" /></button></div>
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground mt-1">{data.campus_id && !own ? msg('FE_AMB_INHERITED', 'Inherited default') : msg('FE_AMB_CONFIGURED', 'Configured package')}</p>
          <dl className="mt-3 space-y-2 text-xs"><div className="flex justify-between gap-2"><dt>HP</dt><dd className="font-bold tabular-nums">{pack?.hp_amount || 0}</dd></div>
            <div className="flex justify-between gap-2"><dt>{msg('FE_AMB_SIDES', 'Free sides')}</dt><dd className="font-bold">{pack?.free_sides || 0}</dd></div>
            <div className="flex justify-between gap-2"><dt>{msg('FE_ADMIN_AMBASSADOR_GRANT_MEAL', 'Meal discount')}</dt><dd className="font-bold tabular-nums">{formatWalletMoney(pack?.meal_discount || 0)}</dd></div></dl>
          <div className="mt-3 rounded-xl bg-primary/10 p-2.5 text-primary"><div className="flex items-center gap-1.5"><Wallet className="h-3.5 w-3.5 shrink-0" /><span className="text-[11px] font-bold">{msg('FE_AMB_WALLET_CREDIT', 'Wallet credit')}</span></div><strong className="block mt-1 tabular-nums text-sm">{formatWalletMoney(pack?.wallet_credit || 0)}</strong></div>
        </section>;
      })}</div>}
    <Modal open={!!editing} onClose={() => { if (!saving) setEditing(null); }} title={`${msg('FE_AMB_EDIT_PACKAGE', 'Edit package')} · ${gradeName(editing?.grade || '')}`}>
      {draft && <form onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">{fields.map(key => <Field key={key} label={labels()[key]}>
          <TextInput type="number" required disabled={saving} min={key === 'validity_days' ? 1 : 0} max={key === 'free_sides' ? 20 : key === 'validity_days' ? 365 : 1000000}
            step={['meal_discount', 'wallet_credit'].includes(key) ? 0.01 : 1} value={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
        </Field>)}</div>
        <div className="rounded-xl bg-primary/10 p-3 text-sm font-bold">{msg('FE_AMB_MEAL_WALLET_BUDGET', 'Meal + wallet face value')}: {formatWalletMoney(Number(draft.meal_discount) + Number(draft.wallet_credit))}</div>
        <p className="text-xs text-muted-foreground">{msg('FE_AMB_WALLET_TERMS', 'Wallet credit does not expire. It can be spent or transferred under the normal wallet rules; it is not a paid top-up and earns no top-up HP.')}</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={saving} checked={draft.is_active} onChange={event => setDraft({ ...draft, is_active: event.target.checked })} />{msg('FE_AMB_PACKAGE_ENABLED', 'Enable this package')}</label>
        {conflict && <button type="button" onClick={async () => { await load(); setEditing(null); setConflict(false); }} className="w-full rounded-xl border border-border p-3 font-bold text-primary">{msg('FE_AMB_RELOAD_PACKAGE', 'Reload package before editing again')}</button>}
        <button disabled={saving || conflict} className="w-full rounded-full bg-gradient-cta text-white py-3 font-bold disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : msg('FE_AMB_SAVE_PACKAGE', 'Save future package')}</button>
      </form>}
    </Modal>
  </Card>;
}
