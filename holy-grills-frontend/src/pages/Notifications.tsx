import { openNotificationDestination } from '@/lib/safeNavigation';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { RefreshCw, Settings, ArrowLeft } from 'lucide-react';
import { msg } from '@/lib/messages';
import { useHolyGrill } from '@/lib/HolyGrillContext';
import NotificationItem from '@/components/notifications/NotificationItem';
import NotificationsSkeleton from '@/components/skeletons/NotificationsSkeleton';
import ScreenHeader from '@/components/app/ScreenHeader';
import MascotStandee from '@/components/mascot/MascotStandee';

export default function Notifications() {
  const navigate = useNavigate();
  const { notifications, unreadCount, markNotificationRead, markAllNotificationsRead, refreshNotifications } = useHolyGrill();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true); setFailed(false);
    void (async () => {
      try {
        const loaded = await refreshNotifications();
        if (!loaded) throw new Error('notification_load_failed');
        if (active) await markAllNotificationsRead();
      } catch { if (active) setFailed(true); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [refreshNotifications, markAllNotificationsRead, attempt]);

  const handleClick = (notif) => {
    const isRead = !!(notif.read_at || notif.is_read);
    if (!isRead) void markNotificationRead(notif.id).catch(() => undefined);
    const target = notif.action_url || notif.metadata?.action_url || notif.data?.action_url;
    openNotificationDestination(target, navigate);
  };

  return (
    <div className="space-y-4 animate-fade-in max-w-xl mx-auto">
      <ScreenHeader
        eyebrow="Your updates"
        title={
          <span className="flex items-center gap-2">
            Notifications
            {unreadCount > 0 && (
              <span className="min-w-5 h-5 px-1.5 rounded-full bg-primary text-white text-[10px] font-extrabold flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </span>
        }
        back={
          <button
            onClick={() => navigate(-1)}
            className="-ml-1 flex h-7 w-7 items-center justify-center rounded-full text-foreground hover:bg-secondary active:scale-95 transition"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        }
        action={
          <button
            onClick={() => navigate('/notification-preferences')}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-primary/20 bg-card active:scale-95 transition"
            aria-label="Notification settings"
          >
            <Settings className="w-4 h-4 text-muted-foreground" />
          </button>
        }
      />

      {failed && <div role="alert" className="rounded-xl border border-border p-3 text-sm flex items-center justify-between gap-3"><span>{msg('FE_NOTIFICATIONS_SYNC_FAILED', 'Notifications could not sync. Please retry.')}</span><button onClick={() => setAttempt(value => value + 1)} className="rounded-full border p-2" aria-label={msg('FE_LOOKUP_RETRY', 'Retry')}><RefreshCw className="w-4 h-4" /></button></div>}
      {loading ? (
        <NotificationsSkeleton />
      ) : notifications.length === 0 ? (failed ? null :
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-dashed border-border p-8 text-center"
        >
          <MascotStandee mascot="peace" className="w-28 h-28 mx-auto mb-1" alt="No notifications" />
          <p className="font-bold text-foreground">All caught up.</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            New notifications will show up here in real time.
          </p>
        </motion.div>
      ) : (
        <div className="space-y-2">
          {notifications.map((notif) => (
            <NotificationItem key={notif.id} notif={notif} onClick={handleClick} />
          ))}
        </div>
      )}
    </div>
  );
}
