import CheckoutDeliveryGroups from '@/components/checkout/CheckoutDeliveryGroups';
import { cartDeliveryPlan, dateMatchesDays } from '@/lib/menuDeliveryDays';
import { launchPayment } from '@/native/payments';
import { useCheckoutStore } from '@/hooks/useCheckoutStore';
import { useStorePickup } from '@/hooks/useStorePickup';
import { rememberPaymentCart, settlePaidCart } from '@/lib/paidCart';
import ScheduleOrderPanel from '@/components/ScheduleOrderPanel';
import { guestOrders as readGuestOrders, saveGuestOrder, settleGuestCart, forgetGuestOrder } from '@/lib/guestOrders';
import { isAllowedPaymentUrl } from '@/lib/safeNavigation';
import { localStore } from '@/lib/storage';
import { isFeatureEnabled, useFeatureFlags } from '@/lib/featureConfig';
import HeroCarousel from '@/components/HeroCarousel';
import StorefrontSlider from '@/components/storefront/StorefrontSlider';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronDown, MapPin, CreditCard, Wallet, Split, Check, AlertCircle, AlertTriangle, Tag, User, Plus, Clock, Flame, Gift, ArrowUpRight } from 'lucide-react';
import { mockApi } from '@/lib/mockApi';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import { isProfileIncomplete, profileStepsLeft } from '@/lib/profileCompletion';
import ProfileCompletionCard from '@/components/profile/ProfileCompletionCard';
import ProfileCompletionPrompt, { PROFILE_PROMPT_ID } from '@/components/profile/ProfileCompletionPrompt';
import { dismissPrompt } from '@/lib/promptQueue';
import ProfileCompletionReminder from '@/components/profile/ProfileCompletionReminder';
import { useCampus } from '@/lib/campusContext';
import { formatNaira } from '@/lib/hgUtils';
import { squadOrderDiscountEnabled, squadOrderDiscountPct, squadDeliveryDiscountEnabled, squadDeliveryDiscountPct } from '@/lib/appConfig';
import { toast } from '@/components/ui/use-toast';
import { msg, useMessages } from '@/lib/messages';
import FreeSideCreditModal from '@/components/FreeSideCreditModal';
import SquadOrderButton from '@/components/checkout/SquadOrderButton';
import DeliveryLocationMap from '@/components/DeliveryLocationMap';
import CheckoutKitchenClosedPopup from '@/components/CheckoutKitchenClosedPopup';
import { useSound } from '@/lib/SoundProvider';
import Skeleton from '@/components/Skeleton';
import { readFeeCache, writeFeeCache } from '@/lib/deliveryUtils';
import type { CalculateDeliveryFeePayload, CreateOrderPayload, PaymentMethod } from '@/types/orders';
import type { FreeSideItem } from '@/types/free-sides';
import { checkoutIntent } from '@/lib/checkoutIntent';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { haptic } from '@/lib/haptic';

function CheckoutSkeleton() {
  return (
    <div className="space-y-4 pb-24">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-8 w-40" />
      {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
    </div>
  );
}

export default function Checkout() {
  useMessages();
  useFeatureFlags();
  const freeSidesReleased = isFeatureEnabled('free_side_credits');
  const navigate = useNavigate();
  const location = useLocation();
  const passed = location.state || {};
  const redemptionId = new URLSearchParams(location.search).get('reward') || passed.reward_redemption_id || null;
  const rewardOnly = !!redemptionId;
  const { cart: fullCart, wallet, user, refreshUser, refreshCart, clearCart, isAuthenticated } = useHolyGrill();

  // Progressive profiling: signup collects identity only. A student who has not
  // added department, level and birthday sees the completion card here and the
  // order button waits for it, so the first order always carries the data the
  // kitchen and the reports read.
  const profileIncomplete = isAuthenticated && isProfileIncomplete(user);
  // The customer chooses how to handle an incomplete profile: finish it and stay
  // on the account (order linked, rewards credited), or continue as a guest. The
  // guest path reuses the existing guest checkout, never a second order system.
  const [checkoutProfileChoice, setCheckoutProfileChoice] = useState('ask');
  const [profileCompletedInline, setProfileCompletedInline] = useState(false);
  // The profiling choice and its three steps are a pop-up here as well. Closing
  // it does not open the gate: the order button stays disabled until the customer
  // finishes the profile or picks the guest path, and the reminder row brings the
  // pop-up back.
  const [profilePromptOpen, setProfilePromptOpen] = useState(false);
  // True when the person pressed a control that opens the pop-up themselves. An
  // explicit press must always show it, even if the prompt was dismissed for
  // the session earlier (say, when they picked the guest path).
  const [profilePromptForced, setProfilePromptForced] = useState(false);
  const profilePromptOpened = useRef(false);
  const asGuestOrder = profileIncomplete && checkoutProfileChoice === 'guest';
  const [deliveryGroup, setDeliveryGroup] = useState('all');
  const dayPlan = cartDeliveryPlan(fullCart?.items || [], rewardOnly ? 'all' : deliveryGroup);
  const cart = dayPlan.split ? { ...fullCart, items: dayPlan.items,
    subtotal: dayPlan.items.reduce((sum, item) => sum + Number(item.menu_items?.price || item.unit_price || 0) * Number(item.quantity || 1), 0) } : fullCart;
  useEffect(() => {
    if (!profileIncomplete) { setProfilePromptOpen(false); return; }
    if (checkoutProfileChoice === 'guest') { setProfilePromptOpen(false); return; }
    if (!profilePromptOpened.current) {
      profilePromptOpened.current = true;
      setProfilePromptOpen(true);
    }
  }, [profileIncomplete, checkoutProfileChoice]);

  const orderRequest = useRef<Promise<any> | null>(null);
  // Some Paystack methods finish in another tab without returning this one.
  // Resume only this tab's unpaid receipt; verify server-side, never from URL flags.
  useEffect(() => {
    if (isAuthenticated) return;
    let active = true, busy = false, attempts = 0;
    const recoverPayment = async () => {
      const receipt = readGuestOrders().find(row => row.payment_status === 'pending');
      if (!active || busy || !receipt || attempts >= 12) return;
      busy = true; attempts++;
      try {
        const result = await mockApi.orders.verifyPayment(receipt.id, { claim_token: receipt.claim_token });
        if (active && result?.payment_status === 'paid') {
          saveGuestOrder({ ...receipt, payment_status: 'paid' }, receipt.claim_token);
          if (settleGuestCart({ ...receipt, payment_status: 'paid' })) await refreshCart();
          navigate(`/order-confirmation/${receipt.id}`, { replace: true, state: { claim_token: receipt.claim_token } });
        }
      } catch { /* Keep the unpaid cart and its existing order available to retry. */ }
      finally { busy = false; }
    };
    void recoverPayment();
    const timer = setInterval(recoverPayment, 15000);
    const onFocus = () => { attempts = 0; void recoverPayment(); };
    window.addEventListener('focus', onFocus);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [isAuthenticated, navigate, refreshCart]);
  const { campus, openGate } = useCampus();
  const { play } = useSound();
  const rewardStateKey = user?.id && campus?.id ? `hg_checkout_rewards:${user.id}:${campus.id}` : null;
  const pendingKey = campus?.id ? `hg_pending_checkout:${user?.id || 'guest'}:${campus.id}` : null;
  const [rewardSelection, setRewardSelection] = useState({ key: null as string | null, hp: 'none', delivery: 'none' });
  const checkoutScope = useRef(pendingKey); checkoutScope.current = pendingKey;
  const attemptNonce = useRef<string | null>(null);
  const abandonment = useRef(false);
  const [abandoning, setAbandoning] = useState(false);
  const [pendingCheckout, setPendingCheckout] = useState<any>(null);
  const [rewardPreview, setRewardPreview] = useState<{ key: string; data?: { hp: any[]; delivery: any[] }; error?: string } | null>(null);
  const [rewardOptionsRetry, setRewardOptionsRetry] = useState(0);
  useEffect(() => {
    attemptNonce.current = pendingKey ? localStore.getItem(pendingKey + ':attempt') : null;
    let saved;
    try { saved = JSON.parse(rewardStateKey ? localStore.getItem(rewardStateKey) || 'null' : 'null'); } catch { saved = null; }
    setRewardSelection({ key: rewardStateKey, hp: typeof saved?.hp === 'string' ? saved.hp : 'none', delivery: typeof saved?.delivery === 'string' ? saved.delivery : 'none' });
    try { setPendingCheckout(pendingKey ? JSON.parse(localStore.getItem(pendingKey) || 'null') : null); } catch { setPendingCheckout(null); }
  }, [rewardStateKey, pendingKey]);
  const hpRewardId = rewardSelection.key === rewardStateKey ? rewardSelection.hp : 'none';
  const deliveryRewardId = rewardSelection.key === rewardStateKey ? rewardSelection.delivery : 'none';
  const rewardChoicesReady = !isAuthenticated || (!!rewardStateKey && rewardSelection.key === rewardStateKey);
  const chooseReward = (kind: 'hp' | 'delivery', value: string) => {
    const next = { ...rewardSelection, key: rewardStateKey, [kind]: value };
    if (rewardStateKey) localStore.setItem(rewardStateKey, JSON.stringify(next));
    setRewardSelection(next);
  };
  const clearPendingCheckout = (rotate = false) => {
    if (rotate && pendingKey) { attemptNonce.current = crypto.randomUUID(); localStore.setItem(pendingKey + ':attempt', attemptNonce.current); }
    if (pendingKey) localStore.removeItem(pendingKey); setPendingCheckout(null);
  };

  const [loading, setLoading] = useState(true);
  const [referenceLoading, setReferenceLoading] = useState(true);
  const [referenceError, setReferenceError] = useState('');
  const [referenceRetry, setReferenceRetry] = useState(0);
  const referenceCampus = useRef<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [windowStatus, setWindowStatus] = useState(null);
  // Closed-kitchen popup. Raised from two places: the status read on load, and a
  // Place Order the backend refused because the window closed in between (a
  // race, or the status call never returned). Either way the guest gets the same
  // offer — schedule for the next opening, or cancel.
  const [showClosedPopup, setShowClosedPopup] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [scheduleRequested, setScheduleRequested] = useState(false);
  const [hostels, setHostels] = useState([]);
  const [gates, setGates] = useState([]);
  const [addresses, setAddresses] = useState([]);

  const [deliveryType, setDeliveryType] = useState(null);
  const [hostelId, setHostelId] = useState(null);
  const [gateId, setGateId] = useState(null);
  const [deliveryFee, setDeliveryFee] = useState(0);
  const [deliveryPin, setDeliveryPin] = useState(null);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [feePreview, setFeePreview] = useState(null);
  const [radiusError, setRadiusError] = useState(null);
  // The saved address the guest picked, if any. Sent with the order as
  // `delivery_address_id` so the backend re-reads the stored
  // delivery_type/delivery_location_id/coordinates instead of trusting what we
  // replayed client-side.
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  // A saved address whose hostel/gate no longer resolves — shown as needing a
  // re-pick rather than failing the order.
  const [addressNeedsReselect, setAddressNeedsReselect] = useState(null);
  // Exactly the three methods the picker below offers (wallet/card/split).
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('card');
  const [walletAmount, setWalletAmount] = useState(0);
  const [notes, setNotes] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const confirmedContact = useRef('');
  const contactSubmitting = useRef(false);
  // A signed-in customer who chose the guest path still has a name and an email
  // on the account. Seed those into the guest fields so nobody retypes what we
  // already hold, and let them change anything that differs for this order.
  useEffect(() => {
    if (!isAuthenticated) return;
    setGuestName((value) => value || user?.full_name || '');
    setGuestPhone((value) => value || user?.profile?.phone || user?.phone || '');
    setGuestEmail((value) => value || user?.email || '');
  }, [isAuthenticated, user?.id, user?.full_name, user?.email, user?.phone, user?.profile?.phone]);
  const guestFlow = !isAuthenticated || asGuestOrder;
  const rawGuestPhone = (guestPhone || user?.profile?.phone || user?.phone || '').replace(/[\s()\-]/g, '');
  const guestIdentity = {
    name: (guestName || user?.full_name || '').trim(),
    // A stored number can arrive as 234801..., which the validator reads as
    // missing its plus. Normalise it once here, not in three places.
    phone: rawGuestPhone.startsWith('234') && rawGuestPhone.length === 13 ? `+${rawGuestPhone}` : rawGuestPhone,
    email: (guestEmail || user?.email || '').trim().toLowerCase(),
  };
  useEffect(() => { confirmedContact.current = ''; }, [user?.id, campus?.id]);
  const [contactAction, setContactAction] = useState<'order' | 'schedule' | null>(null);
  const [contactDraft, setContactDraft] = useState('');
  const [contactError, setContactError] = useState('');
  const [saveAddressOpen, setSaveAddressOpen] = useState(false);
  const [addressLabel, setAddressLabel] = useState('');
  const [addressCity, setAddressCity] = useState('');
  const [savingAddress, setSavingAddress] = useState(false);
  const [addressSaveError, setAddressSaveError] = useState('');
  const askForContact = (action: 'order' | 'schedule') => {
    setContactDraft(confirmedContact.current || user?.phone || user?.profile?.phone || guestPhone || '');
    setContactError(''); setContactAction(action);
  };

  const [error, setError] = useState(null);
  // A PRICE_CHANGED reply whose refreshed total equals the total on screen is not
  // a price change the shopper can act on. It gets one quiet retry with the
  // server's own quote instead of a banner accusing them of missing a new price.
  const priceRetried = useRef(false);
  // `available_sides` are the backend's curated free-side items — the only
  // things a credit can be spent on (GET /free-sides).
  const [freeSideCredits, setFreeSideCredits] = useState<{
    count: number;
    expires_at: string | null;
    available_sides: FreeSideItem[];
  }>({ count: 0, expires_at: null, available_sides: [] });
  const [showFreeSide, setShowFreeSide] = useState(false);
  const [rewardPanel, setRewardPanel] = useState<'rewards' | 'free' | null>(null);
  const [gatePickupNotice, setGatePickupNotice] = useState(false);
  const [freeSideChoice, setFreeSideChoice] = useState<FreeSideItem | null>(null);
  // The cart_free_side_selections row created by POST /free-sides/select — kept
  // so changing the choice can replace it instead of stacking selections.
  const [freeSideSelectionId, setFreeSideSelectionId] = useState<string | number | null>(null);
  const [freeSideBusy, setFreeSideBusy] = useState(false);
  const freeSideBusyRef = useRef(false);
  const [freeSideSelections, setFreeSideSelections] = useState<any[]>([]);
  const [freeSideLoadError, setFreeSideLoadError] = useState('');
  const [freeSideLoading, setFreeSideLoading] = useState(true);
  const applyFreeSideStatus = (value) => {
    setFreeSideCredits(value);
    const selections = value.active_selections || [];
    setFreeSideSelections(selections);
    setFreeSideSelectionId(selections.length === 1 ? selections[0].id : null);
    setFreeSideChoice(selections.length === 1 ? selections[0].free_side_items : null);
    setFreeSideLoadError('');
  };
  const refreshFreeSides = async () => {
    setFreeSideLoading(true);
    try { const value = await mockApi.rewards.getFreeSideCredits(); applyFreeSideStatus(value); return value; }
    catch (e) { setFreeSideLoadError(e.message || msg('FE_FREE_SIDES_LOAD_ERROR', 'Free-side rewards could not be loaded. Please retry.')); }
    finally { setFreeSideLoading(false); }
  };
  const pickupRelease = isFeatureEnabled('store_pickup');
  const storeRelease = isFeatureEnabled('multi_store_ordering');
  const checkoutStore = useCheckoutStore(campus?.id,deliveryType,deliveryPin,storeRelease);
  const storePickup = useStorePickup(campus?.id,pickupRelease,checkoutStore.selectedId || undefined);
  useEffect(()=>{if(deliveryType==='store_pickup' && !pickupRelease){setDeliveryType(null);setDeliveryFee(0);}},[pickupRelease,deliveryType]);
  const gatePickup = deliveryType === 'off_campus' && !!gateId && deliveryPin?.lat == null;
  const pickupGate = gates.find(gate => gate.id === gateId);
  useEffect(() => {
    setGatePickupNotice(gatePickup);
  }, [gatePickup, gateId]);
  const selectCheckoutGate = (gate) => {
    setSelectedAddressId(null); setGateId(gate.id);
    if (!deliveryPin) { setDeliveryAddress(`Pickup at ${gate.name}`); setLandmark(''); }
    calcOffCampusFee(gate.id, deliveryPin, { keepGate: true });
  };
  const [showGateSelector, setShowGateSelector] = useState(true);
  const [globalAddons, setGlobalAddons] = useState([]);
  const [selectedGlobalAddonIds, setSelectedGlobalAddonIds] = useState([]);
  const [scheduledWindow, setScheduledWindow] = useState(null);
  const [showSchedulePicker, setShowSchedulePicker] = useState(false);
  const needsMealDate = !rewardOnly && (dayPlan.incompatible || (dayPlan.restricted && !dateMatchesDays(scheduledWindow?.date, dayPlan.days)));

  // E3: this used to be seeded from location.state.squadId, which the cart could
  // never set (its squad switch was unreachable). Squad selection is made here.
  const [squadSelection, setSquadSelection] = useState(null);
  const [reschedule, setReschedule] = useState(null); // { date, payload } — today full, awaiting schedule confirm
  // Promo code is now managed here (moved from the cart page) so the cart stays
  // a pure review of items and checkout owns all order-level adjustments.
  const [promoCode, setPromoCode] = useState('');
  const [promoResult, setPromoResult] = useState(null);
  const [promoError, setPromoError] = useState(null);
  const [validatingPromo, setValidatingPromo] = useState(false);
  // Ambassador meal discounts (separate from wallet credit — a food-only,
  // expiring, single/multi-use reward; delivery stays payable in full).
  const [mealDiscounts, setMealDiscounts] = useState<any[]>([]);
  const [selectedMealDiscountId, setSelectedMealDiscountId] = useState<string | null>(null);
  const [mealDiscountLoading, setMealDiscountLoading] = useState(false);
  const [mealDiscountError, setMealDiscountError] = useState(false);
  const [mealDiscountRetry, setMealDiscountRetry] = useState(0);
  useEffect(() => {
    if (!isAuthenticated) { setMealDiscounts([]); setSelectedMealDiscountId(null); setMealDiscountError(false); setMealDiscountLoading(false); return; }
    let live = true;
    setMealDiscountLoading(true); setMealDiscountError(false);
    mockApi.ambassadors.myMealDiscounts()
      .then((rows) => {
        if (!live) return;
        const available = (rows || []).filter((d: any) => d.status === 'active' && d.uses_remaining > 0);
        setMealDiscounts(available);
        setSelectedMealDiscountId(id => available.some(d => d.id === id) ? id : null);
      })
      .catch(() => { if (live) setMealDiscountError(true); })
      .finally(() => { if (live) setMealDiscountLoading(false); });
    return () => { live = false; };
  }, [isAuthenticated, user?.id, mealDiscountRetry]);


  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(false);
      if (!campus?.id) { setReferenceLoading(false); return; }
      if (referenceCampus.current !== campus.id) {
        referenceCampus.current = campus.id;
        setHostels([]); setGates([]); setGlobalAddons([]); setWindowStatus(null);
        setHostelId(null); setGateId(null); setSelectedAddressId(null); setDeliveryPin(null); setDeliveryFee(0);
      }
      setReferenceLoading(true); setReferenceError('');
      const failures: string[] = [];
      const read = async (label: string, task: Promise<any>, apply: (value: any) => void) => {
        try { const value = await task; if (active) apply(value); }
        catch { failures.push(label); }
      };
      await Promise.all([
        read('ordering times', mockApi.orders.getDeliveryWindowStatus(campus.id), setWindowStatus),
        read('hostels', mockApi.delivery.getHostels(), value => setHostels(value || [])),
        read('gates', mockApi.delivery.getGates(), value => setGates(value || [])),
        read('extras', mockApi.menu.getGlobalAddons(), value => setGlobalAddons(Array.isArray(value) ? value : (value?.addons || value?.global_addons || []))),
      ]);
      if (active) { setReferenceLoading(false); setReferenceError(failures.length ? `Could not load ${failures.join(', ')}. Your other delivery choices are still available.` : ''); }
    };
    load();
    try { const saved = JSON.parse(sessionStorage.getItem('hg_scheduled_window') || 'null'); setScheduledWindow(saved?.campus_id === campus?.id && saved?.date ? saved : null); } catch { /* ignore */ }
    return () => { active = false; };
  }, [campus?.id, referenceRetry]); // eslint-disable-line react-hooks/exhaustive-deps

  // Closed kitchen on load. Only an EXPLICIT is_open === false counts: `null`
  // means the campus is not resolved yet, which is "unknown", not "closed" —
  // showing the popup then would tell a guest who has not picked a campus that
  // the kitchen is shut.
  useEffect(() => {
    if (!dayPlan.restricted && windowStatus?.is_open === false && !scheduledWindow && !scheduleRequested && !pendingCheckout) setShowClosedPopup(true);
  }, [windowStatus, scheduledWindow, scheduleRequested, pendingCheckout, dayPlan.restricted]);

  // Addresses + free side credits are auth-scoped. The auth state resolves
  // AFTER mount, so this has to react to it — a mount-only fetch left both
  // stuck at their defaults (free sides always read 0).
  useEffect(() => {
    if (!isAuthenticated) return;
    let live = true;
    void mockApi.addresses.list().then(a => { if (live) setAddresses(a || []); }).catch(() => { /* Keep checkout usable without saved addresses. */ });
    if (freeSidesReleased) {
      setFreeSideLoading(true);
      void mockApi.rewards.getFreeSideCredits()
        .then(value => { if (live) applyFreeSideStatus(value); })
        .catch(e => { if (live) setFreeSideLoadError(e.message || msg('FE_FREE_SIDES_LOAD_ERROR', 'Free-side rewards could not be loaded. Please retry.')); })
        .finally(() => { if (live) setFreeSideLoading(false); });
    }
    return () => { live = false; };
  }, [isAuthenticated, freeSidesReleased]);

  const [quoteState, setQuoteState] = useState<{ key: string; data?: any; error?: string } | null>(null);
  const [quoteRetry, setQuoteRetry] = useState(0);
  const quoteKey = JSON.stringify({ mealDate: needsMealDate, schedule: scheduledWindow, scheduleRequested, store: checkoutStore.selectedId, user: user?.id, campus: campus?.id, items: cart?.items, redemptionId, deliveryType, hostelId, gateId, deliveryPin, selectedAddressId, promo: promoResult?.code, squadSelection, selectedGlobalAddonIds, freeSideSelections, freeSidesReleased, hpRewardId, deliveryRewardId, rewardChoicesReady, mealDiscount: selectedMealDiscountId });
  const quote = quoteState?.key === quoteKey ? quoteState.data : null;
  const rewardPreviewKey = `${user?.id || ''}:${campus?.id || ''}:${!!squadSelection?.squad_id}`;
  const ownedRewards = rewardPreview?.key === rewardPreviewKey ? rewardPreview : null;
  const rewardOptions = quote ? { hp: quote.available_hp_rewards || [], delivery: quote.available_delivery_rewards || [] } : ownedRewards?.data || { hp: [], delivery: [] };
  const rewardOptionsReady = !!quote || !!ownedRewards?.data;
  const rewardOptionsError = !quote ? ownedRewards?.error : null;
  useEffect(() => {
    if (!isAuthenticated || !user?.id || !campus?.id) return;
    let live = true;
    const key = rewardPreviewKey;
    setRewardPreview({ key });
    void mockApi.orders.rewardOptions({ squad: squadSelection?.squad_id ? 'true' : 'false' })
      .then(data => { if (live) setRewardPreview({ key, data: { hp: data.hp || [], delivery: data.delivery || [] } }); })
      .catch(error => { if (live) setRewardPreview({ key, error: error.message || 'Your rewards could not be loaded. Please retry.' }); });
    return () => { live = false; };
  }, [isAuthenticated, rewardPreviewKey, rewardOptionsRetry]);
  const deliveryRewardLabel = (reward) => {
    const terms = reward.percentage != null ? `${reward.percentage}% off delivery${reward.cap ? `, up to ${formatNaira(reward.cap)}` : ''}` : 'Delivery reward';
    return `${reward.name} · ${terms}${quote ? ` · ${formatNaira(reward.discount)} off this order` : ''}`;
  };
  const quoteReady = !!quote && !needsMealDate;
  const quoteError = quoteState?.key === quoteKey ? quoteState.error : null;
  const subtotal = quote?.subtotal ?? (rewardOnly ? 0 : (cart?.subtotal != null ? cart.subtotal : (passed.subtotal || 0)));
  const promoDiscount = quote?.promo_discount ?? (promoResult?.calculated_discount || 0);
  const squadSubPct = squadSelection?.squad_id && squadOrderDiscountEnabled() ? squadOrderDiscountPct() : 0;
  const squadDelEnabled = squadSelection?.squad_id && squadDeliveryDiscountEnabled();
  const squadDeliveryPct = squadDelEnabled ? squadDeliveryDiscountPct() : 0;
  const squadDiscount = quote?.squad_discount ?? (squadSubPct > 0 ? subtotal * (squadSubPct / 100) : 0);
  const squadItemCount = (cart?.items || []).reduce((s, ci) => s + (ci.quantity || 1), 0);
  const selectedGlobalAddons = globalAddons.filter((a) => selectedGlobalAddonIds.includes(a.id));
  const globalAddonsTotal = selectedGlobalAddons.reduce((s, a) => s + (Number(a.price) || 0), 0);
  const effectiveDeliveryFee = quote?.delivery_fee ?? Math.round(deliveryFee * (1 - squadDeliveryPct / 100));
  const total = quote?.total_amount ?? (Math.max(0, subtotal - promoDiscount - squadDiscount) + effectiveDeliveryFee + globalAddonsTotal);
  const hpPreview = quote?.hp_preview?.total_hp || 0;

  // A guest order cannot spend wallet balance or split with it: those belong to
  // the account. Card is the only method for a guest checkout.
  const effectivePayment = (isAuthenticated && !asGuestOrder) ? paymentMethod : 'card';

  const calcOnCampusFee = async (id) => {
    if (!id) { setDeliveryFee(0); setFeePreview(null); return; }
    try {
      const res = await mockApi.delivery.calculateFee({ delivery_type: 'on_campus', delivery_location_id: id });
      setDeliveryFee(res.delivery_fee ?? res.fee ?? 0);
    } catch { setDeliveryFee(0); }
    setFeePreview(null);
  };

  const pinRef = useRef(null);
  const gateRef = useRef(null);
  const feeTimer = useRef(null);
  const feeRequestId = useRef(0);
  useEffect(() => {
    feeRequestId.current += 1;
    if (feeTimer.current) clearTimeout(feeTimer.current);
    pinRef.current = null; gateRef.current = null;
    setHostelId(null); setGateId(null); setDeliveryPin(null); setFeePreview(null);
    setSelectedAddressId(null);
    return () => { feeRequestId.current += 1; if (feeTimer.current) clearTimeout(feeTimer.current); };
  }, [campus?.id]);

  // Off-campus fee: when the pin moves we ask the backend for the nearest gate
  // (no delivery_location_id) and adopt the gate object it returns. A manually
  // chosen gate overrides that for the calc (keepGate) so its fee is used.
  const runFeeCalc = async ({ keepGate = false, sequence = feeRequestId.current } = {}) => {
    const ll = pinRef.current;
    if (!ll || ll.lat == null || ll.lng == null) { setDeliveryFee(0); setFeePreview(null); setRadiusError(null); return; }
    // delivery_location_id is attached below once a gate is pinned/kept.
    const body: CalculateDeliveryFeePayload = { delivery_type: 'off_campus', lat: ll.lat, lon: ll.lng };
    if (keepGate && gateRef.current) body.delivery_location_id = gateRef.current;
    setRadiusError(null);
    // A re-drop on the same spot answers from cache. calculate-fee makes several
    // database calls in a row, and on a cold or idle backend the first one is the
    // slow one — dragging the pin around should not re-pay that cost every time.
    const cached = readFeeCache(ll.lat, ll.lng, campus?.id);
    if (cached && !keepGate) {
      setDeliveryFee(cached.fee);
      if (cached.gateId) { gateRef.current = cached.gateId; setGateId(cached.gateId); }
      setFeePreview({ fee: cached.fee, km: cached.km, gateName: cached.gateName });
      return;
    }
    try {
      const res = await mockApi.delivery.calculateFee(body);
      if (sequence !== feeRequestId.current) return;
      const fee = res.delivery_fee ?? res.fee ?? 0;
      setDeliveryFee(fee);
      const returnedGate = res.gate || null;
      if (!keepGate && returnedGate?.id) {
        gateRef.current = returnedGate.id;
        setGateId(returnedGate.id);
      }
      const preview = { fee, km: res.distance_km ?? null, gateName: returnedGate?.name || returnedGate?.id || 'nearest gate' };
      setFeePreview(preview);
      if (!keepGate) writeFeeCache(ll.lat, ll.lng, { ...preview, gateId: returnedGate?.id ?? null }, campus?.id);
    } catch (e) {
      if (sequence !== feeRequestId.current) return;
      setDeliveryFee(0); setFeePreview(null);
      // Backend rejects pins outside the delivery area — surface its message as-is.
      if (e?.message && /outside|delivery area|radius/i.test(e.message)) { setRadiusError(e.message); return; }
      // The backend now refuses to price an off-campus fee it cannot scope to a
      // campus (it used to pick the nearest gate from every campus and quote a fee
      // against it). Leaving the fee at 0 would read as free delivery, so ask for
      // the campus instead of guessing.
      if (e?.message && /campus/i.test(e.message)) {
        setError(msg('FE_CHECKOUT_CAMPUS_NEEDED_FOR_FEE',
          'Choose your campus so we can price delivery to your location.'));
        openGate('price your delivery', 'blocking');
      }
    }
  };

  const calcOffCampusFee = (gid, ll, { keepGate = false } = {}) => {
    if (gid !== undefined && gid !== null) gateRef.current = gid;
    if (ll && ll.lat != null) pinRef.current = ll;
    if (feeTimer.current) clearTimeout(feeTimer.current);
    const sequence = ++feeRequestId.current;
    feeTimer.current = setTimeout(() => runFeeCalc({ keepGate, sequence }), 350);
  };

  const friendlyPromoError = (msg = '') => {
    if (msg.includes('Promo code has expired')) return 'This promo code has expired.';
    if (msg.includes('not yet active')) return "This code isn't active yet. Check its start date.";
    if (msg.includes('reached its usage limit')) return 'This code has been fully claimed.';
    if (msg.includes('maximum number of times')) return "You've hit the per-user limit for this code.";
    if (msg.includes('Minimum order value')) return msg;
    if (msg.includes('not valid')) return "That code isn't valid for your order.";
    return msg;
  };

  const handleValidatePromo = async () => {
    if (!promoCode) return;
    setValidatingPromo(true);
    setPromoError(null);
    try {
      const result = await mockApi.orders.validatePromo({ code: promoCode, order_subtotal: subtotal });
      setPromoResult(result);
    } catch (e) { setPromoError(friendlyPromoError(e.message)); setPromoResult(null); }
    setValidatingPromo(false);
  };

  /**
   * Confirming a free side records a cart-stage selection — that is what the
   * backend consumes at order creation (it decrements a credit and inserts the
   * ₦0 line). Sending it in the order body did nothing: nothing server-side
   * reads free_side_credit/free_side_choice (docs/WIRING_AUDIT.md §3.1).
   */
  const handleUseFreeSide = async (item: FreeSideItem) => {
    if (freeSideBusyRef.current) return;
    freeSideBusyRef.current = true; setFreeSideBusy(true);
    const key = `hg_free_side_selection:${user?.id}`;
    let intentKey;
    try {
      const payload = { free_side_item_id: item.id, replace_selection_id: freeSideSelectionId || undefined };
      const fingerprint = JSON.stringify(payload);
      let pending;
      try { pending = JSON.parse(localStore.getItem(key) || 'null'); } catch { pending = null; }
      if (!pending || pending.fingerprint !== fingerprint) { pending = { fingerprint, intent_key: crypto.randomUUID() }; localStore.setItem(key, JSON.stringify(pending)); }
      intentKey = pending.intent_key;
      await mockApi.rewards.selectFreeSide({ ...payload, intent_key: pending.intent_key });
      localStore.removeItem(key);
      await refreshFreeSides();
      setShowFreeSide(false);
      toast({ title: msg('FE_CHECKOUT_FREE_SIDE_ADDED_TITLE', '🏆 Free side added'), description: msg('FE_CHECKOUT_FREE_SIDE_ADDED_BODY', '{item} is added to this order at ₦0. The credit is used when you place the order.', { item: item.name }) });
    } catch (e) {
      const recovered = await refreshFreeSides();
      if (intentKey && recovered?.active_selections?.some(row => row.id === intentKey && row.free_side_item_id === item.id)) {
        localStore.removeItem(key); setShowFreeSide(false);
        toast({ title: msg('FE_CHECKOUT_FREE_SIDE_ADDED_TITLE', '🏆 Free side added') });
        return;
      }
      toast({ title: msg('FE_CHECKOUT_FREE_SIDE_FAILED_TITLE', 'Could not add the free side'), description: e.message, variant: 'destructive' });
    } finally { freeSideBusyRef.current = false; setFreeSideBusy(false); }
  };
  const removeFreeSide = async (selectionId) => {
    if (freeSideBusyRef.current) return;
    freeSideBusyRef.current = true; setFreeSideBusy(true);
    try { await mockApi.rewards.deselectFreeSide(selectionId); await refreshFreeSides(); }
    catch (e) { await refreshFreeSides(); toast({ title: msg('FE_CHECKOUT_FREE_SIDE_FAILED_TITLE', 'Could not add the free side'), description: e.message, variant: 'destructive' }); }
    finally { freeSideBusyRef.current = false; setFreeSideBusy(false); }
  };

  // One payload builder for both order paths. The normal Place Order and the
  // closed-kitchen popup's "Schedule my order" send the same cart; they differ
  // only by the `accept_next_available_date` flag the schedule path adds.
  // The body is an optional-field bag by design (only items + payment_method
  // are always present); CreateOrderPayload describes it.
  const buildPayload = (): CreateOrderPayload => {
    // The kitchen is closed and a window was picked earlier in the session
    // (home page / menu radar): attach it so the order is booked into that
    // window. Otherwise the backend picks the next available one.
    const scheduled = scheduledWindow;
    return {
        items: (rewardOnly ? [] : (cart?.items || [])).map((ci) => ({
          menu_item_id: ci.menu_item_id,
          quantity: ci.quantity,
          notes: ci.notes || undefined,
          selected_variations: (ci.selected_variations || []).map((v) => ({ option_id: v.option_id || v.id || v })),
          selected_addons: (ci.selected_addons || []).map((a) => ({ addon_id: a.addon_id || a.id || a, quantity: a.quantity || 1 })),
        })),
        ...(redemptionId ? { redemption_id: redemptionId } : {}),
        expected_reward_claims: quote?.reward_claims,
        payment_method: effectivePayment,
        expected_free_sides: quote?.free_sides || [],
        delivery_reward_id: deliveryRewardId,
        hp_reward_id: hpRewardId,
        expected_hp_bonus_plan: quote?.hp_bonus_plan,
        expected_food_hp_plan: quote?.food_hp_plan,
        order_source: (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('hg_order_source')) || 'website',
        delivery_type: deliveryType,
        ...(storeRelease && checkoutStore.selectedId ? { store_id: checkoutStore.selectedId } : {}),
        promo_code: promoResult?.code,
        ...(!rewardOnly && selectedMealDiscountId ? { meal_discount_id: selectedMealDiscountId } : {}),
        ...(!rewardOnly && squadSelection?.squad_id ? {
          squad_id: squadSelection.squad_id,
          ...(squadSelection.excluded_member_ids?.length ? { excluded_member_ids: squadSelection.excluded_member_ids } : {}),
          ...(squadSelection.extra_members?.length ? { extra_members: squadSelection.extra_members } : {}),
        } : {}),
        notes,
        contact_phone: confirmedContact.current || user?.phone || user?.profile?.phone || guestPhone || '',
        ...(paymentMethod === 'split' && isAuthenticated && !asGuestOrder ? { wallet_amount: walletAmount } : {}),
        ...(guestFlow
          ? {
            guest_name: guestIdentity.name,
            guest_phone: guestIdentity.phone,
            guest_email: guestIdentity.email,
          }
          : {}),
        // A saved address the guest picked: the backend re-reads its stored
        // delivery_type / delivery_location_id / coordinates and overrides
        // whatever we send alongside. Only signed-in guests can have one.
        ...(selectedAddressId && isAuthenticated && !asGuestOrder && deliveryType !== 'store_pickup' ? { delivery_address_id: selectedAddressId } : {}),
        ...(deliveryType === 'store_pickup' ? {} : deliveryType === 'on_campus'
          ? { delivery_location_id: hostelId }
          : {
            ...(gateId ? { delivery_location_id: gateId } : {}),
            ...(deliveryPin && deliveryPin.lat != null ? { delivery_location_lat: deliveryPin.lat, delivery_location_lon: deliveryPin.lng } : {}),
            delivery_address: { line1: deliveryAddress, landmark },
          }),
        ...(!rewardOnly && selectedGlobalAddonIds.length ? { addons: selectedGlobalAddonIds.map((id) => ({ addon_id: id, quantity: 1 })) } : {}),
        ...(scheduled ? { is_scheduled: true, scheduled_date: scheduled.date, ordering_window_id: scheduled.id } : scheduleRequested ? { accept_next_available_date: true } : {}),
    };
  };

  useEffect(() => {
    let active = true;
    const hasLocation = deliveryType === 'store_pickup' ? !!storePickup.option : deliveryType === 'on_campus' ? !!hostelId : deliveryType === 'off_campus' && (!!gateId || deliveryPin?.lat != null);
    if (storeRelease && !checkoutStore.selected) return;
    if (needsMealDate || !campus?.id || (!cart?.items?.length && !redemptionId) || !hasLocation || addressNeedsReselect || !rewardChoicesReady || pendingCheckout) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        // Quoting never reserves stock, claims rewards, or authorizes a payment.
        const payload = { ...buildPayload(), payment_method: 'card' as PaymentMethod };
        delete payload.wallet_amount;
        const data = await mockApi.orders.quote(payload, { signal: controller.signal });
        if (active) setQuoteState({ key: quoteKey, data });
      } catch (e) {
        if (active) setQuoteState({ key: quoteKey, error: e.message || msg('FE_CHECKOUT_QUOTE_FAILED', 'We could not verify your total. Please retry.') });
      }
    }, 300);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [quoteKey, quoteRetry, addressNeedsReselect, !!pendingCheckout, !!storePickup.option, needsMealDate]);

  const validateCheckout = () => {
    setError(null);
    // The backend is the source of truth for whether ordering is allowed —
    // never hard-block on the frontend's read of kitchen status. If the
    // kitchen is closed but the user scheduled a window, send it through; if
    // no window was picked, still attempt and surface the backend's own error.
    if (storeRelease && !checkoutStore.loading && !checkoutStore.error && !checkoutStore.stores.length) { setError(msg('STORE_NO_STORES','No stores are currently accepting this order. Please try again later.')); return false; }
    if (storeRelease && (checkoutStore.loading || checkoutStore.error || !checkoutStore.selected)) { setError(msg('STORE_SELECT_REQUIRED', 'Choose a store to fulfil your order.')); return false; }
    if (deliveryType === 'store_pickup' && !storePickup.option) { setError(msg('STORE_PICKUP_UNAVAILABLE','Store pickup is not available for this campus. Choose delivery instead.')); return false; }
    if (!deliveryType) { setError(msg('FE_CHECKOUT_CHOOSE_DELIVERY', 'Please choose delivery or store pickup')); return false; }
    if (deliveryType === 'on_campus' && !hostelId) { setError(msg('FE_CHECKOUT_SELECT_HOSTEL', 'Please select your hostel')); return false; }
    if (addressNeedsReselect) { setError(msg('FE_CHECKOUT_ADDRESS_NEEDS_RESELECT', 'Pick your delivery location again — the saved one can no longer be found.')); return false; }
    if (deliveryType === 'off_campus') {
      const hasPin = deliveryPin && deliveryPin.lat != null && deliveryPin.lng != null;
      // Block only when there is no pin and no chosen gate. A pin is enough —
      // the backend fills in the nearest gate from the coordinates.
      if (!hasPin && !gateId) { setError(msg('FE_CHECKOUT_SELECT_GATE', 'Please select your nearest gate')); return false; }
      if (radiusError) { setError(radiusError); return false; }
      if (!deliveryAddress.trim()) { setError(msg('FE_CHECKOUT_READABLE_ADDRESS', 'Enter a street, junction or clear delivery address so your rider can find you.')); return false; }
    }
    if (guestFlow) {
      if (!guestIdentity.name) { setError(msg('FE_CHECKOUT_ENTER_NAME', 'Please enter your name')); return false; }
      if (!guestIdentity.phone.match(/^(0|\+234)\d{10}$/)) { setError(msg('FE_CHECKOUT_INVALID_PHONE', 'Phone must be 11 digits (080...) or +234 + 10 digits')); return false; }
      if (!guestIdentity.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(guestIdentity.email)) { setError(msg('FE_CHECKOUT_INVALID_EMAIL', 'Please enter a valid email')); return false; }
    }
    if (effectivePayment === 'split' && isAuthenticated) {
      if (walletAmount <= 0) { setError(msg('FE_CHECKOUT_SPLIT_AMOUNT_REQUIRED', 'Enter a wallet amount for your split payment.')); return false; }
    }

    if (!quoteReady) { setError(msg('FE_CHECKOUT_QUOTE_REQUIRED', 'Verify your order total before placing your order.')); return false; }
    return true;
  };

  const handlePlaceOrder = async () => {
    if (pendingCheckout) { await recoverCheckout(); return; }
    if (!validateCheckout()) return;
    if (!confirmedContact.current) { askForContact('order'); return; }
    setPlacing(true);
    const payload = buildPayload();
    try {
      await submitOrder(payload);
    } catch (e) {
      // Read the backend's stable code — never its message text.
      const detail = e.detail || {};
      const code = detail.code || e.code;
      // The profile gate refused the order: this tab is holding a session from
      // before the split, so refresh the user and let the card take over.
      if (code === 'PROFILE_INCOMPLETE') {
        await refreshUser();
        setError(e.message);
        setPlacing(false);
        return;
      }
      if (code === 'PRICE_CHANGED') {
        const fresh = detail.quote || null;
        setQuoteState({ key: quoteKey, data: fresh });
        const shownTotal = Number(quote?.total_amount);
        const freshTotal = Number(fresh?.total_amount);
        const sameMoney = Number.isFinite(shownTotal) && Number.isFinite(freshTotal)
          && Math.abs(shownTotal - freshTotal) < 0.01;
        if (sameMoney && fresh && !priceRetried.current) {
          // Same money, different preview plan. Adopt the server's quote — its
          // reward and free-side snapshots included — and try exactly once more.
          priceRetried.current = true;
          const retryPayload = {
            ...payload,
            expected_total: freshTotal,
            expected_reward_claims: fresh.reward_claims,
            expected_free_sides: fresh.free_sides || [],
            expected_hp_bonus_plan: fresh.hp_bonus_plan,
            expected_food_hp_plan: fresh.food_hp_plan,
          };
          try { await submitOrder(retryPayload); }
          catch (retryError) { setError(retryError?.message || e.message); setPlacing(false); }
          return;
        }
        setError(e.message); setPlacing(false); return;
      }
      // "Today's orders are full" — ORDERING_WINDOW_AT_CAPACITY carries a
      // next_available_date. Offer exactly one reschedule, never a loop.
      if (code === 'ORDERING_WINDOW_AT_CAPACITY' && detail.next_available_date && !payload.accept_next_available_date) {
        setReschedule({ date: detail.next_available_date, payload });
        setPlacing(false);
        return;
      }
      // The kitchen is closed. Either a race with the status read on load, or
      // that read never came back — so answer with the same popup the status
      // would have raised, carrying the next slot the backend just told us
      // about. A red error box here left the guest with no way forward.
      if (code === 'ORDERING_WINDOW_CLOSED' || detail.error === 'ORDERING_WINDOW_CLOSED') {
        setWindowStatus((prev) => ({
          ...(prev || {}),
          is_open: false,
          reason: detail.reason || prev?.reason,
          next_available_date: detail.next_available_date ?? prev?.next_available_date ?? null,
          next_opens_at: detail.next_opens_at ?? prev?.next_opens_at ?? null,
        }));
        setShowClosedPopup(true);
        setPlacing(false);
        return;
      }
      setError(e.message);
    }
    setPlacing(false);
  };

  /**
   * "Schedule my order" from the closed-kitchen popup. Resubmits the same cart
   * with `accept_next_available_date: true` — the backend's own automatic
   * scheduling path, which finds the next bookable slot (today, if the kitchen
   * has not opened yet; otherwise the next open day) and marks the order
   * scheduled. `report` hands the confirmation back to the popup so it can show
   * the date and delivery window the order actually landed in.
   */
  const handleScheduleOrder = async () => {
    if (pendingCheckout) { await recoverCheckout(); return; }
    setScheduleRequested(true);
    setShowClosedPopup(false);
    if (!validateCheckout()) return;
    if (!confirmedContact.current) { askForContact('schedule'); return; }
    setScheduling(true);
    setError(null);
    try {
      await submitOrder({ ...buildPayload(), accept_next_available_date: true });
    } catch (e) {
      setShowClosedPopup(false);
      if (e.detail?.code === 'PRICE_CHANGED') setQuoteState({ key: quoteKey, data: e.detail.quote });
      setError(e.message || msg('FE_CHECKOUT_SCHEDULE_FAILED_BODY', "We couldn't schedule your order. Please try again."));
    }
    setScheduling(false);
  };

  // Shared submit — places the order and hands off to the confirmation screen.
  // Throws so the caller can apply its own error handling (capacity reschedule).

  const saveCheckoutAddress = async () => {
    if (savingAddress) return;
    const selectedLocation = deliveryType === 'on_campus' ? hostelId : gateId;
    const line1 = deliveryType === 'on_campus' ? hostels.find(h => h.id === hostelId)?.name : deliveryAddress.trim();
    if (!addressLabel.trim() || !addressCity.trim() || !selectedLocation || !line1 || addressNeedsReselect) {
      setAddressSaveError(msg('FE_CHECKOUT_ADDRESS_SAVE_FIELDS', 'Enter an address name and city, and select a valid delivery location.')); return;
    }
    setSavingAddress(true); setAddressSaveError('');
    try {
      const saved = await mockApi.addresses.create({ label: addressLabel.trim(), line1, city: addressCity.trim(),
        landmark: landmark.trim(), delivery_type: deliveryType, delivery_location_id: selectedLocation,
        ...(deliveryPin?.lat != null && deliveryType === 'off_campus' ? { latitude: deliveryPin.lat, longitude: deliveryPin.lng } : {}) });
      if (!saved?.id) throw new Error(msg('FE_CHECKOUT_ADDRESS_SAVE_FAILED', 'Could not save address'));
      setAddresses(current => [...current, saved]); setSelectedAddressId(saved.id); setSaveAddressOpen(false);
      toast({ title: msg('FE_CHECKOUT_ADDRESS_SAVED', 'Address saved') });
    } catch (e) { setAddressSaveError(e.message || msg('FE_CHECKOUT_ADDRESS_SAVE_FAILED', 'Could not save address')); }
    finally { setSavingAddress(false); }
  };

  const confirmContact = async () => {
    if (contactSubmitting.current) return;
    const phone = contactDraft.replace(/[\s()\-]/g, '');
    if (!/^(?:0[789]\d{9}|\+?234[789]\d{9})$/.test(phone)) {
      setContactError(msg('FE_CHECKOUT_CONTACT_INVALID', 'Enter a reachable Nigerian mobile number, for example 08012345678.')); return;
    }
    confirmedContact.current = phone;
    const action = contactAction; setContactAction(null);
    contactSubmitting.current = true;
    try { if (action === 'schedule') await handleScheduleOrder(); else await handlePlaceOrder(); }
    finally { contactSubmitting.current = false; }
  };

  const submitOrder = async (payload: CreateOrderPayload, recover = false) => {
    const submittedCart = recover ? pendingCheckout?.cart_items : cart?.items;
    if (!orderRequest.current) {
      orderRequest.current = (async () => {
        const base = { ...payload };
        delete base.accept_next_available_date;
        delete base.is_scheduled;
        delete base.delivery_window_id;
        delete base.expected_total;
        delete base.expected_free_sides;
        delete base.expected_hp_bonus_plan;
        delete base.expected_food_hp_plan;
        delete base.expected_reward_claims;
        const idempotency_key = recover ? pendingCheckout.payload.idempotency_key : await checkoutIntent({
          actor: (!isAuthenticated || asGuestOrder) ? 'guest' : (user?.id || 'guest'), campus: campus?.id,
          cartRows: (cart?.items || []).map((item) => item.id), payload: base,
          ...(attemptNonce.current ? { attempt: attemptNonce.current } : {}),
        });
        const requestPayload = recover ? pendingCheckout.payload : { ...payload, expected_total: quote.total_amount, idempotency_key };
        const checkpoint = { payload: requestPayload, cart_items: submittedCart, created_at: new Date().toISOString() };
        if (pendingKey) localStore.setItem(pendingKey, JSON.stringify(checkpoint));
        setPendingCheckout(checkpoint);
        try {
          const existing = guestFlow && readGuestOrders().find(row => row.payment_status === 'pending' && JSON.stringify(row.cart_items) === JSON.stringify(cart?.items || []));
          const result = existing
            ? { ...await mockApi.orders.get(existing.id, { claim_token: existing.claim_token }), claim_token: existing.claim_token }
            : asGuestOrder
              ? await mockApi.orders.createAsGuest(requestPayload)
              : await mockApi.orders.create(requestPayload);
          haptic('success'); // Haptic feedback on successful order creation
          return result;
        }
        catch (e) {
          haptic('error'); // Haptic feedback on order creation failure
          if ([400, 401, 403, 404, 409, 422].includes(e.status)) clearPendingCheckout();
          throw e;
        }
      })();
    }
    let result;
    try { result = await orderRequest.current; }
    finally { orderRequest.current = null; }
    const order = result?.order || result;
    if (!order?.id) throw new Error(msg('FE_CHECKOUT_CONFIRMATION_MISSING', 'We could not confirm the saved order. Recover this checkout before trying another order.'));
    if (['cancelled', 'refunded'].includes(order.status)) {
      clearPendingCheckout(true);
      if (!isAuthenticated) forgetGuestOrder(order.id);
      throw new Error('This checkout has closed. Your cart is still available; review it and try again.');
    }
    if (pendingKey) {
      try {
        const checkpoint = JSON.parse(localStore.getItem(pendingKey) || 'null');
        if (checkpoint) {
          const saved = { ...checkpoint, order_id: order.id, claim_token: order.claim_token };
          localStore.setItem(pendingKey, JSON.stringify(saved)); setPendingCheckout(saved);
        }
      } catch { /* Existing checkout recovery remains available in state. */ }
    }
    if (Array.isArray(submittedCart)) rememberPaymentCart(order, submittedCart);
    let paymentError = '';
    if (isAuthenticated) { try { await refreshUser(); } catch { /* ignore */ } }
    try { await refreshCart(); } catch { /* confirmation still resolves a successful order */ }
    
    if (guestFlow) saveGuestOrder(order, order.claim_token, submittedCart);

    if (payload.is_scheduled || payload.accept_next_available_date) { try { sessionStorage.removeItem('hg_scheduled_window'); } catch { /* ignore */ } }
    const cardPending = order?.payment_status === 'pending' && Number(order?.card_amount_used) > 0;
    if (cardPending) {
      try {
        const payment = await mockApi.orders.initializePayment(order.id, order.claim_token ? { claim_token: order.claim_token } : {});
        if (payment.payment_status !== 'paid') {
          if (!isAllowedPaymentUrl(payment.authorization_url)) throw new Error(msg('FE_ORDER_PAYMENT_INVALID_LINK', 'The payment link could not be verified. Please retry.'));
          // DON'T clear cart yet - user might navigate back from payment
          await launchPayment(payment.authorization_url, `/orders/${order.id}?payment_return=1${order.claim_token ? '&claim_token=' + encodeURIComponent(order.claim_token) : ''}`);
          return;
        }
        order.payment_status = 'paid';
      } catch (e) {
        paymentError = e.message || msg('FE_ORDER_PAYMENT_UNAVAILABLE', 'Payment is unavailable. Your order is saved; please retry here.');
        toast({ title: 'Payment not completed', description: paymentError, variant: 'destructive' });
        return;
      }
    }
    
    // Only clear cart AFTER payment is confirmed (or if no payment was needed)
    if (guestFlow && order?.payment_status === 'paid') {
      if (settleGuestCart(order)) await refreshCart();
    }
    
    if (order.payment_status === 'paid') {
      clearPendingCheckout();
      if (rewardStateKey) localStore.removeItem(rewardStateKey);
      if (await settlePaidCart(order).catch(() => false)) await refreshCart();
      play('order_placed');
    }
    setReschedule(null);
    // Get the session ID for guest orders tracking
    const sessionId = guestFlow ? sessionStorage.getItem('hg_checkout_session') : null;
    navigate(`/order-confirmation/${order?.id || 'pending'}`, {
      state: {
        startPayment: false,
        paymentError,
        claim_token: order?.claim_token,
        guest: guestFlow,
        guest_session_id: sessionId,
        is_scheduled: order?.is_scheduled,
        scheduled_for: order?.scheduled_for,
        delivery_window_start: order?.delivery_window_start,
        delivery_window_end: order?.delivery_window_end,
      },
    });
  };

  const recoverCheckout = async () => {
    if (!pendingCheckout || placing || scheduling) return;
    setPlacing(true); setError(null);
    try { await submitOrder(pendingCheckout.payload, true); }
    catch (e) { setError(e.message || msg('FE_CHECKOUT_RECOVERY_FAILED', 'Checkout recovery failed. Please retry.')); }
    setPlacing(false);
  };

  const startNewCheckout = async () => {
    if (!pendingCheckout || placing || scheduling || abandonment.current) return;
    const scope = pendingKey;
    abandonment.current = true; setAbandoning(true); setError(null);
    try {
      const result = await mockApi.orders.abandonCheckout({
        idempotency_key: pendingCheckout.payload.idempotency_key,
        guest_email: pendingCheckout.payload.guest_email, guest_phone: pendingCheckout.payload.guest_phone,
      });
      if (checkoutScope.current !== scope) return;
      if (result.state === 'paid' && result.order?.id) {
        const paid = { ...result.order, campus_id: campus.id, user_id: user?.id || null };
        if (Array.isArray(pendingCheckout.cart_items)) rememberPaymentCart(paid, pendingCheckout.cart_items);
        if (!isAuthenticated) saveGuestOrder(paid, paid.claim_token, pendingCheckout.cart_items);
        clearPendingCheckout();
        navigate(`/order-confirmation/${result.order.id}`, { state: { claim_token: result.order.claim_token, startPayment: false } });
        return;
      }
      if (result.state !== 'closed') throw new Error('Could not close the previous checkout. Please retry.');
      const oldId = result.order_id || pendingCheckout.order_id;
      if (!isAuthenticated && oldId) forgetGuestOrder(oldId);
      clearPendingCheckout(true);
      setQuoteState(null); setQuoteRetry((value) => value + 1); setReschedule(null);
      await Promise.allSettled([refreshCart(), refreshUser(), refreshFreeSides()]);
      toast({ title: 'Previous checkout closed', description: 'Review your current cart and start a new order.' });
    } catch (exception) { setError(exception.message || 'Could not close the previous checkout. Please retry.'); }
    finally { abandonment.current = false; setAbandoning(false); }
  };

  // Confirm the "schedule for the next available day" offer — one extra attempt only.
  const handleAcceptReschedule = async () => {
    if (!reschedule) return;
    // Retain the accepted schedule across a lost response and a normal retry.
    setScheduleRequested(true);
    setError(null);
    setPlacing(true);
    try {
      await submitOrder({ ...reschedule.payload, accept_next_available_date: true });
    } catch (e) {
      setReschedule(null);
      if (e.detail?.code === 'PRICE_CHANGED') setQuoteState({ key: quoteKey, data: e.detail.quote });
      setError(e.message || msg('FE_CHECKOUT_SCHEDULE_FAILED_BODY', "We couldn't schedule your order. Please try again."));
    }
    setPlacing(false);
  };

  if (loading) return <CheckoutSkeleton />;

  return (
    <div className="space-y-4 animate-fade-in pb-24 max-w-2xl mx-auto">
      <button onClick={() => navigate('/cart')} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors">
        <ChevronLeft className="w-4 h-4" /> Back to cart
      </button>
      <div>
        <span className="hg-eyebrow">Almost there</span>
        <HeroCarousel placement="checkout" />
      <StorefrontSlider sectionType="promo" variant="poster" placement="checkout" headline={msg('FE_STOREFRONT_PROMOTIONS', 'From the grill')} />

      <h1 className="font-heading font-bold text-xl text-foreground mt-0.5">Checkout</h1>
      {!rewardOnly && <CheckoutDeliveryGroups plan={dayPlan} disabled={placing || !!pendingCheckout} onSelect={value => { setDeliveryGroup(value); setScheduledWindow(null); setScheduleRequested(false); setShowClosedPopup(false); try { sessionStorage.removeItem('hg_scheduled_window'); } catch { /* optional */ } }} />}

        <p className="text-sm text-muted-foreground mt-1">One step to the table.</p>
      </div>

      {pendingCheckout && <section role="alert" className="rounded-2xl border border-primary/40 bg-primary/5 p-4 space-y-2">
        <h2 className="font-bold">{msg('FE_CHECKOUT_RECOVER_TITLE', 'Recover your previous checkout')}</h2>
        <p className="text-sm text-muted-foreground">{msg('FE_CHECKOUT_RECOVER_HELP', 'Your previous checkout did not return confirmation. You can resume that payment, or close the unpaid checkout and use your current cart for a new order.')}</p>
        <button disabled={placing || scheduling || abandoning} onClick={recoverCheckout} className="rounded-full bg-gradient-cta text-white font-bold px-4 py-2 disabled:opacity-50">{msg('FE_CHECKOUT_RECOVER_ACTION', 'Recover checkout')}</button>
        <button type="button" disabled={placing || scheduling || abandoning} onClick={startNewCheckout} className="ml-2 rounded-full border border-border px-4 py-2 font-semibold disabled:opacity-50">{abandoning ? 'Closing previous checkout…' : 'Start a new checkout'}</button>
      </section>}
      {isAuthenticated && <section className="rounded-2xl border border-primary/15 bg-card p-4 space-y-3" aria-label={msg('FE_CHECKOUT_REWARDS_TITLE', 'Available rewards')}>
        <div className="flex items-center gap-2"><Gift className="h-4 w-4 text-primary" aria-hidden="true" /><h2 className="font-bold">Your checkout perks</h2></div>
        <p className="text-xs text-muted-foreground">Tap a box to check your rewards and choose what to use.</p>
        <div className={`grid gap-2 ${!rewardOnly && freeSidesReleased ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {!rewardOnly && freeSidesReleased && <button type="button" aria-haspopup="dialog" onClick={() => !freeSideLoading && freeSideCredits.count > 0 && freeSideSelections.length <= 1 && !freeSideLoadError ? setShowFreeSide(true) : setRewardPanel('free')}
            className="relative flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-amber-300/60 bg-amber-50 p-3 text-left text-amber-950 transition hover:border-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-amber-950/30 dark:text-amber-100">
            <Gift className="h-5 w-5 text-amber-700 dark:text-amber-300" aria-hidden="true" /><span className="text-xs font-bold sm:text-sm">Free sides</span>
            <span className="text-[11px] leading-relaxed">{freeSideLoading ? 'Checking…' : freeSideLoadError ? 'Retry loading' : freeSideSelections.length ? `${freeSideSelections.length} added ✓` : `${freeSideCredits.count} credits`}</span>
            <span className="flex items-center gap-1 text-[10px] font-semibold">View sides <ArrowUpRight className="h-3 w-3" aria-hidden="true" /></span>
          </button>}
          <button type="button" aria-haspopup="dialog" onClick={() => setRewardPanel('rewards')}
            className="flex min-w-0 flex-col items-start gap-2 rounded-2xl border border-orange-300/60 bg-orange-50 p-3 text-left text-orange-950 transition hover:border-orange-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:bg-orange-950/30 dark:text-orange-100">
            <Flame className="h-5 w-5 text-orange-700 dark:text-orange-300" aria-hidden="true" /><span className="text-xs font-bold sm:text-sm">Rewards</span>
            <span className="text-[11px] leading-relaxed">{hpRewardId !== 'none' || deliveryRewardId !== 'none' ? `${Number(hpRewardId !== 'none') + Number(deliveryRewardId !== 'none')} selected ✓` : rewardOptionsError ? 'Retry loading' : !rewardOptionsReady ? 'Checking…' : `${rewardOptions.hp.length + rewardOptions.delivery.length} available`}</span>
            <span className="text-[10px] leading-relaxed">Delivery savings & extra food HP</span>
            <span className="flex items-center gap-1 text-[10px] font-semibold">View rewards <ArrowUpRight className="h-3 w-3" aria-hidden="true" /></span>
          </button>
        </div>
      </section>}
      <Dialog open={!!rewardPanel} onOpenChange={open => { if (!open) setRewardPanel(null); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto bg-card">
          <DialogHeader className=""><DialogTitle>{rewardPanel === 'free' ? 'Your free side credits' : 'Your checkout rewards'}</DialogTitle>
            <DialogDescription>{rewardPanel === 'free' ? 'One credit adds one eligible side to your order at ₦0. Delivery is still payable.' : 'Choose delivery savings and food HP bonuses here, or save them for another order.'}</DialogDescription>
          </DialogHeader>
          {rewardPanel === 'free' ? <div className="space-y-3 text-sm">
            {freeSideLoading ? <p role="status">Checking your free side credits…</p> : freeSideLoadError ? <div role="alert">{freeSideLoadError}<button type="button" onClick={refreshFreeSides} className="ml-2 font-semibold text-primary underline">Retry</button></div>
              : <p>{freeSideSelections.length ? 'Your free sides are already added to this checkout. You can remove them below the reward boxes.' : freeSideCredits.count ? `You have ${freeSideCredits.count} free side credits.` : 'No free side credits yet. Earn them through rewards and challenges, then come back here to choose your side.'}</p>}
            {!freeSideLoading && !freeSideLoadError && freeSideCredits.count > 0 && freeSideSelections.length <= 1 && <button type="button" onClick={() => { setRewardPanel(null); setShowFreeSide(true); }} className="rounded-xl bg-primary px-4 py-2 font-bold text-primary-foreground">Choose a free side</button>}
          </div> : <div className="space-y-3">
            {rewardOptionsError ? <div role="alert" className="rounded-xl bg-muted p-3 text-sm">{rewardOptionsError} <button type="button" onClick={() => setRewardOptionsRetry(value => value + 1)} className="font-bold text-primary underline">Retry rewards</button></div>
              : !rewardOptionsReady ? <p role="status" className="rounded-xl bg-muted p-3 text-sm">Checking your rewards…</p>
              : rewardOptions.delivery.length + rewardOptions.hp.length === 0 && <p className="rounded-xl bg-muted p-3 text-sm">No available rewards yet. You can continue checkout and use future rewards on another order.</p>}
            {!quote && <p className="text-xs text-muted-foreground">Choose a reward now. We’ll apply it automatically when you choose your delivery location and show the exact saving with your total.</p>}
            <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
              <p className="text-sm font-bold">Delivery savings</p>
              <p className="text-xs text-muted-foreground">Reduces the money you pay for delivery. A percentage reward recalculates automatically when you change location, subject to its limit.</p>
        <label className="block text-sm font-semibold">{msg('FE_CHECKOUT_DELIVERY_REWARD', 'Delivery reward')}
          <select aria-label={msg('FE_CHECKOUT_DELIVERY_REWARD', 'Delivery reward')} disabled={!!pendingCheckout || placing || scheduling || !rewardChoicesReady} value={deliveryRewardId} onChange={e => chooseReward('delivery', e.target.value)} className="mt-1 w-full rounded-xl border border-border bg-background p-3 font-normal">
            <option value="none">{msg('FE_CHECKOUT_REWARD_SAVE', 'Save rewards for later')}</option>
            {deliveryRewardId !== 'none' && !rewardOptions.delivery.some(r => r.id === deliveryRewardId) && <option disabled value={deliveryRewardId}>{msg('FE_CHECKOUT_REWARD_REVIEW', 'Review your selected reward')}</option>}
            {rewardOptions.delivery.map(r => <option key={r.id} value={r.id} disabled={!rewardOptionsReady}>{deliveryRewardLabel(r)}</option>)}
          </select>
        </label>
            </div>
            <div className="space-y-2 rounded-xl border border-orange-200 bg-orange-50/50 p-3 dark:border-orange-900 dark:bg-orange-950/20">
              <p className="text-sm font-bold">Food HP bonuses</p>
              <p className="text-xs text-muted-foreground">Multiplies the Holy Points earned from eligible food when this order is delivered. A 2× reward gives double food HP; it does not reduce the amount you pay.</p>
        <label className="block text-sm font-semibold">{msg('FE_CHECKOUT_HP_REWARD', 'Food HP reward')}
          <select aria-label={msg('FE_CHECKOUT_HP_REWARD', 'Food HP reward')} disabled={!!pendingCheckout || placing || scheduling || !rewardChoicesReady} value={hpRewardId} onChange={e => chooseReward('hp', e.target.value)} className="mt-1 w-full rounded-xl border border-border bg-background p-3 font-normal">
            <option value="none">{msg('FE_CHECKOUT_REWARD_SAVE', 'Save rewards for later')}</option>
            {hpRewardId !== 'none' && !rewardOptions.hp.some(r => r.id === hpRewardId) && <option disabled value={hpRewardId}>{msg('FE_CHECKOUT_REWARD_REVIEW', 'Review your selected reward')}</option>}
            {rewardOptions.hp.map(r => <option key={r.id} value={r.id} disabled={!rewardOptionsReady}>{r.name} · {r.multiplier}× HP</option>)}
          </select>
        </label>
            </div>
          </div>}
          <button type="button" onClick={() => setRewardPanel(null)} className="rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground">Done</button>
        </DialogContent>
      </Dialog>
      {scheduleRequested && <p className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-sm">{msg('FE_CHECKOUT_YOUR_ORDER_WILL_BE_SCHEDULED_FOR_THE_NEXT_AVAILA', "Your order will be scheduled for the next available opening. Wallet payment is charged when you place the order.")}</p>}

      {!isAuthenticated && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-primary/10 border border-primary/30">
          <User className="w-4 h-4 text-primary shrink-0" />
          <div className="text-xs text-primary">{msg('FE_CHECKOUT_GUEST_PAY_NOTE', 'Guest checkout, pay by bank transfer or card.')} <button onClick={() => navigate('/login')} className="font-bold underline">{msg('FE_CHECKOUT_SIGN_IN', 'Sign in')}</button> {msg('FE_CHECKOUT_GUEST_PAY_SIGN_IN_TAIL', 'to use wallet and earn HP.')}</div>
        </div>
      )}

      {isAuthenticated && (
        <>
          {!rewardOnly && freeSidesReleased && freeSideLoadError && <div role="alert" className="text-sm text-destructive">{freeSideLoadError} <button onClick={refreshFreeSides} className="underline">{msg('FE_FREE_SIDES_RETRY', 'Retry')}</button></div>}
          {!rewardOnly && freeSidesReleased && freeSideSelections.map(selection => <div key={selection.id} className="flex justify-between items-center rounded-xl border border-border p-3 text-sm">
            <span>{selection.free_side_items?.name || msg('FE_FREE_SIDE_UNAVAILABLE', 'Unavailable free side')}</span>
            <button disabled={freeSideBusy} onClick={() => removeFreeSide(selection.id)} className="font-semibold text-destructive">{msg('FE_FREE_SIDE_REMOVE', 'Remove free side')}</button>
          </div>)}
          {!rewardOnly && <SquadOrderButton itemCount={squadItemCount} value={squadSelection} onChange={setSquadSelection} />}
        </>
      )}

      {isFeatureEnabled('scheduled_orders') && !pendingCheckout && <div className="rounded-xl border border-border p-4">
        <button type="button" onClick={() => setShowSchedulePicker(v => !v)} className="text-sm font-bold text-primary">{msg('FE_SCHEDULE_TITLE', 'Choose your delivery date')}</button>
        {(showSchedulePicker || needsMealDate) && <div className="mt-4"><ScheduleOrderPanel allowedWeekdays={rewardOnly ? undefined : dayPlan.days} showBack={false} onConfirm={window => { setScheduledWindow(window); setScheduleRequested(false); setShowClosedPopup(false); setShowSchedulePicker(false); }} /></div>}
      </div>}
      {scheduledWindow && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-accent/20 border border-accent/40">
          <Clock className="w-4 h-4 text-accent-foreground shrink-0" />
          <div className="text-xs text-foreground flex-1">
            Scheduled for <span className="font-bold">{scheduledWindow.date}</span>
            {scheduledWindow.starts_at ? ` · ${new Date(scheduledWindow.starts_at).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
          </div>
          <button onClick={() => { setScheduledWindow(null); try { sessionStorage.removeItem('hg_scheduled_window'); } catch { /* ignore */ } }} className="text-xs font-bold text-muted-foreground underline">Clear</button>
        </div>
      )}

      {/* Guest details. Signed-in customers who chose the guest path see this
          too, prefilled from their account: a guest order still needs a name,
          a phone and an email the receipt can go to. */}
      {guestFlow && (
        <div className="hg-card space-y-2" aria-labelledby="checkout-guest-details">
          <h3 id="checkout-guest-details" className="hg-section-title flex items-center gap-2">
            <User className="w-4 h-4 text-primary" />
            {asGuestOrder ? msg('FE_CHECKOUT_GUEST_DETAILS_ON_ACCOUNT', 'Your details for this guest order') : msg('FE_CHECKOUT_GUEST_DETAILS', 'Your Details')}
          </h3>
          {asGuestOrder && (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {msg('FE_CHECKOUT_GUEST_DETAILS_PREFILLED', 'Filled in from your account. Change anything that is different for this order.')}
            </p>
          )}
          <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder={msg('FE_CHECKOUT_GUEST_NAME', 'Full name')} autoComplete="name" className="w-full p-3 rounded-xl border border-border text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all" />
          <input value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="08012345678" autoComplete="tel" inputMode="tel" className="w-full p-3 rounded-xl border border-border text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all" />
          <input value={guestEmail} onChange={(e) => setGuestEmail(e.target.value)} placeholder={msg('FE_CHECKOUT_GUEST_EMAIL', 'Email (for order confirmation)')} autoComplete="email" inputMode="email" className="w-full p-3 rounded-xl border border-border text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all" />
        </div>
      )}

      {/* Saved addresses */}
      {isAuthenticated && (
        <div className="hg-card">
          <div className="flex items-center justify-between mb-3">
            <h3 className="hg-section-title flex items-center gap-2"><MapPin className="w-4 h-4 text-primary" /> Saved Addresses</h3>
            <Link to="/addresses" className="flex items-center gap-1 text-xs font-bold text-primary hover:underline">
              <Plus className="w-3 h-3" /> Edit
            </Link>
          </div>
          {addressNeedsReselect && (
            <div className="flex items-start gap-2 p-3 mb-3 rounded-xl bg-warn/10 border border-warn/40/30 animate-fade-in">
              <AlertTriangle className="w-4 h-4 text-warn shrink-0 mt-0.5" />
              <div className="flex-1 text-xs text-warn dark:text-accent">
                <span className="font-semibold">{addressNeedsReselect.label || 'That saved address'}</span> points at a hostel or gate we can no longer find, so it can't be priced. Pick the location again below, or edit the address.
              </div>
              <button type="button" onClick={() => setAddressNeedsReselect(null)} className="text-warn dark:text-accent text-xs font-bold">Dismiss</button>
            </div>
          )}
          {addresses.length > 0 ? (
            <div className="space-y-2">
              {addresses.map((addr) => (
                <button
                  key={addr.id}
                  onClick={() => {
                    // Replay what was saved. `user_addresses` holds exactly two
                    // columns for this: `delivery_type` ('on_campus' | 'off_campus')
                    // and `delivery_location_id` — a hostel id for on_campus, a
                    // gate id for off_campus, the same meaning
                    // `orders.delivery_location_id` has. create_order re-reads both
                    // from the saved address when the order carries
                    // `delivery_address_id`, so we send that id too.
                    //
                    // Rows saved before these were written have neither. Those fall
                    // back exactly as before: coordinates for off-campus, a hostel
                    // name match for on-campus.
                    const type = addr.delivery_type
                      || ((addr.latitude ?? addr.lat) != null ? 'off_campus' : 'on_campus');
                    if (type) setDeliveryType(type);
                    setAddressNeedsReselect(null);
                    setDeliveryAddress(addr.line1 || addr.description || addr.address || '');
                    setLandmark(addr.landmark || '');
                    if (type === 'on_campus') {
                      const ref = addr.delivery_location_id || '';
                      const hostelName = (addr.hostel || (addr.line1 || '').split(',')[0] || '').trim();
                      const hid = ref
                        || (hostelName ? (hostels.find((h) => h.name === hostelName)?.id ?? null) : null);
                      if (hid) { setHostelId(hid); calcOnCampusFee(hid); }
                      // A saved hostel we can no longer resolve must be re-picked,
                      // not silently charged ₦0 delivery.
                      if (!hid) { setAddressNeedsReselect(addr); return; }
                    }
                    if (type === 'off_campus') {
                      setGateId(addr.delivery_location_id || null);
                      const lat = addr.latitude ?? addr.lat;
                      const lng = addr.longitude ?? addr.lng;
                      const savedPin = (lat != null && lng != null) ? { lat: Number(lat), lng: Number(lng) } : null;
                      if (savedPin) { setDeliveryPin(savedPin); setDeliveryAddress(addr.line1 || addr.description || addr.address || ''); }
                      else {
                        // A row saved without coordinates must not inherit the
                        // previous pin — that would price this address against
                        // wherever the guest dropped the last one.
                        pinRef.current = null; setDeliveryPin(null); setFeePreview(null);
                      }
                      // The stored pin is a saved coordinate, NOT the guest's
                      // current position — nothing reads the phone's location
                      // here. The backend takes the pin, resolves the nearest
                      // gate to it and prices the fee from that, which is why
                      // the fee is correct wherever the guest is standing now.
                      calcOffCampusFee(addr.delivery_location_id || null, savedPin, { keepGate: !!addr.delivery_location_id });
                    }
                    // Remember which row this was so the order can send
                    // `delivery_address_id` and let the backend re-read the saved
                    // values rather than trusting what we replayed client-side.
                    setSelectedAddressId(addr.id);
                  }}
                  className="w-full flex items-center gap-2 p-3 rounded-xl border border-border text-left hover:border-primary transition-colors bg-card"
                >
                  <MapPin className="w-4 h-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-foreground truncate">{addr.label || addr.name || 'Saved address'}</div>
                    <div className="text-xs text-muted-foreground truncate">{addr.description || addr.address || addr.line1 || ''}</div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <Link to="/addresses" className="text-xs text-primary font-semibold hover:underline">+ Add a saved address</Link>
          )}
        </div>
      )}

      {/* Delivery location */}
      <div className="hg-card">
        <h3 className="hg-section-title mb-3 flex items-center gap-2"><MapPin className="w-4 h-4 text-primary" /> Delivery Location</h3>
        {referenceLoading && <p role="status" className="text-xs text-muted-foreground mb-3">Loading delivery choices…</p>}
        {referenceError && <div role="status" className="rounded-xl border border-border p-3 mb-3 text-sm"><p>{referenceError}</p><button onClick={() => setReferenceRetry(value => value + 1)} className="font-bold text-primary underline mt-2">Retry delivery choices</button></div>}
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => { setSelectedAddressId(null); setDeliveryType('on_campus'); setHostelId(null); setGateId(null); setDeliveryFee(0); setDeliveryPin(null); setDeliveryAddress(''); setLandmark(''); setFeePreview(null); }} className={`p-3 rounded-xl border text-center transition-all ${deliveryType === 'on_campus' ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/30'}`}>
            <div className="text-xl mb-0.5">🏫</div><div className="text-xs font-semibold text-foreground">On Campus</div>
          </button>
          <button onClick={() => { setSelectedAddressId(null); setDeliveryType('off_campus'); setHostelId(null); setGateId(null); setDeliveryFee(0); setDeliveryAddress(''); setLandmark(''); }} className={`p-3 rounded-xl border text-center transition-all ${deliveryType === 'off_campus' ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/30'}`}>
            <div className="text-xl mb-0.5">🏠</div><div className="text-xs font-semibold text-foreground">Off Campus</div>
          </button>
        </div>

        {storeRelease && deliveryType && !pendingCheckout && <div className="mt-4 rounded-2xl border border-border bg-secondary/30 p-4 space-y-3"><label className="block text-sm font-bold">{msg('FE_CHECKOUT_STORE', 'Fulfilling store')}<select aria-label={msg('FE_CHECKOUT_STORE', 'Fulfilling store')} className="mt-2 w-full min-h-12 rounded-xl border border-border bg-background px-3 text-sm" value={checkoutStore.selectedId} disabled={checkoutStore.loading || placing} onChange={event=>checkoutStore.choose(event.target.value)}><option value="">{msg('STORE_SELECT_REQUIRED','Choose a store to fulfil your order.')}</option>{checkoutStore.stores.map(store=><option key={store.id} value={store.id}>{store.name}</option>)}</select></label>{checkoutStore.loading && <p role="status" className="text-xs">{msg('FE_CHECKOUT_STORES_LOADING','Finding available stores…')}</p>}{checkoutStore.error && <div role="alert" className="text-sm"><p>{checkoutStore.error}</p><button type="button" className="min-h-10 font-bold underline" onClick={checkoutStore.retry}>{msg('FE_PLATFORM_RETRY','Retry')}</button></div>}{!checkoutStore.loading && !checkoutStore.error && !checkoutStore.stores.length && <p role="status" className="text-sm">{msg('STORE_NO_STORES','No stores are currently accepting this order. Please try again later.')}</p>}{checkoutStore.selected && <div className="text-sm"><p className="whitespace-pre-wrap">{checkoutStore.selected.address}</p><p className="mt-2 text-xs text-muted-foreground">{msg('FE_CHECKOUT_STORE_SHARED','Menu, prices and ordering windows are shared across this campus.')}</p></div>}</div>}
        {storePickup.error && <p role="alert" className="mt-3 text-sm">{msg('FE_STORE_PICKUP_LOCATION_FAILED','The pickup point could not be loaded. Retry to choose store pickup.')} <button type="button" className="font-bold underline" onClick={storePickup.retry}>{msg('FE_PLATFORM_RETRY','Retry')}</button></p>}
        {storePickup.option && <button type="button" aria-pressed={deliveryType==='store_pickup'} onClick={()=>{setSelectedAddressId(null);setAddressNeedsReselect(null);setDeliveryType('store_pickup');setHostelId(null);setGateId(null);setDeliveryPin(null);setDeliveryFee(0);setDeliveryAddress('');setLandmark('');setFeePreview(null);}} className={`w-full mt-3 p-3 rounded-xl border text-left ${deliveryType==='store_pickup'?'border-primary bg-primary/10':'border-border'}`}><strong className="text-sm">{msg('FE_STORE_PICKUP','Store pickup')}</strong><p className="text-xs text-muted-foreground mt-1">{msg('FE_STORE_PICKUP_ZERO_FEE','Collect at our store · ₦0 delivery fee')}</p></button>}
        {deliveryType==='store_pickup' && storePickup.option && !storePickup.option.requires_store_selection && <div className="mt-3 rounded-xl bg-secondary p-3 text-sm space-y-2"><strong>{storePickup.option.name}</strong><p>{storePickup.option.address}</p>{storePickup.option.instructions&&<p>{storePickup.option.instructions}</p>}<a target="_blank" rel="noopener noreferrer" className="font-bold text-primary underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(storePickup.option.address)}`}>{msg('FE_STORE_PICKUP_MAP','View pickup location on Maps')}</a></div>}

        {deliveryType === 'on_campus' && (
          <div className="mt-3 animate-fade-in">
            <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Select Hostel</label>
            <div className="grid grid-cols-2 gap-2 mt-1.5">
              {hostels.map((h) => (
                <button key={h.id} onClick={() => { setSelectedAddressId(null); setHostelId(h.id); calcOnCampusFee(h.id); }} className={`p-2.5 rounded-xl border text-xs font-semibold transition-all ${hostelId === h.id ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:border-primary/30'}`}>
                  {h.name}
                  <div className="text-[10px] font-normal text-muted-foreground">{formatNaira(h.delivery_fee)}</div>
                </button>
              ))}
              {hostels.length === 0 && !referenceLoading && <p className="text-xs text-muted-foreground col-span-2">No hostels are available for this campus.</p>}
            </div>
          </div>
        )}

        {deliveryType === 'off_campus' && (
          <div className="mt-3 animate-fade-in space-y-3">
            <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Home delivery or gate pickup</label>
            <p className="text-xs text-muted-foreground">Drop a map pin for home delivery. Without a pin, choose a gate and meet your rider there.</p>
            {gatePickup && <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
              <p className="font-bold">Gate pickup · {pickupGate?.name || 'Selected gate'}</p>
              <p className="mt-1">Meet your rider at this gate. This is not delivery to your home or lodge. For home delivery, add your location pin on the map.</p>
            </div>}
            {!gatePickup && deliveryPin && <div className="rounded-xl bg-primary/5 p-3 text-sm">
              <p>Home delivery to your selected pin. Enter the exact address below so your rider can find you.</p>
              {pickupGate && <button type="button" onClick={() => {
                feeRequestId.current += 1; if (feeTimer.current) clearTimeout(feeTimer.current);
                pinRef.current = null; setDeliveryPin(null); setSelectedAddressId(null); setFeePreview(null); setRadiusError(null);
                setDeliveryAddress(`Pickup at ${pickupGate.name}`); setLandmark(''); setDeliveryFee(Number(pickupGate.base_fee) || 0);
              }} className="mt-2 font-bold text-primary underline">Use gate pickup instead</button>}
            </div>}
            <DeliveryLocationMap
              savedAddressId={selectedAddressId}
              gates={gates}
              center={campus?.lat != null && campus?.lon != null ? [Number(campus.lat), Number(campus.lon)] : null}
              pin={deliveryPin}
              onPinChange={(ll) => { setSelectedAddressId(null); setDeliveryPin(ll); calcOffCampusFee(gateId, ll); }}
              selectedGateId={gateId}
              onGateSelect={selectCheckoutGate}
              feePreview={feePreview}
            />

            {radiusError && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-destructive/10 border border-destructive/30 animate-fade-in">
                <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
                <div className="text-xs text-destructive">{radiusError}</div>
              </div>
            )}

            <div>
              <button type="button" onClick={() => setShowGateSelector((v) => !v)} className="flex items-center gap-2 text-xs font-semibold text-primary">
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showGateSelector ? 'rotate-180' : ''}`} />
                {showGateSelector ? (deliveryPin ? 'Hide gate options' : 'Hide gate pickup options') : (deliveryPin ? 'Choose nearest gate' : 'Prefer gate pickup? Choose a gate')}
              </button>
              {showGateSelector && (
                <div className="grid grid-cols-2 gap-2 mt-1.5 animate-fade-in">
                  {gates.map((g) => (
                    <button key={g.id} onClick={() => selectCheckoutGate(g)} className={`p-2.5 rounded-xl border text-xs font-semibold transition-all ${gateId === g.id ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:border-primary/30'}`}>
                      {g.name}
                      <div className="text-[10px] font-normal text-muted-foreground">{formatNaira(g.base_fee)}</div>
                    </button>
                  ))}
                  {gates.length === 0 && !referenceLoading && <p className="text-xs text-muted-foreground col-span-2">No gates are available for this campus. Use your delivery pin and address, or contact support if pricing is unavailable.</p>}
                </div>
              )}
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{gatePickup ? 'Gate pickup instructions' : 'Exact address / description'}</label>
              <input value={deliveryAddress} onChange={(e) => { setSelectedAddressId(null); setDeliveryAddress(e.target.value); }} placeholder={gatePickup ? 'e.g. Meet at the gate entrance' : 'e.g. Behind the market, near the blue gate'} className="w-full mt-1.5 p-3 rounded-xl border border-border text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all" />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Landmark (optional)</label>
              <input value={landmark} onChange={(e) => { setSelectedAddressId(null); setLandmark(e.target.value); }} placeholder="e.g. Behind the market" className="w-full mt-1.5 p-3 rounded-xl border border-border text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all" />
            </div>
          </div>
        )}
        {isAuthenticated && deliveryType && <div className="mt-3 border-t border-border pt-3 space-y-2">
          <button type="button" onClick={() => setSaveAddressOpen(value => !value)} className="text-sm font-bold text-primary">{msg('FE_CHECKOUT_SAVE_ADDRESS', 'Save this address')}</button>
          {saveAddressOpen && <div className="space-y-2">
            <p className="text-xs text-muted-foreground">{msg('FE_CHECKOUT_ADDRESS_SAVE_HINT', 'Save the address, landmark, gate and map pin for your next checkout.')}</p>
            <input aria-label={msg('FE_CHECKOUT_ADDRESS_LABEL', 'Address name')} value={addressLabel} onChange={e => setAddressLabel(e.target.value)} className="w-full p-3 rounded-xl border border-border text-sm" placeholder={msg('FE_CHECKOUT_ADDRESS_LABEL', 'Address name')} />
            <input aria-label={msg('FE_CHECKOUT_ADDRESS_CITY', 'City / town')} value={addressCity} onChange={e => setAddressCity(e.target.value)} className="w-full p-3 rounded-xl border border-border text-sm" placeholder={msg('FE_CHECKOUT_ADDRESS_CITY', 'City / town')} />
            {addressSaveError && <p role="alert" className="text-sm text-destructive">{addressSaveError}</p>}
            <button type="button" disabled={savingAddress} onClick={saveCheckoutAddress} className="px-4 py-2 rounded-full bg-primary text-white text-sm font-bold disabled:opacity-50">{msg('FE_CHECKOUT_SAVE_ADDRESS', 'Save this address')}</button>
          </div>}
        </div>}
      </div>

      {/* Payment method */}
      <div className="hg-card">
        <h3 className="hg-section-title mb-2 flex items-center gap-2"><CreditCard className="w-4 h-4 text-primary" /> Payment Method</h3>
        <div className="space-y-2">
          {[
            { id: 'wallet' as PaymentMethod, label: 'Wallet', icon: Wallet, desc: wallet ? `Balance: ${formatNaira(wallet.balance)}` : '', authOnly: true },
            { id: 'card' as PaymentMethod, label: 'Pay with your bank', icon: CreditCard, desc: 'Card, transfer, USSD or local bank on Paystack' },
            // The non-wallet half goes through Paystack, where a customer can pay
            // by transfer, card or USSD. Saying "card" made it read as the only
            // option, and implied you needed one to split.
            { id: 'split' as PaymentMethod, label: msg('FE_CHECKOUT_SPLIT_LABEL', 'Split (Wallet + Bank)'), icon: Split, desc: msg('FE_CHECKOUT_SPLIT_DESC', 'Pay part with wallet, the rest by bank transfer'), authOnly: true },
          ].filter((pm) => !pm.authOnly || isAuthenticated).map((pm) => {
            const Icon = pm.icon;
            return (
              <button key={pm.id} onClick={() => setPaymentMethod(pm.id)} className={`w-full flex items-center gap-3 p-3 rounded-xl border transition-all ${effectivePayment === pm.id ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/30'}`}>
                <Icon className="w-5 h-5 text-muted-foreground" />
                <div className="flex-1 text-left"><div className="text-sm font-semibold text-foreground">{pm.label}</div>{pm.desc && <div className="text-xs text-muted-foreground">{pm.desc}</div>}</div>
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${effectivePayment === pm.id ? 'border-primary bg-primary' : 'border-border'}`}>{effectivePayment === pm.id && <Check className="w-3 h-3 text-white" />}</div>
              </button>
            );
          })}
        </div>
        {effectivePayment === 'split' && (
          <div className="mt-3 animate-slide-up">
            <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Wallet Amount (max {formatNaira(Math.min(wallet?.balance || 0, total))})</label>
            <input type="number" value={walletAmount} onChange={(e) => setWalletAmount(Math.min(wallet?.balance || 0, total, Math.max(0, parseInt(e.target.value) || 0)))} max={Math.min(wallet?.balance || 0, total)} className="w-full mt-1.5 p-3 rounded-xl border border-border text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all" />
            <p className="text-xs text-muted-foreground mt-1">{msg('FE_CHECKOUT_SPLIT_REMAINDER', 'Bank portion: {amount}', { amount: formatNaira(Math.max(0, total - walletAmount)) })}</p>
          </div>
        )}
        {effectivePayment === 'wallet' && wallet && wallet.balance < total && (
          <div className="mt-3 flex items-center gap-2 p-3 rounded-xl bg-destructive/10 border border-destructive/30">
            <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
            <div className="flex-1 text-xs text-destructive">Insufficient balance. Need {formatNaira(total - wallet.balance)} more.</div>
            <button onClick={() => navigate('/wallet')} className="text-xs font-bold text-destructive underline">Fund</button>
          </div>
        )}
      </div>

      {/* Notes */}
      <div className="hg-card">
        <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Order Notes</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Call before delivery, extra packaging, etc." className="w-full mt-1.5 p-3 rounded-xl border border-border text-sm resize-none focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all" rows={2} />
      </div>

      {/* Global add-ons — the single, admin-managed add-on system */}
      {!rewardOnly && globalAddons.length > 0 && (
        <div className="hg-card">
          <h3 className="hg-section-title mb-2 flex items-center gap-2"><Plus className="w-4 h-4 text-primary" /> Add extras to your order</h3>
          <div className="space-y-2">
            {globalAddons.filter((a) => a.is_available !== false).map((a) => {
              const on = selectedGlobalAddonIds.includes(a.id);
              return (
                <button key={a.id} onClick={() => setSelectedGlobalAddonIds((ids) => (on ? ids.filter((x) => x !== a.id) : [...ids, a.id]))} className={`w-full flex items-center justify-between p-2.5 rounded-xl border transition-all ${on ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/30'}`}>
                  <span className="text-sm font-medium text-foreground">{a.name}</span>
                  <span className="text-xs font-bold text-muted-foreground">+{formatNaira(a.price)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Promo code — moved from the cart page so all order adjustments live here */}
      <div className="hg-card">
        <h3 className="hg-section-title mb-2 flex items-center gap-2"><Tag className="w-4 h-4 text-primary" /> Promo Code</h3>
        {!isAuthenticated && <p className="mb-2 text-xs text-muted-foreground"><Link to="/login" state={{ from: '/checkout' }} className="font-semibold text-primary underline">{msg('FE_PROMO_SIGN_IN', 'Sign in to use promo codes')}</Link></p>}
        <div className="flex gap-2">
          <input type="text" disabled={!isAuthenticated} value={promoCode} onChange={(e) => { setPromoCode(e.target.value.toUpperCase()); setPromoResult(null); setPromoError(null); }} placeholder="Try SAVE10 or WELCOME50" className="flex-1 p-3 rounded-xl border border-border text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all" />
          <button onClick={handleValidatePromo} disabled={!isAuthenticated || !promoCode || validatingPromo} className="px-4 rounded-xl bg-brand-brown text-white text-xs font-bold disabled:opacity-40 hover:opacity-90 transition-opacity">{validatingPromo ? '...' : 'Apply'}</button>
        </div>
        {promoResult && <div className="mt-2 flex items-center gap-2 text-xs text-success font-semibold"><Check className="w-3.5 h-3.5" /> {promoResult.requires_quote && !quote ? msg('FE_PROMO_AWAIT_QUOTE', 'Code verified. Eligible-item savings appear after your checkout details are complete.') : msg('FE_PROMO_APPLIED_SAVING', '{code} applied. You save {amount}', { code: promoResult.code, amount: formatNaira(quote?.promo_discount ?? promoResult.calculated_discount) })}<button type="button" onClick={() => { setPromoCode(''); setPromoResult(null); setPromoError(null); }} className="ml-auto underline">{msg('FE_PROMO_REMOVE', 'Remove code')}</button></div>}
        {promoError && <div className="mt-2 flex items-center gap-2 text-xs text-destructive font-semibold"><AlertTriangle className="w-3.5 h-3.5" /> {promoError}</div>}
      </div>

      {/* Ambassador meal discount — food only, delivery stays payable */}
      {!rewardOnly && (mealDiscountLoading || mealDiscountError || mealDiscounts.length > 0) && (
        <div id="ambassador-meal-discounts" className="hg-card">
          <h3 className="hg-section-title mb-2 flex items-center gap-2"><Gift className="w-4 h-4 text-primary" /> {msg('FE_CHECKOUT_MEAL_DISCOUNT', 'Ambassador meal discount')}</h3>
          {mealDiscountLoading && <p role="status" className="text-xs text-muted-foreground">{msg('FE_CHECKOUT_MEAL_LOADING', 'Loading your meal discounts…')}</p>}
          {mealDiscountError && <p role="alert" className="text-sm text-destructive">{msg('FE_CHECKOUT_MEAL_FAILED', 'Your meal discounts could not be loaded.')}{' '}
            <button type="button" disabled={mealDiscountLoading} onClick={() => setMealDiscountRetry(value => value + 1)} className="underline">{msg('FE_LOOKUP_RETRY', 'Retry')}</button>
          </p>}
          <div className="space-y-2">
            <label className={`flex items-center gap-3 rounded-xl border p-3 text-sm cursor-pointer transition ${!selectedMealDiscountId ? 'border-primary bg-primary/5' : 'border-border'}`}>
              <input type="radio" name="meal-discount" checked={!selectedMealDiscountId} onChange={() => setSelectedMealDiscountId(null)} />
              <span className="text-muted-foreground">{msg('FE_CHECKOUT_MEAL_DISCOUNT_NONE', 'No meal discount')}</span>
            </label>
            {mealDiscounts.map((d) => (
              <label key={d.id}
                className={`flex items-center gap-3 rounded-xl border p-3 text-sm cursor-pointer transition ${selectedMealDiscountId === d.id ? 'border-primary bg-primary/5' : 'border-border'}`}>
                <input type="radio" name="meal-discount" checked={selectedMealDiscountId === d.id} onChange={() => setSelectedMealDiscountId(d.id)} />
                <span className="flex-1">
                  <span className="font-bold block">{d.code} · {formatNaira(d.max_meal_value)} off one meal</span>
                  <span className="text-[11px] text-muted-foreground">
                    {d.uses_remaining}/{d.uses_total} {msg('FE_ADMIN_AMBASSADOR_GRANT_USES', 'Number of uses').toLowerCase()} ·{' '}
                    {msg('FE_AMBASSADOR_DISCOUNT_EXPIRES', 'Expires')} {String(d.expires_at).slice(0, 10)} · delivery not covered
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {rewardOnly && <p className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-sm">{msg('FE_CHECKOUT_REWARD_ONLY', 'Your redeemed reward is free. Review the delivery fee below. Items already in your cart will stay saved.')}</p>}

      {/* Order summary */}
      <div className="rounded-2xl bg-card border border-border p-4 space-y-1.5 text-sm shadow-card">
        <div className="font-heading font-bold text-base text-foreground mb-2">Order Summary</div>
        <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="font-semibold text-foreground">{formatNaira(subtotal)}</span></div>
        {promoDiscount > 0 && <div className="flex justify-between text-success"><span>Promo ({promoResult?.code})</span><span>-{formatNaira(promoDiscount)}</span></div>}
        {squadDiscount > 0 && <div className="flex justify-between text-success"><span>{msg('FE_CHECKOUT_SQUAD_DISCOUNT', 'Squad discount')}</span><span>-{formatNaira(squadDiscount)}</span></div>}
        {quote?.order_lock_hp_reward > 0 && <div className="flex justify-between text-accent-foreground"><span>{msg('FE_CHECKOUT_LOCK_HP_DELIVERY', 'Lock reward after delivery')}</span><span>+{quote.order_lock_hp_reward} HP</span></div>}
        {quote?.order_lock_discount > 0 && <div className="flex justify-between text-success"><span>{msg('FE_CHECKOUT_LOCK_DISCOUNT', 'Order lock discount')}</span><span>-{formatNaira(quote.order_lock_discount)}</span></div>}
        {(quote?.reward_items || []).map(item => <div key={item.redemption_id} className="flex justify-between text-success"><span>{msg('FE_CHECKOUT_REDEEMED_ITEM', 'Redeemed reward: {name}', { name: item.name })}</span><span>₦0</span></div>)}
        {(quote?.free_sides || []).map(side => <div key={side.selection_id} className="flex justify-between text-success"><span>{msg('FE_FREE_SIDE_SUMMARY', 'Free side: {name}', { name: side.name })}</span><span>₦0</span></div>)}
        {quote?.meal_discount?.amount > 0 && (
          <div className="flex justify-between text-success">
            <span>{msg('FE_CHECKOUT_MEAL_DISCOUNT', 'Ambassador meal discount')} ({quote.meal_discount.code})</span>
            <span>-{formatNaira(quote.meal_discount.amount)}</span>
          </div>
        )}
        <div className="flex justify-between"><span className="text-muted-foreground">Delivery</span><span className="font-semibold">{(quote?.delivery_fee_original ?? deliveryFee) > 0 ? formatNaira(quote?.delivery_fee_original ?? deliveryFee) : <span className="text-success">FREE</span>}</span></div>
        {quote?.delivery_benefit?.source === 'delivery_pass' && <p className="rounded-xl bg-success/5 p-3 text-xs leading-relaxed text-success">{msg('FE_PASS_CHECKOUT_KEEP', 'Your pass covers delivery. Your other delivery rewards are kept for another order.')}</p>}
        {quote?.delivery_benefit?.discount > 0 && <div className="flex justify-between text-success"><span>{quote.delivery_benefit.source === 'delivery_pass' ? msg('FE_PASS_CHECKOUT_APPLIED', 'Delivery pass applied') : quote.delivery_benefit.source === 'monthly' ? msg('FE_CHECKOUT_MONTHLY_DELIVERY', 'Monthly free-delivery perk') : msg('FE_CHECKOUT_SPIN_DELIVERY', 'Spin delivery credit')}</span><span>-{formatNaira(quote.delivery_benefit.discount)}</span></div>}
        {(quote?.squad_delivery_discount_amount ?? (squadDeliveryPct > 0 ? deliveryFee - effectiveDeliveryFee : 0)) > 0 && <div className="flex justify-between text-success"><span>{msg('FE_CHECKOUT_SQUAD_DELIVERY_DISCOUNT', 'Squad delivery discount')}</span><span>-{formatNaira(quote?.squad_delivery_discount_amount ?? (deliveryFee - effectiveDeliveryFee))}</span></div>}
        {!quote && globalAddonsTotal > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Extras</span><span className="font-semibold">{formatNaira(globalAddonsTotal)}</span></div>}
        {hpPreview > 0 && <div className="flex justify-between text-accent-foreground"><span className="flex items-center gap-1"><Flame className="w-3.5 h-3.5 text-primary" /> You'll earn</span><span className="font-semibold">+{hpPreview} HP</span></div>}
        <div className="border-t border-border pt-1.5 flex justify-between"><span className="font-semibold text-foreground">Total</span><span className="font-heading font-bold text-lg text-foreground">{formatNaira(total)}</span></div>
      </div>

      {reschedule && (
        <div className="p-3.5 rounded-xl bg-accent/15 border border-accent/40 space-y-2.5">
          <div className="text-sm font-semibold text-foreground">Today's orders are full. Schedule for {reschedule.date} instead?</div>
          <button
            onClick={handleAcceptReschedule}
            disabled={placing}
            className="px-4 py-2.5 rounded-xl bg-gradient-cta text-white text-xs font-bold shadow-glow disabled:opacity-50 active:scale-95 transition"
          >
            Schedule for {reschedule.date}
          </button>
        </div>
      )}


      {profileCompletedInline && !profileIncomplete && (
        <div className="rounded-2xl border border-success/30 bg-success/10 p-3">
          <p className="flex items-start gap-2 text-xs font-semibold leading-relaxed text-foreground">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            {msg('FE_PROFILE_RECORD_ON_ACCOUNT', 'This order is placed on your account, so your rewards are credited normally.')}
          </p>
        </div>
      )}

      {/* One pop-up carries both the choice and the steps, so nothing about the
          profile sits in the scroll of a page whose job is the order. */}
      <ProfileCompletionPrompt
        open={profilePromptOpen}
        force={profilePromptForced}
        onOpenChange={(next) => {
          setProfilePromptOpen(next);
          if (!next) setProfilePromptForced(false);
        }}
        title={
          checkoutProfileChoice === 'complete'
            ? msg('FE_PROFILE_DIALOG_TITLE', 'Finish your profile')
            : msg('FE_PROFILE_CHECKOUT_CHOICE_TITLE', 'Finish your profile, or continue as a guest')
        }
      >
        {checkoutProfileChoice === 'complete' ? (
          <ProfileCompletionCard
            variant="checkout"
            flush
            onComplete={() => {
              setProfileCompletedInline(true);
              setError(null);
              setProfilePromptOpen(false);
              dismissPrompt(PROFILE_PROMPT_ID);
            }}
            onLater={() => {
              setProfilePromptOpen(false);
              // They opened the steps, then paused. Do not leave them holding an
              // order that cannot be placed: the guest path they already had is
              // still there, and the button to come back is right below.
              setCheckoutProfileChoice('guest');
            }}
          />
        ) : (
          <section className="overflow-hidden rounded-3xl border border-border bg-card shadow-card" aria-labelledby="checkout-profile-choice">
            <div className="flex items-center gap-2.5 border-b border-border bg-secondary/50 px-3.5 py-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <User className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[9px] font-bold uppercase tracking-wide text-muted-foreground">
                  {msg('FE_PROFILE_CARD_EYEBROW', 'Finish your profile')}
                </p>
                <h2 id="checkout-profile-choice" className="mt-0.5 font-heading text-sm font-extrabold leading-tight text-foreground">
                  {msg('FE_PROFILE_CHECKOUT_CHOICE_TITLE', 'Finish your profile, or continue as a guest')}
                </h2>
              </div>
            </div>
            <div className="space-y-2.5 p-3.5">
              <p className="text-[11px] leading-snug text-muted-foreground">
                {msg('FE_PROFILE_CHECKOUT_CHOICE_BODY', 'Completing your profile places this order on your account, so Holy Points and order history follow you. Continuing as a guest places it without your account, and the details stay on the guest receipt.')}
              </p>
              <button
                type="button"
                onClick={() => setCheckoutProfileChoice('complete')}
                className="w-full rounded-xl bg-primary py-2.5 text-sm font-bold text-white transition-opacity"
              >
                {msg('FE_PROFILE_COMPLETE_AND_CONTINUE', 'Complete profile and continue')}
              </button>
              <button
                type="button"
                onClick={() => {
                  // Reuse the account's own details on the guest order, so nobody
                  // retypes what we already know. The order itself stays a guest one.
                  if (!guestName) setGuestName(user?.full_name || '');
                  if (!guestPhone) setGuestPhone(user?.profile?.phone || user?.phone || '');
                  if (!guestEmail) setGuestEmail(user?.email || '');
                  setCheckoutProfileChoice('guest');
                  // The question has been answered, so close the dialog and stop
                  // asking for the rest of the session. Leaving it open made the
                  // button look dead: same panel, no visible change.
                  setProfilePromptOpen(false);
                  dismissPrompt(PROFILE_PROMPT_ID);
                }}
                className="w-full rounded-xl border border-border py-2.5 text-sm font-bold text-foreground transition-colors hover:border-primary/40"
              >
                {msg('FE_PROFILE_CONTINUE_GUEST', 'Continue as guest')}
              </button>
              <button
                type="button"
                onClick={() => setProfilePromptOpen(false)}
                className="w-full text-center text-[10px] font-semibold text-muted-foreground underline"
              >
                {msg('FE_PROFILE_CHECKOUT_NOT_NOW', 'Not now')}
              </button>
            </div>
          </section>
        )}
      </ProfileCompletionPrompt>

      {profileIncomplete && !profilePromptOpen && checkoutProfileChoice !== 'guest' && (
        <ProfileCompletionReminder
          stepsLeft={profileStepsLeft(user)}
          title={
            checkoutProfileChoice === 'complete'
              ? msg('FE_PROFILE_REMINDER_TITLE', 'Finish your profile')
              : msg('FE_PROFILE_CHECKOUT_CHOICE_TITLE', 'Finish your profile, or continue as a guest')
          }
          action={
            checkoutProfileChoice === 'complete'
              ? msg('FE_PROFILE_REMINDER_ACTION', 'Open')
              : msg('FE_PROFILE_CHECKOUT_CHOOSE', 'Choose')
          }
          onOpen={() => { setProfilePromptForced(true); setProfilePromptOpen(true); }}
        />
      )}

      {profileIncomplete && checkoutProfileChoice === 'guest' && (
        // A statement of where the order goes, and one clear way back to the
        // account. The way back is a full width secondary button rather than a
        // red line of text: a link that small does not read as a control, and
        // this one has to be found by someone who changed their mind.
        <section className="rounded-2xl border border-border bg-card p-3.5" aria-labelledby="checkout-guest-note">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
              <User className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 id="checkout-guest-note" className="font-heading text-sm font-extrabold leading-tight text-foreground">
                {msg('FE_PROFILE_GUEST_ORDERING', 'Ordering as a guest')}
              </h2>
              <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                {msg('FE_PROFILE_GUEST_NOTE', 'Not on your account. We send the tracking link to the email you enter.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => { setProfilePromptForced(true); setProfilePromptOpen(true); }}
            className="mt-2.5 w-full rounded-xl border border-border py-2.5 text-sm font-bold text-foreground transition-colors hover:border-primary/40"
          >
            {msg('FE_PROFILE_USE_ACCOUNT_INSTEAD', 'Use my account instead')}
          </button>
        </section>
      )}

      {error && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-destructive/10 border border-destructive/30">
          <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
          <span className="text-sm text-destructive">{error}</span>
        </div>
      )}

      {quoteError && <div role="alert" className="p-3 rounded-xl bg-destructive/10 text-sm text-destructive">{quoteError} <button onClick={() => { setQuoteState(null); setQuoteRetry((value) => value + 1); }} className="font-bold underline">{msg('FE_CHECKOUT_QUOTE_RETRY', 'Retry total')}</button></div>}
      {!needsMealDate && !quoteReady && !quoteError && deliveryType && <p role="status" className="text-sm text-muted-foreground">{msg('FE_CHECKOUT_QUOTE_PENDING', 'Your total will be verified after selecting your delivery location.')}</p>}

      {profileIncomplete && checkoutProfileChoice !== 'guest' && (
        <p role="status" className="text-center text-xs font-semibold text-muted-foreground">
          {msg('FE_PROFILE_COMPLETE_GATE', 'Finish your profile, or continue as a guest, to place this order.')}
        </p>
      )}

      <motion.button whileTap={{ scale: 0.97 }} onClick={handlePlaceOrder} disabled={placing || !quoteReady || (profileIncomplete && checkoutProfileChoice !== 'guest')} className="w-full py-4 rounded-xl bg-gradient-cta text-white font-bold shadow-glow disabled:opacity-50 transition-opacity">
        {placing ? <span className="flex items-center justify-center gap-2"><span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" /> Placing order...</span> : `Place Order · ${formatNaira(total)}`}
      </motion.button>

      <Dialog open={gatePickupNotice && gatePickup} onOpenChange={setGatePickupNotice}>
        <DialogContent className="bg-card">
          <DialogHeader className=""><DialogTitle>Pick up at {pickupGate?.name || 'the selected gate'}</DialogTitle>
            <DialogDescription>You have selected gate pickup without a home delivery pin. Meet your rider at this gate; they will not deliver to your home or lodge.</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Want home delivery instead? Add your location pin on the map and enter your address.</p>
          <button type="button" onClick={() => setGatePickupNotice(false)} className="rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground">Got it — I’ll meet the rider at the gate</button>
          <button type="button" onClick={() => { setGatePickupNotice(false); setSelectedAddressId(null); setGateId(null); setDeliveryFee(0); setFeePreview(null); setDeliveryAddress(''); }} className="rounded-xl border border-border px-4 py-3 text-sm font-semibold">Choose home delivery instead</button>
        </DialogContent>
      </Dialog>
      <Dialog open={!!contactAction} onOpenChange={open => { if (!open) setContactAction(null); }}>
        <DialogContent className="bg-card border-border">
          <DialogHeader className=""><DialogTitle>{msg('FE_CHECKOUT_CONTACT_TITLE', 'Please use a phone number you can answer')}</DialogTitle>
            <DialogDescription>{msg('FE_CHECKOUT_CONTACT_HELP', 'Make sure this number is active and available to receive calls if our delivery team needs to contact you about your order. You can use a different number for this order without changing your account.')}</DialogDescription></DialogHeader>
          <label className="text-sm font-semibold" htmlFor="checkout-contact-phone">{msg('FE_CHECKOUT_CONTACT_NUMBER', 'Phone number for this order')}</label>
          <input id="checkout-contact-phone" type="tel" autoComplete="tel" value={contactDraft} onChange={e => setContactDraft(e.target.value)} className="w-full p-3 rounded-xl border border-border bg-background" />
          {contactError && <p role="alert" className="text-sm text-destructive">{contactError}</p>}
          <button type="button" onClick={confirmContact} className="w-full py-3 rounded-full bg-gradient-cta text-white font-bold">{msg('FE_CHECKOUT_CONTACT_CONTINUE', 'Confirm number and continue')}</button>
          <button type="button" onClick={() => setContactAction(null)} className="text-sm font-semibold text-muted-foreground">{msg('FE_CHECKOUT_CONTACT_CANCEL', 'Back to checkout')}</button>
        </DialogContent>
      </Dialog>
      <FreeSideCreditModal
        open={showFreeSide}
        count={freeSideCredits.count}
        sides={freeSideCredits.available_sides}
        busy={freeSideBusy}
        onClose={() => setShowFreeSide(false)}
        onUse={handleUseFreeSide}
      />

      {/* Closed kitchen. Only an explicit is_open === false opens it — `null`
          (no campus resolved yet) is "unknown", never "closed", so a guest who
          has not picked a campus is never told the kitchen is shut. */}
      <CheckoutKitchenClosedPopup
        open={showClosedPopup}
        status={windowStatus}
        busy={scheduling}
        onSchedule={handleScheduleOrder}
        onClose={() => setShowClosedPopup(false)}
      />
    </div>
  );
}
