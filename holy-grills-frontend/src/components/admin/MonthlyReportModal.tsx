import { useState, useEffect, useRef } from 'react';
import { Loader2, Send, Copy, Check, RotateCcw, MessageCircle } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { Modal, Field } from './AdminShared';
import { toast } from '@/components/ui/use-toast';
import { buildWhatsAppShareUrl } from '@/lib/whatsappShare';

/**
 * The monthly WhatsApp report, inside the Monthly Reviews screen.
 *
 * Select an ambassador and a month, generate, read it, edit it if the wording
 * needs fixing, then share. Three rules the screen enforces rather than trusts:
 *
 *   1. Only what was earned appears. A category that paid nothing is left out
 *      entirely — never printed as "0 HP", which reads as something taken away.
 *   2. Only the selected month. There is no "lifetime" line and no running
 *      total, because neither one is a reward any more.
 *   3. The generated text is kept even after an edit. What the rules said and
 *      what the ambassador was told are two different facts, and both matter
 *      when somebody asks about a payment next year.
 */
export function MonthlyReportModal({ ambassadorId, month, onClose }: {
  ambassadorId: string; month: string; onClose: () => void;
}) {
  const [report, setReport] = useState<any>(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const loadVersion = useRef(0);
  useEffect(() => () => { loadVersion.current += 1; }, []);

  const generate = async () => {
    const version = ++loadVersion.current;
    setLoading(true); setError(false); setReport(null); setText('');
    try {
      const res = await liveApi.ambassadors.monthlyReport(ambassadorId, month);
      if (version !== loadVersion.current) return;
      setReport(res);
      setText(res?.message || '');
    } catch {
      if (version === loadVersion.current) setError(true);
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  };
  useEffect(() => { void generate(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ambassadorId, month]);

  const edited = Boolean(report) && text.trim() !== String(report?.message || '').trim();
  const phone = report?.phone || undefined;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: 'Could not copy — select the text and copy it by hand', variant: 'destructive' });
    }
  };

  /**
   * Sharing opens WhatsApp with the text pre-filled; a person still presses
   * send there. "Sent" is therefore their word, not the app's, so it is only
   * recorded once they say so below.
   */
  const share = async () => {
    window.open(buildWhatsAppShareUrl(text, phone), '_blank', 'noopener,noreferrer');
    setSending(true);
  };

  const confirmSent = async (method: string) => {
    try {
      await liveApi.ambassadors.markMonthlyReportSent({
        report_id: report?.report_id || report?.id || '',
        text, method,
      });
      toast({ title: 'Recorded as sent', description: edited ? 'Your edited wording is what was kept.' : undefined });
      onClose();
    } catch (e: any) {
      toast({ title: e.message || 'Could not record that', variant: 'destructive' });
    }
  };

  return (
    <Modal open onClose={onClose} title={`Monthly report — ${report?.month_name || month}`}>
      {loading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <div className="space-y-3 py-4">
          <p role="alert" className="text-sm text-destructive">
            The monthly report could not be generated.
          </p>
          <button onClick={() => void generate()} className="text-sm underline">Try again</button>
        </div>
      ) : (
        <div className="space-y-3">
          {report?.name && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{report.name}</span>
              <span className="text-muted-foreground">· {report.month_name}</span>
              {report?.earned?.hp > 0 && (
                <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 font-bold">
                  {report.earned.hp} HP
                </span>
              )}
            </div>
          )}

          {!report?.has_record && (
            <p className="rounded-lg bg-muted/60 p-2.5 text-xs text-muted-foreground">
              No score has been recorded for this month yet. The message below is what the
              rules currently produce — grade the month first if it should show a performance figure.
            </p>
          )}

          <Field label="Message">
            <textarea
              value={text}
              onChange={e => setText(e.target.value)}
              rows={16}
              spellCheck
              className="w-full mt-1 rounded-xl border border-border p-3 text-[13px] leading-relaxed font-sans"
              aria-label="Monthly report message"
            />
          </Field>

          {edited && (
            <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 p-2.5 text-xs text-muted-foreground">
              <RotateCcw className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>
                You have changed the wording. The original is kept alongside it, so the record shows
                both what the rules said and what was sent.
              </span>
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button onClick={() => void copy()}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[11px] font-bold hover:bg-muted">
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button onClick={() => void share()}
              className="inline-flex items-center gap-1.5 rounded-full bg-success px-3 py-1.5 text-[11px] font-bold text-white">
              <MessageCircle className="w-3.5 h-3.5" /> Share on WhatsApp
            </button>
            {edited && (
              <button onClick={() => setText(String(report?.message || ''))}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[11px] font-bold hover:bg-muted">
                <RotateCcw className="w-3.5 h-3.5" /> Reset to generated
              </button>
            )}
          </div>

          {/* Sharing is not sending proof. Only the admin can say it went out. */}
          {sending && (
            <div className="rounded-xl border border-border p-3 space-y-2">
              <p className="text-xs font-bold">Did it send?</p>
              <p className="text-[11px] text-muted-foreground">
                WhatsApp has opened with the message — but opening it is not proof of a share.
                Confirm only once you have actually sent it.
              </p>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => void confirmSent('whatsapp_share')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-[11px] font-bold text-white">
                  <Send className="w-3.5 h-3.5" /> Yes, it was sent
                </button>
                <button onClick={() => setSending(false)}
                  className="rounded-full border border-border px-3 py-1.5 text-[11px] font-bold hover:bg-muted">
                  Not yet
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
