import { startTransition, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, X, Share2, Plus, Flame, Smartphone } from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { hasInstallPrompt, isStandalone, triggerInstall } from '@/lib/installPromptStore';
import { ANDROID_APP_PATH, installTarget } from '@/native/installTarget';
import { isNativeApp } from '@/native/platform';
import { localStore } from '@/lib/storage';
import { msg, useMessages } from '@/lib/messages';

/**
 * Holy Grill — the install instruction sheets.
 * ----------------------------------------------------------------------------
 * One component owns what happens after someone asks how to install, and the
 * answer is different per device:
 *
 *   Android  the app is an APK, so the sheet recommends `/android` and keeps the
 *            browser-menu route as the alternative.
 *   iOS      Share -> Add to Home Screen, step by step. There is no APK and no
 *            programmatic install on iOS.
 *   desktop  the browser's own prompt when it is available, otherwise the
 *            browser-menu instructions.
 *
 * It never auto-opens: the ask is the single small chip in the account surface
 * (InstallChip), and this only answers the `hg:install-help` event.
 */
const DISMISS_KEY = 'hg_install_dismissed';

export default function InstallPrompt() {
  return isNativeApp() ? null : <InstallSheets />;
}

function InstallSheets() {
  useMessages();
  const [showPromptBanner, setShowPromptBanner] = useState(false);
  const [sheet, setSheet] = useState<null | 'ios' | 'android' | 'browser'>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const manual = () => {
      if (isStandalone()) return;
      const target = installTarget();
      startTransition(() => {
        setError(false);
        if (target === 'android-app') { setSheet('android'); return; }
        if (target === 'ios-home') { setSheet('ios'); return; }
        if (hasInstallPrompt()) { setShowPromptBanner(true); return; }
        setSheet('browser');
      });
    };
    const installed = () => { setShowPromptBanner(false); setSheet(null); };
    window.addEventListener('hg:install-help', manual);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('hg:install-help', manual);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  const handleInstall = async () => {
    if (busy) return;
    setBusy(true);
    setError(false);
    const result = await triggerInstall();
    setBusy(false);
    if (result?.outcome === 'accepted' || result?.outcome === 'dismissed') {
      setShowPromptBanner(false);
      localStore.setItem(DISMISS_KEY, String(Date.now()));
      return;
    }
    setShowPromptBanner(false);
    setError(result?.outcome === 'error');
    setSheet(installTarget() === 'ios-home' ? 'ios' : 'browser');
  };

  const dismiss = () => {
    setShowPromptBanner(false);
    setSheet(null);
    localStore.setItem(DISMISS_KEY, String(Date.now()));
  };

  if (!showPromptBanner && !sheet) return null;

  const heading = sheet === 'android'
    ? msg('FE_ANDROID_DOWNLOAD_TITLE', 'Holy Grills for Android')
    : msg('FE_INSTALL_TITLE', 'Install Holy Grills');

  return (
    <>
      {showPromptBanner && (
        <div className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[1080] w-[calc(100%-2rem)] max-w-md animate-slide-up">
          <div className="bg-gradient-cta rounded-2xl shadow-xl shadow-flame-600/30 p-4 flex items-center gap-3 text-white">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-heading font-bold text-sm">{msg('FE_INSTALL_TITLE', 'Install Holy Grills')}</div>
              <div className="text-xs text-white/80 truncate">{msg('FE_INSTALL_SUBTITLE', 'Add to your home screen for the full experience')}</div>
            </div>
            <button onClick={handleInstall} disabled={busy} className="shrink-0 px-3 py-2 rounded-full bg-card text-primary text-xs font-bold flex items-center gap-1.5 hover:bg-white/90 transition-colors">
              <Download className="w-3.5 h-3.5" /> {msg('FE_INSTALL_ACTION', 'Install')}
            </button>
            <button onClick={dismiss} className="shrink-0 p-1.5 rounded-full hover:bg-white/20 transition-colors" aria-label={msg('FE_PUSH_SOFT_DISMISS', 'Dismiss')}>
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {sheet && (
        <ModalPortal>
          <div className="fixed inset-0 z-[1080] flex items-end sm:items-center justify-center hg-scrim animate-fade-in" onClick={dismiss}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label={sheet === 'ios' ? msg('FE_IOS_INSTALL_ACTION', 'Add to Home Screen') : heading}
              className="bg-card rounded-t-3xl sm:rounded-3xl p-6 w-full max-w-md mx-auto animate-slide-up"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-cta flex items-center justify-center shadow-lg shadow-flame-600/30">
                  {sheet === 'android' ? <Smartphone className="h-6 w-6 text-white" /> : <Flame className="h-6 w-6 text-white" />}
                </div>
                <div>
                  <div className="font-heading font-extrabold text-lg text-foreground">{heading}</div>
                  <div className="text-xs text-muted-foreground">
                    {sheet === 'ios'
                      ? msg('FE_INSTALL_HOME_SCREEN', 'Add to your Home Screen')
                      : sheet === 'android'
                        ? msg('FE_ANDROID_SHEET_SUBTITLE', 'Download the app, or install the site from your browser menu')
                        : msg('FE_INSTALL_HOME_SCREEN', 'Add to your Home Screen')}
                  </div>
                </div>
                <button onClick={dismiss} className="ml-auto p-2 rounded-full hover:bg-secondary" aria-label={msg('FE_INSTALL_CLOSE', 'Close')}>
                  <X className="w-5 h-5 text-muted-foreground" />
                </button>
              </div>

              {error && <p role="alert" className="text-sm text-destructive mb-3">{msg('FE_INSTALL_RETRY_HELP', 'The install prompt could not open. Use your browser menu or try again later.')}</p>}

              {sheet === 'ios' && (
                <ol className="space-y-3 text-sm text-foreground">
                  <li><Share2 className="inline w-4 h-4 mr-2" />{msg('FE_INSTALL_IOS_SHARE', 'In Safari, tap Share.')}</li>
                  <li><Plus className="inline w-4 h-4 mr-2" />{msg('FE_INSTALL_IOS_ADD', 'Choose Add to Home Screen, then tap Add.')}</li>
                  <li>{msg('FE_INSTALL_OPEN_APP', 'Open Holy Grills from your home screen to continue.')}</li>
                </ol>
              )}

              {sheet === 'android' && (
                <div className="space-y-3 text-sm text-foreground">
                  <p>{msg('FE_ANDROID_SHEET_BODY', 'Our Android app is an APK you download and open once. It uses the same account as the site.')}</p>
                  <Link
                    to={ANDROID_APP_PATH}
                    onClick={dismiss}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 text-sm font-bold text-primary-foreground"
                  >
                    <Download className="h-4 w-4" />
                    {msg('FE_ANDROID_SHEET_CTA', 'Open the download page')}
                  </Link>
                  <p className="text-xs text-muted-foreground">{msg('FE_ANDROID_SHEET_ALT', 'Prefer the web app? Open the browser menu and choose Install app or Add to Home Screen.')}</p>
                </div>
              )}

              {sheet === 'browser' && (
                <p className="text-sm text-foreground">{msg('FE_INSTALL_BROWSER_HELP', 'Open this site in a regular Chrome or Edge tab, then choose Install app or Add to Home Screen from the browser menu. Private tabs and some in-app browsers do not support installation. If it is already installed, open Holy Grills from your home screen.')}</p>
              )}

              <button onClick={dismiss} className="mt-5 w-full py-3 rounded-full bg-gradient-cta text-white font-bold text-sm">
                {msg('FE_INSTALL_GOT_IT', 'Got it')}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
}
