import { CloudOff, WifiOff } from 'lucide-react';

import { CONNECTION } from '@/config/connectionStrings';
import { cn } from '@/lib/cn';

/**
 * The notice for a sign-in the connection
 * stopped. See useSignInConnection.
 */
export function SignInConnectionNotice({
  problem,
  className,
}: {
  problem: 'offline' | 'unreachable' | null;
  className?: string;
}) {
  if (!problem) return null;
  const Icon = problem === 'offline' ? WifiOff : CloudOff;
  return (
    <div
      role="status"
      className={cn('flex items-start gap-xs rounded-md border border-warning-light bg-warning-lighter p-sm', className)}
    >
      <Icon className="mt-[2px] size-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-label-md text-text-primary">
          {problem === 'offline' ? CONNECTION.offline : CONNECTION.unreachable}
        </p>
        <p className="mt-xxs text-body-sm text-text-secondary">
          {problem === 'offline' ? CONNECTION.signInOfflineBody : CONNECTION.signInUnreachableBody}
        </p>
      </div>
    </div>
  );
}

export default SignInConnectionNotice;
