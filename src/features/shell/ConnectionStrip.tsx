import { CloudOff, Loader2, RotateCw, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';

import { CONNECTION } from '@/config/connectionStrings';
import { RESTORED_MS, SHOW_DELAY_MS, nextShown, type Shown } from '@/features/shell/connectionStripState';
import { useConnection } from '@/hooks/useConnection';
import { cn } from '@/lib/cn';
import { retryNow } from '@/networks/network/connectivity';

/**
 * A slim strip above every signed-in page, the sign-in screens and the boot
 * screen while the browser is offline or FinMatrix isn't answering, then a
 * green "Back online" for two seconds when the connection returns. The same
 * strip as the app's: it never blocks the page, so what is already loaded
 * stays readable, and it stays up for as long as the problem does.
 *
 * Sticky at the top of the window. While it shows it sets
 * `data-connection-strip` on <html>, which sets `--connection-strip-h`, and
 * the sticky top bar, the fixed sidebar and the toasts move down by that much.
 *
 * Appearing waits out a short blip (a Wi-Fi handover reports "offline" for a
 * moment); every other change is at once.
 */
export function ConnectionStrip() {
  const connection = useConnection();
  const [shown, setShown] = useState<Shown>('hidden');
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const next = nextShown(connection, shown);
    if (next === shown) return undefined;
    const delay = next === 'restored' ? 0 : shown === 'hidden' || shown === 'restored' ? SHOW_DELAY_MS : 0;
    const t = setTimeout(() => setShown(next), delay);
    return () => clearTimeout(t);
  }, [connection, shown]);

  useEffect(() => {
    if (shown !== 'restored') return undefined;
    const t = setTimeout(() => setShown('hidden'), RESTORED_MS);
    return () => clearTimeout(t);
  }, [shown]);

  const visible = shown !== 'hidden';
  useEffect(() => {
    const root = document.documentElement;
    if (visible) root.setAttribute('data-connection-strip', '');
    else root.removeAttribute('data-connection-strip');
    return () => root.removeAttribute('data-connection-strip');
  }, [visible]);

  const onRetry = async () => {
    if (checking) return;
    setChecking(true);
    try {
      await retryNow();
    } finally {
      setChecking(false);
    }
  };

  const restored = shown === 'restored';
  const label =
    shown === 'offline' ? CONNECTION.offline : shown === 'unreachable' ? CONNECTION.unreachable : CONNECTION.restored;
  const Icon = shown === 'offline' ? WifiOff : shown === 'unreachable' ? CloudOff : Wifi;

  // The live region stays mounted so a screen reader hears the strip appear.
  return (
    <div role="status" aria-live="polite" className="sticky top-0 z-[45]">
      {visible && (
        <div
          data-connection-strip-bar=""
          className={cn(
            'flex h-8 items-center justify-center gap-sm px-md text-label-md text-text-inverse',
            restored ? 'bg-success' : 'bg-header',
          )}
        >
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{label}</span>
          {!restored && (
            <button
              type="button"
              onClick={() => void onRetry()}
              disabled={checking}
              className="ml-xs inline-flex shrink-0 items-center gap-xxs rounded-sm px-xs text-label-md text-text-inverse underline-offset-2 hover:underline disabled:no-underline disabled:opacity-80"
            >
              {checking ? (
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <RotateCw className="size-3.5" aria-hidden="true" />
              )}
              {checking ? CONNECTION.checking : CONNECTION.tryAgain}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default ConnectionStrip;
