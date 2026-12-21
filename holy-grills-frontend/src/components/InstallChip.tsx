import { Download } from 'lucide-react';
import { isStandalone, triggerInstall } from '@/lib/installPromptStore';
import { isNativeApp } from '@/native/platform';
import { localStore } from '@/lib/storage';
import { msg } from '@/lib/messages';

/**
 * InstallChip — the ONE place the app asks to be installed.
 *
 * Section 7 of the owner's brief: a small chip in the account surface, never a
 * banner plus a popup plus a home card at the same time. This renders a single
 * quiet pill. On Android it triggers the browser's own prompt (or the browser
 * help sheet); on iOS, where there is no programmatic install, it opens the
 * Add to Home Screen instructions the app already carries.
 *
 * Hidden for native builds and once the app is already installed.
 */
export default function InstallChip({ className = '' }: { className?: string }) {
  if (isNativeApp() || isStandalone()) return null;

  const onClick = async () => {
    const result = await triggerInstall().catch(() => null);
    if (result?.outcome === 'accepted' || result?.outcome === 'dismissed') {
      localStore.setItem('hg_install_dismissed', String(Date.now()));
      return;
    }
    // No native prompt (iOS Safari, or Chrome already installed): open the
    // instructions sheet the root install component owns.
    window.dispatchEvent(new Event('hg:install-help'));
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-[11px] font-bold text-foreground hover:border-primary/40 transition-colors ${className}`}
    >
      <Download className="h-3 w-3 text-primary" aria-hidden="true" />
      {msg('FE_INSTALL_ACTION', 'Install')}
    </button>
  );
}
