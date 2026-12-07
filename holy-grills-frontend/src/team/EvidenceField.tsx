import { useState } from 'react';
import { Camera, Check, ExternalLink, ImageOff, Link2, Loader2, Trash2 } from 'lucide-react';
import ImageUploader from '@/components/admin/ImageUploader';
import { msg } from '@/lib/messages';

const IMAGE = /\.(png|jpe?g|webp|gif|avif)(\?|$)/i;
const isImage = (value: string) => IMAGE.test(value || '') || /res\.cloudinary\.com/.test(value || '');

/**
 * EvidenceField — one slot, one decision: attach proof or paste a link.
 *
 * The old field was a bordered panel with a heading, a screenshot/link toggle,
 * an upload drop zone, a helper paragraph and a privacy paragraph — five blocks
 * of furniture for a thing people do twenty times a week. Proof is the fastest
 * part of the update, so it is now a single tappable slot that says what it is
 * holding: empty → "Add proof"; holding a screenshot → a thumbnail; holding a
 * link → the domain. The screenshot/link choice moved into the empty state,
 * where it is the only question being asked, and the privacy rule is one line
 * under the slot instead of a paragraph.
 *
 * Uploads use the same signed Cloudinary path as every other image field
 * (folder `team-workspace`, membership checked server-side); a pasted link is
 * stored in the same `evidence` slot, so the reviewer-facing view is unchanged.
 */
export default function EvidenceField({ value, onChange, required, disabled, label }: {
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  disabled?: boolean;
  /** Row heading, used as the accessible name and the thumbnail alt. */
  label?: string;
  id?: string;
}) {
  const [mode, setMode] = useState<'upload' | 'link'>('upload');
  const [broken, setBroken] = useState(false);
  const [linking, setLinking] = useState(false);
  const [draft, setDraft] = useState('');
  const name = label ? msg('FE_TEAM_PROOF_FOR', 'Proof for {title}', { title: label }) : msg('FE_TEAM_PROOF', 'Proof');
  const image = isImage(value);

  const applyLink = () => {
    const url = draft.trim();
    if (!url) return;
    onChange(url);
    setDraft('');
    setLinking(false);
  };

  if (value) {
    return (
      <div className="flex min-w-0 items-center gap-2 rounded-xl border border-success/40 bg-success/[0.06] p-1.5">
        <a href={value} target="_blank" rel="noopener noreferrer" title={msg('FE_TEAM_OPEN_EVIDENCE', 'Open evidence')}
          className="flex min-w-0 flex-1 items-center gap-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-card">
            {image && !broken
              ? <img src={value} alt={label || ''} loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(true)} />
              : broken || !image ? <Link2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                : <ImageOff className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide text-success">
              <Check className="h-3 w-3" aria-hidden="true" />{msg('FE_TEAM_PROOF_ATTACHED', 'Proof attached')}
            </span>
            <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{value.replace(/^https?:\/\//, '')}</span>
          </span>
        </a>
        {!disabled && (
          <button type="button" onClick={() => { onChange(''); setBroken(false); }}
            aria-label={msg('FE_TEAM_EVIDENCE_REMOVE', 'Remove evidence')}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive">
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  if (linking) {
    return (
      <div className="flex min-w-0 items-center gap-1.5 rounded-xl border border-border bg-background p-1.5">
        <Link2 className="ml-1 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          autoFocus type="url" inputMode="url" maxLength={2000} disabled={disabled} aria-label={name}
          placeholder={msg('FE_TEAM_PROOF_LINK_PLACEHOLDER', 'Paste a link')}
          value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLink(); } }}
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[11px] outline-none placeholder:text-muted-foreground"
        />
        <button type="button" disabled={!draft.trim()} onClick={applyLink}
          className="shrink-0 rounded-lg bg-primary px-2 py-1 text-[10px] font-extrabold text-white disabled:opacity-40">
          {msg('FE_TEAM_PROOF_USE', 'Use')}
        </button>
        <button type="button" onClick={() => { setLinking(false); setDraft(''); }}
          className="shrink-0 rounded-lg px-1.5 py-1 text-[10px] font-bold text-muted-foreground">
          {msg('FE_TEAM_CANCEL', 'Cancel')}
        </button>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-stretch gap-1.5">
        <ImageUploader value="" onChange={onChange} folder="team-workspace" capture
          label={name} trigger={(openUpload, state) => (
            <button type="button" disabled={disabled || state.uploading} onClick={openUpload}
              className={`flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed px-2 text-[10px] font-extrabold transition disabled:opacity-50 ${required
                ? 'border-primary/50 bg-primary/[0.04] text-primary hover:bg-primary/10'
                : 'border-border text-muted-foreground hover:border-primary/40 hover:text-primary'}`}>
              {state.uploading
                ? <><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />{msg('FE_TEAM_PROOF_UPLOADING', 'Uploading…')}</>
                : <><Camera className="h-3.5 w-3.5" aria-hidden="true" />{required
                  ? msg('FE_TEAM_PROOF_ADD_REQUIRED', 'Add proof')
                  : msg('FE_TEAM_PROOF_ADD', 'Add proof')}</>}
            </button>
          )} />
        <button type="button" disabled={disabled} onClick={() => setLinking(true)}
          aria-label={msg('FE_TEAM_PROOF_PASTE', 'Paste a proof link instead')} title={msg('FE_TEAM_PROOF_PASTE', 'Paste a proof link instead')}
          className="grid w-9 shrink-0 place-items-center rounded-xl border border-border text-muted-foreground transition hover:border-primary/40 hover:text-primary disabled:opacity-50">
          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      {required && (
        <p className="mt-1 text-[9px] font-bold uppercase tracking-wide text-muted-foreground">
          {msg('FE_TEAM_PROOF_REQUIRED_SHORT', 'Proof needed')}
        </p>
      )}
    </div>
  );
}

/** Small inline thumbnail for reviewer views; renders nothing without a value. */
export function EvidenceThumb({ value, label }: { value: string; label?: string }) {
  const [broken, setBroken] = useState(false);
  if (!value) return null;
  return (
    <a href={value} target="_blank" rel="noopener noreferrer"
      className="group inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-bold text-primary hover:border-primary/40">
      {isImage(value) && !broken
        ? <img src={value} alt="" loading="lazy" className="h-6 w-6 rounded object-cover" onError={() => setBroken(true)} />
        : <ExternalLink className="h-3 w-3" aria-hidden="true" />}
      {label || msg('FE_TEAM_OPEN_EVIDENCE', 'Open evidence')}
    </a>
  );
}

export { Loader2 };
