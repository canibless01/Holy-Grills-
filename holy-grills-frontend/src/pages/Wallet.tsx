import BirthdayGiftPanel from '@/components/wallet/BirthdayGiftPanel';
import { lazy, Suspense, useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { liveApi } from '@/lib/liveApi';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { toast } from '@/components/ui/use-toast';
import WalletSkeleton from '@/components/skeletons/WalletSkeleton';
import HpTransferModal from '@/components/HpTransferModal';
import WalletBalanceCard from '@/components/wallet/WalletBalanceCard';
import ScreenHeader from '@/components/app/ScreenHeader';
import WalletVirtualAccount from '@/components/wallet/WalletVirtualAccount';
import WalletTransactionList from '@/components/wallet/WalletTransactionList';
import WalletFundModal from '@/components/wallet/WalletFundModal';
import MascotStandee from '@/components/mascot/MascotStandee';
import { msg } from '@/lib/messages';
import { useFeatureFlags, showHpTransferUI, isFeatureEnabled } from '@/lib/featureConfig';
import { hpTransferMinOrders } from '@/lib/appConfig';
import { ChevronRight, Repeat2, Sparkles } from 'lucide-react';

const WalletTransferModal = lazy(() => import('@/components/wallet/WalletTransferModal'));
const HpGiftReceipt = lazy(() => import('@/components/wallet/HpGiftReceipt'));
const DeliveryPassPanel = lazy(() => import('@/components/wallet/DeliveryPassPanel'));
const AutoFundingPanel = lazy(() => import('@/components/wallet/AutoFundingPanel'));

export default function Wallet() {
  useFeatureFlags();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, wallet, refreshWallet, refreshHp, hpBalance } = useHolyGrill();
  const [walletTxns, setWalletTxns] = useState([]);
  const [hpTxns, setHpTxns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(() => !!searchParams.get('reference') && !searchParams.has('auto_funding') && !searchParams.has('delivery_pass'));
  const [showAutoFunding, setShowAutoFunding] = useState(() => searchParams.has('auto_funding'));
  const [historyError, setHistoryError] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);
  const [fundingStatus, setFundingStatus] = useState<'pending' | 'error' | 'review' | null>(null);
  const [showFund, setShowFund] = useState(false);
  const [showMoneyTransfer, setShowMoneyTransfer] = useState(() => searchParams.has('transfer'));
  const [receiptId, setReceiptId] = useState<string | null>(() => searchParams.get('transfer'));
  const incomingTransfer = searchParams.get('transfer');
  useEffect(() => {
    if (incomingTransfer) { setReceiptId(incomingTransfer); setShowMoneyTransfer(true); }
  }, [incomingTransfer]);
  const [giftRecipient, setGiftRecipient] = useState<any>(null);
  const [showTransfer, setShowTransfer] = useState(false);
  const [activeTab, setActiveTab] = useState('all');
  // Eligibility and the release gate are independent requirements.
  const [deliveredCount, setDeliveredCount] = useState(null);
  const transferReleased = showHpTransferUI();
  useEffect(() => {
    if (!transferReleased) return;
    let current = true;
    liveApi.orders.list({ status: 'delivered', limit: 100 })
      .then((list) => { if (current) setDeliveredCount(Array.isArray(list) ? list.length : 0); })
      .catch(() => { if (current) setDeliveredCount(null); });
    return () => { current = false; };
  }, [transferReleased]);
  const transferMinimum = hpTransferMinOrders();
  const hpTransferEnabled = transferReleased && deliveredCount != null && deliveredCount >= transferMinimum;

  const checkFunding = async (reference: string, refreshHistory = true) => {
    setVerifying(true);
    try {
      const result = await liveApi.wallet.verifyCardFunding({ reference });
      if (result.payment_status !== 'paid') {
        setFundingStatus('pending');
        return;
      }
      await Promise.all([refreshWallet(), refreshHp()]);
      if (refreshHistory) setHistoryRetry(value => value + 1);
      setFundingStatus(null);
      toast({ title: msg('FE_WALLET_WALLET_FUNDED', 'Wallet funded ❤️‍🔥'), description: msg('FE_WALLET_YOUR_BALANCE_IS_UPDATED', 'Your balance is updated.') });
      const params = new URLSearchParams(searchParams);
      for (const key of ['reference', 'trxref', 'status']) params.delete(key);
      setSearchParams(params, { replace: true });
    } catch (error) {
      setFundingStatus(error?.status === 409 ? 'review' : 'error');
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    let current = true;
    const load = async () => {
      setLoading(true); setHistoryError(false);
      const reference = searchParams.get('reference');
      if (reference && !searchParams.has('auto_funding') && !searchParams.has('delivery_pass') && historyRetry === 0) {
        await checkFunding(reference, false);
      }
      try {
        const [wt, ht] = await Promise.allSettled([
          liveApi.wallet.getTransactions({ limit: 30 }),
          liveApi.hp.getTransactions({ limit: 30 }),
        ]);
        if (!current) return;
        setHistoryError(wt.status === 'rejected' || ht.status === 'rejected');
        if (wt.status === 'fulfilled') setWalletTxns(Array.isArray(wt.value) ? wt.value : (wt.value?.transactions || wt.value?.items || []));
        if (ht.status === 'fulfilled') setHpTxns(Array.isArray(ht.value) ? ht.value : (ht.value?.transactions || ht.value?.items || []));
      } catch (e) { console.error(e); }
      if (current) setLoading(false);
    };
    load();
    return () => { current = false; };
  }, [historyRetry]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFundSuccess = async () => {
    await Promise.all([refreshWallet(), refreshHp()]);
    setHistoryRetry(value => value + 1);
    toast({ title: msg('FE_WALLET_WALLET_FUNDED', 'Wallet funded ❤️‍🔥') });
  };

  if (verifying) return <WalletSkeleton />;

  const balance = wallet?.balance ?? wallet?.wallet_balance ?? null;
  const virtualAccount = wallet?.virtual_account;

  return (
    <div className="space-y-5 animate-fade-in max-w-2xl mx-auto">
      <ScreenHeader eyebrow="Your pocket" title="Wallet" subtitle="Fund once. Pay faster." />

      {fundingStatus && (
        <div role="status" className="rounded-2xl border border-border bg-card p-4 space-y-2">
          <p className="text-sm">{fundingStatus === 'pending'
            ? msg('FE_ORDER_PAYMENT_PENDING', 'Payment has not been confirmed. You can continue payment or check again.')
            : fundingStatus === 'review'
              ? msg('FE_WALLET_PAYMENT_REVIEW', 'This payment needs support review. Do not start another payment.')
              : msg('FE_WALLET_PAYMENT_CHECK_FAILED', 'Payment verification is unavailable. Check again before starting another payment.')}</p>
          {fundingStatus !== 'review' && <button className="text-sm font-bold text-primary" onClick={() => checkFunding(searchParams.get('reference') || '')}>
            {msg('FE_ORDER_PAYMENT_CHECK', 'I have paid — check payment')}
          </button>}
        </div>
      )}

      {balance === 0 && (
        <div className="flex justify-center">
          <MascotStandee mascot="thinking" className="w-32 h-32" alt="Your wallet is empty" />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {searchParams.get('gift_to') && <BirthdayGiftPanel code={searchParams.get('gift_to')} cashEnabled={isFeatureEnabled('wallet_transfer')} hpEnabled={hpTransferEnabled} onCash={person => { setGiftRecipient(person); setReceiptId(null); setShowMoneyTransfer(true); }} onHp={person => { setGiftRecipient(person); setShowTransfer(true); }} />}
        <WalletBalanceCard balance={balance} onFund={() => setShowFund(true)} onSend={isFeatureEnabled('wallet_transfer') ? () => { setGiftRecipient(null); setReceiptId(null); setShowMoneyTransfer(true); } : null} />

        {/* The HP box used to sit here. Automatic funding takes the slot: it is
            the one thing on this page that changes how you pay every week. */}
        <button
          type="button"
          onClick={() => setShowAutoFunding(value => !value)}
          aria-expanded={showAutoFunding}
          aria-controls="automatic-funding-panel"
          className="group relative overflow-hidden rounded-3xl bg-gradient-dark p-5 text-left text-white shadow-card transition-transform active:scale-[0.99]"
        >
          <div className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-primary/40 blur-2xl" aria-hidden="true" />
          <div className="relative flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/12">
              <Repeat2 className="h-5 w-5 text-accent" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-accent">
                <Sparkles className="h-3 w-3" aria-hidden="true" /> Set and forget
              </div>
              <div className="mt-1 font-heading text-lg font-extrabold leading-tight">Automatic funding</div>
              <p className="mt-1 text-xs leading-relaxed text-white/70">
                Top up from your card when the wallet runs low, so checkout never stops you.
              </p>
              <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[11px] font-extrabold text-foreground">
                {showAutoFunding ? 'Hide setup' : 'Set it up'}
                <ChevronRight className={`h-3 w-3 transition-transform ${showAutoFunding ? 'rotate-90' : ''}`} aria-hidden="true" />
              </span>
            </div>
          </div>
        </button>
      </div>

      <WalletVirtualAccount account={virtualAccount} />
      <Suspense fallback={null}><DeliveryPassPanel key={user?.id} callbackId={searchParams.get('delivery_pass')} onPaid={async () => {
        await refreshWallet(); setHistoryRetry(value => value + 1);
        const params = new URLSearchParams(searchParams);
        for (const key of ['reference', 'trxref', 'status']) params.delete(key);
        params.set('delivery_pass', 'manage'); setSearchParams(params, { replace: true });
      }} /></Suspense>

      {showAutoFunding && (
        <section id="automatic-funding" className="overflow-hidden rounded-3xl border border-border/70 bg-gradient-to-b from-primary/[0.06] to-transparent p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-heading font-bold text-sm text-foreground">Your automatic funding</h2>
              <p className="text-xs text-muted-foreground">Change the amount, the card or the trigger.</p>
            </div>
            <button type="button" onClick={() => setShowAutoFunding(false)} className="text-xs font-bold text-muted-foreground">Close</button>
          </div>
          <div id="automatic-funding-panel">
            <Suspense fallback={<p role="status" className="text-sm">Loading automatic funding…</p>}><AutoFundingPanel reference={searchParams.has('auto_funding') ? (searchParams.get('reference') || searchParams.get('trxref')) : null} planId={searchParams.get('auto_funding')} onPaid={async () => {
              await Promise.all([refreshWallet(), refreshHp()]);
              setHistoryRetry(value => value + 1);
              const params = new URLSearchParams(searchParams);
              for (const key of ['reference', 'trxref', 'status']) params.delete(key);
              setSearchParams(params, { replace: true });
            }} /></Suspense>
          </div>
        </section>
      )}

      {historyError && <p role="alert" className="text-sm text-destructive">
        {msg('FE_WALLET_HISTORY_UNAVAILABLE', 'Some transaction history could not be loaded.')}{' '}
        <button onClick={() => setHistoryRetry(value => value + 1)} className="underline">{msg('FE_LOOKUP_RETRY', 'Retry')}</button>
      </p>}
      <WalletTransactionList
        walletTxns={walletTxns}
        hpTxns={hpTxns}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        loading={loading}
        onReceipt={id => { setReceiptId(id); setShowMoneyTransfer(true); }}
      />

      <WalletFundModal
        open={showFund}
        onClose={() => setShowFund(false)}
        wallet={wallet}
        onSuccess={handleFundSuccess}
        onAutoFunding={() => { setShowFund(false); setShowAutoFunding(true); setTimeout(() => document.getElementById('automatic-funding')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0); }}
      />

      {showMoneyTransfer && <Suspense fallback={<p role="status" className="text-sm">Loading transfer details…</p>}><WalletTransferModal key={`${user?.id}:${receiptId || 'send'}`} receiptId={receiptId} initialRecipient={giftRecipient} onClose={() => {
        setShowMoneyTransfer(false); setReceiptId(null);
        if (searchParams.has('transfer')) { const params = new URLSearchParams(searchParams); params.delete('transfer'); setSearchParams(params, { replace: true }); }
      }} onSuccess={async () => { await refreshWallet(); setHistoryRetry(value => value + 1); }} /></Suspense>}

      {searchParams.get('hp_gift') && <Suspense fallback={null}><HpGiftReceipt key={`${user?.id}:${searchParams.get('hp_gift')}`} id={searchParams.get('hp_gift')} onClose={() => { const params = new URLSearchParams(searchParams); params.delete('hp_gift'); setSearchParams(params, { replace: true }); }} /></Suspense>}
      <HpTransferModal initialRecipient={giftRecipient} open={showTransfer && transferReleased} onClose={() => setShowTransfer(false)} />
    </div>
  );
}
