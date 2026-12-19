import { startTransition, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { mobilePlatform } from '@/native/devicePlatform';
import { isStandalone } from '@/lib/installPromptStore';
import { isNativeApp } from '@/native/platform';
import { loadAndroidRelease, type AndroidRelease } from '@/native/releaseManifest';
import { msg } from '@/lib/messages';

export default function AndroidDownloadCard() {
  const [platform, setPlatform] = useState<'android' | 'ios' | 'other'>('other');
  const [release, setRelease] = useState<AndroidRelease | null>(null);
  useEffect(() => {
    if (isNativeApp() || isStandalone()) return;
    const detected = mobilePlatform(); startTransition(() => setPlatform(detected));
    if (detected !== 'android') return;
    let active = true;
    loadAndroidRelease().then(value => { if (active) startTransition(() => setRelease(value)); });
    return () => { active = false; };
  }, []);
  if (platform === 'ios') return <button onClick={() => window.dispatchEvent(new Event('hg:install-help'))} className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-4 py-2 text-xs font-bold text-primary">
    {msg('FE_IOS_INSTALL_ACTION', 'Add to Home Screen')}
  </button>;
  if (!release) return null;
  return <Link to="/android" className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-4 py-2 text-xs font-bold text-primary">
    {msg('FE_ANDROID_DOWNLOAD_TITLE', 'Holy Grills for Android')} · {msg('FE_ANDROID_DOWNLOAD_CTA', 'Download APK')}
  </Link>;
}
