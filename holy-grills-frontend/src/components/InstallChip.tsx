import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { isStandalone, triggerInstall } from '@/lib/installPromptStore';
import { isNativeApp } from '@/native/platform';
import { ANDROID_APP_PATH, installTarget } from '@/native/installTarget';
import { localStore } from '@/lib/storage';
import { msg } from '@/lib/messages';

/**
 * InstallChip — the ONE place the app asks to be installed.
 *
 * Section 7 of the owner's brief: a small chip in the account surface, never a
 * banner plus a popup plus a home card at the same time. This renders a single
 * quiet pill, and it asks the device what to recommend before it does anything:
 *
 *   Android  goes to `/android`, where the APK for the app we publish lives.
 *            Calling this "Install" and opening a browser-instructions sheet
 *            left Android visitors with no way to the app at all.
 *   iOS      opens the Add to Home Screen steps (Safari's Share menu), because
 *            iOS has no programmatic install and no APK.
 *   desktop  tries the browser's own prompt, then falls back to the help sheet.
 *
 * Hidden for native builds and once the app is already installed.
 */
export default function InstallChip({ className = '' }: { className?: string }) {
  if (isNativeApp() || isStandalone()) return null;

  const target = installTarget();
  const pill = `inline-flex items-center gap-1.5 rounded-full bg-card border border-border px-3 py-1.5 text-[11px] font-bold text-foreground hover:border-primary/40 transition-colors ${className}`;

  // Android: the app is a download, so go to the page that has it.
  if (target === 'android-app') {
    return (
      <Link to={ANDROID_APP_PATH} className={pill}>
        <Download className="h-3 w-3 text-primary" aria-hidden="true" />
        {msg('FE_INSTALL_GET_APP', 'Get the app')}
      </Link>
    );
  }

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
    <button type="button" onClick={onClick} className={pill}>
      <Download className="h-3 w-3 text-primary" aria-hidden="true" />
      {msg('FE_INSTALL_ACTION', 'Install')}
    </button>
  );
}
