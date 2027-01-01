import { CalendarDays } from 'lucide-react';
import { itemDeliveryDays, deliveryDayLabel } from '@/lib/menuDeliveryDays';
export default function MenuDayTag({ item }: { item: any }) {
  const days = itemDeliveryDays(item);
  if (days.length === 7) return null;
  return <span title={days.map(day => ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][day - 1]).join(', ')} className="inline-flex w-fit items-center gap-1 rounded-md bg-accent/20 px-1.5 py-0.5 text-[10px] font-bold text-accent-foreground"><CalendarDays className="h-3 w-3 shrink-0" />{deliveryDayLabel(days)}</span>;
}
