import { launchPayment, paymentCallback } from '@/native/payments';
import { useState, useEffect } from 'react';
import { X, Flame, ShieldCheck, ArrowRight, Repeat2, Loader2 } from 'lucide-react';
import { liveApi } from '@/lib/liveApi';
import { formatNaira } from '@/lib/hgUtils';
import { walletMinCardTopup, walletTopupMin, walletTopupHp } from '@/lib/appConfig';
import { isAllowedPaymentUrl } from '@/lib/safeNavigation';
import ModalPortal from '@/components/ModalPortal';
import { toast } from '@/components/ui/use-toast';
import { msg } from '@/lib/messages';

/**
 * Wallet funding — ONE path.
 *
 * This used to offer "Card" and "Bank Transfer" as two choices. Neither label
 * told the truth: pushing money in always opens the Paystack checkout, where the
 * payer then picks card / transfer / USSD themselves. "Bank transfer" did not
 * open that checkout at all, it tried to provision a dedicated virtual account
 * and sat on a polling spinner — which is why students without a card reached
 * "my card is not with me" and stopped. So the choice is gone: enter an amount,
 * press one button, Paystack shows every payment method it supports.
 *
 * The minimum is the card top-up minimum because that is the path this button
 * actually takes, not the virtual-account minimum.
 *
 * Where the payer comes back is this modal, not the wallet page: `launchPayment`
 * receives `?reference=` on the callback so Wallet.tsx verifies the payment, so
 * closing the modal first would land them on a page that never credits the
 * wallet. After a successful verification we say so and close ourselves.
 */
const PRESETS = [1000, 3000, 5000, 10000];

export default function WalletFundModal({ open, onClose, wallet, onSuccess, onAutoFunding }) {
  const [amount, setAmount] = useState('');
  const [processing, setProcessing] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!open) { setAmount(''); setProcessing(false); setDone(false); }
  }, [open]);

  if (!open) return null;

  const minTopup = walletMinCardTopup();
  const amt = parseFloat(amount);
  const valid = !!amt && amt >= minTopup;

  const handleFund = async () => {
    if (!valid || processing) return;
    setProcessing(true);
    try {
      const result = await liveApi.wallet.fundCard({ amount: amt, callback_url: paymentCallback('/wallet') });
      // S1 — only https on a Paystack host is followed.
      if (!result.authorization_url || !isAllowedPaymentUrl(result.authorization_url)) {
        setProcessing(false);
        toast({
          title: msg('FE_WALLET_FUND_MODAL_PAYMENT_NOT_STARTED', 'Payment not started'),
          description: msg('FE_WALLET_FUND_MODAL_THE_PAYMENT_LINK_DID_NOT_LOOK_SAFE_SO', 'The payment link did not look safe, so nothing was charged. Please try again.'),
          variant: 'destructive',
        });
        return;
      }
      const callback = paymentCallback('/wallet');
      const params = new URLSearchParams(callback.split('?')[1] || '');
      params.set('reference', result.reference);
      // Return INTO this modal (same callback the backend was told to use) so
      // Wallet.tsx verifies the reference while the modal is still mounted.
      await launchPayment(result.authorization_url, `${callback.split('?')[0]}?${params.toString()}`);
      setProcessing(false);
      setDone(true);
      onSuccess?.(result);
    } catch (e) {
      setProcessing(false);
      throw e;
    }
  };

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 hg-scrim flex items-end sm:items-center justify-center p-4" onClick={() => !processing && onClose()}>
        <div className="bg-card rounded-t-3xl sm:rounded-3xl w-full max-w-sm animate-slide-up max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between px-6 pt-5 pb-1">
            <div>
              <h3 className="font-heading font-bold text-lg text-foreground leading-tight">{msg('FE_WALLET_FUND_TITLE', 'Add money')}</h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">{msg('FE_WALLET_FUND_SUB', 'Card, transfer or USSD — you choose in the next step.')}</p>
            </div>
            <button onClick={onClose} disabled={processing} aria-label={msg('FE_WALLET_FUND_CLOSE', 'Close')} className="p-2 -mr-2 rounded-full hover:bg-secondary transition-colors disabled:opacity-40">
              <X className="w-5 h-5 text-muted-foreground" />
            </button>
          </div>

          <div className="px-6 pb-6 pt-4 space-y-5">
            {done ? (
              <div className="space-y-4 py-2">
                <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-success/10">
                  <ShieldCheck className="h-7 w-7 text-success" aria-hidden="true" />
                </div>
                <div className="text-center">
                  <p className="font-heading text-base font-extrabold">{msg('FE_WALLET_FUND_BACK', 'Payment window closed')}</p>
                  <p className="mx-auto mt-1 max-w-[16rem] text-[11px] leading-snug text-muted-foreground">
                    {msg('FE_WALLET_FUND_BACK_HINT', 'If you completed the payment your balance updates in a few seconds. Use “I have paid” on your wallet if it has not.')}
                  </p>
                </div>
                <div className="grid gap-2">
                  <a href="/wallet" onClick={onClose} className="w-full rounded-2xl bg-gradient-cta py-3 text-center font-heading text-sm font-extrabold text-white">
                    {msg('FE_WALLET_FUND_SEE_BALANCE', 'Check my balance')}
                  </a>
                  <button type="button" onClick={() => { setDone(false); setAmount(''); }}
                    className="w-full rounded-xl py-2 text-[11px] font-bold text-muted-foreground hover:text-primary">
                    {msg('FE_WALLET_FUND_AGAIN', 'Add money again')}
                  </button>
                </div>
              </div>
            ) : (
            <>
            <div>
              <label htmlFor="wallet-fund-amount" className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                {msg('FE_WALLET_FUND_AMOUNT', 'How much?')}
              </label>
              <div className="relative mt-2">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 font-heading font-extrabold text-2xl text-muted-foreground/60">₦</span>
                <input
                  id="wallet-fund-amount"
                  type="number"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void handleFund(); }}
                  placeholder="0"
                  autoFocus
                  className="w-full pl-9 pr-4 py-4 rounded-2xl border-2 border-border bg-background text-3xl font-heading font-extrabold tabular-nums focus:outline-none focus:border-primary/50 transition-colors"
                />
              </div>
              <div className="grid grid-cols-4 gap-2 mt-3">
                {PRESETS.map((a) => (
                  <button key={a} type="button" onClick={() => setAmount(String(a))}
                    className={`py-2.5 rounded-xl text-xs font-bold transition-all active:scale-95 ${amount === String(a) ? 'bg-primary text-white shadow-sm' : 'bg-muted text-foreground hover:bg-secondary'}`}>
                    ₦{a >= 1000 ? `${a / 1000}k` : a}
                  </button>
                ))}
              </div>
              <p className={`text-[11px] mt-2.5 ${amount && !valid ? 'text-destructive font-semibold' : 'text-muted-foreground'}`}>
                {amount && !valid
                  ? msg('FE_WALLET_FUND_MIN', 'Minimum is {amount}.', { amount: formatNaira(minTopup) })
                  : msg('FE_WALLET_FUND_MIN_HINT', 'Minimum {amount}.', { amount: formatNaira(minTopup) })}
              </p>
            </div>

            {amt >= walletTopupMin() && (
              <div className="flex items-center gap-2 rounded-xl bg-primary/5 border border-primary/15 px-3 py-2.5">
                <Flame className="w-4 h-4 text-primary shrink-0" />
                <p className="text-[11px] text-foreground font-semibold leading-tight">
                  {msg('FE_WALLET_FUND_HP', 'This top-up earns {hp} HP.', { hp: walletTopupHp() })}
                </p>
              </div>
            )}

            <div className="space-y-3">
              <button
                onClick={() => void handleFund()}
                disabled={processing || !valid}
                className="w-full py-4 rounded-2xl bg-gradient-cta text-white font-heading font-extrabold text-base transition-all active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100 flex items-center justify-center gap-2"
              >
                {processing
                  ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />{msg('FE_WALLET_FUND_OPENING', 'Opening checkout…')}</>
                  : <>{msg('FE_WALLET_FUND_CTA', 'Continue')} {amt ? formatNaira(amt) : ''} <ArrowRight className="w-4 h-4" /></>}
              </button>
              <p className="flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground">
                <ShieldCheck className="w-3.5 h-3.5 text-success" />
                {msg('FE_WALLET_FUND_SECURE', 'Secured by Paystack. Your wallet updates within seconds of payment.')}
              </p>
            </div>

            {onAutoFunding && (
              <button type="button" onClick={onAutoFunding}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold text-muted-foreground hover:text-primary hover:bg-primary/5 transition-colors">
                <Repeat2 className="w-3.5 h-3.5" />
                {msg('FE_WALLET_FUND_AUTO', 'Or fund automatically when your balance is low')}
              </button>
            )}
            </>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
