import { CalendarDays, Check } from 'lucide-react';
import { cartDeliveryPlan } from '@/lib/menuDeliveryDays';
import { msg } from '@/lib/messages';
export default function CheckoutDeliveryGroups({ plan, onSelect, disabled }: { plan: ReturnType<typeof cartDeliveryPlan>; onSelect: (value: string) => void; disabled: boolean }) {
  if (!plan.groups.some(group => group.days.length < 7)) return null;
  return <section className="rounded-2xl border border-accent/40 bg-accent/5 p-4 space-y-3">
    <div className="flex items-center gap-2 font-bold text-sm"><CalendarDays className="h-4 w-4 text-primary" />{msg('FE_CHECKOUT_DELIVERY_GROUPS', 'Choose what to check out')}</div>
    <p className="text-xs text-muted-foreground">{msg('FE_CHECKOUT_DELIVERY_GROUP_HELP', 'Order everything for one available date, or check out each group separately. Each checkout has its own payment and delivery fee; other meals stay in your cart.')}</p>
    {plan.groups.length > 1 && <div className="grid gap-2 sm:grid-cols-2">
      {[{ id:'all', label:msg('FE_MENU_ALL_TOGETHER', 'All meals together'), items:plan.groups.flatMap(group => group.items) }, ...plan.groups].map(group => <button key={group.id} type="button" disabled={disabled} aria-pressed={plan.selection === group.id} onClick={() => onSelect(group.id)} className={`rounded-xl border p-3 text-left transition-colors ${plan.selection === group.id ? 'border-primary bg-primary/5' : 'bg-card border border-border'}`}>
        <span className="flex items-center justify-between gap-2 text-xs font-bold">{group.label}{plan.selection === group.id && <Check className="h-3.5 w-3.5 text-primary" />}</span>
        <span className="mt-1 block text-[11px] text-muted-foreground">{group.items.map(item => item.menu_items?.name || item.menu_item?.name || item.name_snapshot || msg('FE_MENU_MEAL', 'Meal')).join(', ')}</span>
      </button>)}
    </div>}
    {plan.incompatible && <p role="alert" className="text-xs text-destructive">{msg('FE_CHECKOUT_SEPARATE_DAYS', 'These meals have different delivery days. Choose a group to place separate orders.')}</p>}
    {plan.restricted && <p className="text-xs font-semibold text-primary">{msg('FE_CHECKOUT_PICK_MEAL_DATE', 'Choose an available delivery date below before payment.')}</p>}
  </section>;
}
