import { useState } from 'react';

import { useOnReconnect } from '@/hooks/useConnection';
import { useConnectionProblem } from '@/hooks/useConnectionProblem';
import { isConnectivityError } from '@/networks/network/networkErrors';

/**
 * A sign-in that failed because of the
 * connection. That is not the person's mistake, so it is not said in red as
 * if their details were wrong: a warning notice says what happened, in the
 * top strip's words, and goes by itself when the connection comes back.
 *
 *     const connection = useSignInConnection();
 *     … catch (e) { if (connection.capture(e)) return; setFormError(…); }
 *     <SignInConnectionNotice problem={connection.problem} />
 */
export function useSignInConnection() {
  const [error, setError] = useState<unknown>(undefined);
  useOnReconnect(() => setError(undefined));
  // Sign-in's words promise no reload, so an attempt the connection stopped
  // keeps its notice even once the strip says the connection is fine.
  const live = useConnectionProblem(error);
  const problem = error === undefined ? null : (live ?? 'unreachable');
  return {
    problem,
    /** Shows `e` as the notice and returns true when the connection was why. */
    capture: (e: unknown): boolean => {
      if (!isConnectivityError(e)) return false;
      setError(e);
      return true;
    },
    clear: () => setError(undefined),
  };
}
