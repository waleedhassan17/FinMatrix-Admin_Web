// ═══════════════════════════════════════════════════════
// FinMatrix Admin — connection copy (the top strip and the pages' offline states)
// ═══════════════════════════════════════════════════════
// The same words as the app's config/connectionStrings.ts. The sentences a
// failed REQUEST carries live with the client, in
// networks/network/networkErrors.ts.

export const CONNECTION = {
  // ── Top strip ──
  offline: 'No internet connection',
  unreachable: "Can't reach FinMatrix right now",
  restored: 'Back online',
  checking: 'Checking…',
  tryAgain: 'Try again',

  // ── A page or section that could not load ──
  offlineTitle: "You're offline",
  offlineBody: "Check your Wi-Fi or network. This page loads by itself when you're back online.",
  unreachableTitle: "Can't reach FinMatrix",
  unreachableBody: "FinMatrix isn't answering right now. This page loads by itself as soon as it does.",
  sectionOffline: "You're offline. This loads by itself when you're back online.",
  sectionUnreachable: "Can't reach FinMatrix. This loads by itself as soon as it answers.",

  // ── Sign-in, under the strip's own words as the notice title ──
  signInOfflineBody: 'Check your Wi-Fi or network, then sign in again.',
  signInUnreachableBody: 'Your details were not checked. Please try again in a moment.',

  // ── Opening FinMatrix with a session it could not check ──
  bootOfflineBody:
    "You're still signed in. FinMatrix opens by itself when you're back online.",
  bootUnreachableBody:
    "You're still signed in. FinMatrix opens by itself as soon as it answers.",
  bootSignOut: 'Sign out',

  // ── A page whose code could not be fetched ──
  routeOfflineBody: "This page hasn't loaded yet. It opens by itself when you're back online.",
} as const;
