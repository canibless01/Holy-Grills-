import { MessageCircle, RefreshCw } from 'lucide-react';
import { useContactDetails } from '@/lib/useContactDetails';
import { buildWhatsAppShareUrl } from '@/lib/whatsappShare';
import { canConfirmOrderOnWhatsApp, orderWhatsAppMessage } from '@/lib/orderWhatsApp';
import { msg } from '@/lib/messages';

function PaidOrderContact({ order }: { order: any }) {
  // An older order can belong to a different campus than the current campus picker.
  const contact = useContactDetails(order.campus_id);
  if (contact.error) return <button onClick={contact.retry} className="flex items-center gap-2 text-xs text-primary"><RefreshCw className="w-3.5 h-3.5" />{msg('FE_ORDER_WHATSAPP_RETRY', 'Reload WhatsApp contact')}</button>;
  if (contact.loading || !/^[1-9]\d{7,14}$/.test(contact.whatsapp)) return null;
  return <div className="space-y-1.5">
    <a href={buildWhatsAppShareUrl(orderWhatsAppMessage(order), contact.whatsapp)} target="_blank" rel="noopener noreferrer"
      className="flex items-center justify-center gap-2 rounded-xl border border-success/30 bg-success/10 text-success font-bold text-sm px-4 py-3">
      <MessageCircle className="w-4 h-4" />{msg('FE_ORDER_WHATSAPP', 'Confirm on WhatsApp')}
    </a>
    <p className="text-[11px] text-muted-foreground text-center">{msg('FE_ORDER_WHATSAPP_NOTE', 'Optional — your paid order is already confirmed.')}</p>
  </div>;
}

export default function OrderWhatsAppConfirmation({ order }: { order: any }) {
  return canConfirmOrderOnWhatsApp(order) ? <PaidOrderContact order={order} /> : null;
}
