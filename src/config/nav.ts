// ═══════════════════════════════════════════════════════
// FinMatrix Admin — Navigation
// ═══════════════════════════════════════════════════════
// Flat links, no accordions. While billing is off (BILLING_DISABLED_BUILD)
// the plan pages are dropped and three remain: Dashboard, Companies, Settings.
//
// Originally: six links, no accordions. The customer site groups ~90 routes into
// expandable sections; the console has six pages, one per bottom tab in the
// Android console, and nesting six items would be ceremony.
//
// Icons are the lucide equivalents of the app's Feather names, so someone who
// knows one console recognises the other.

import { BILLING_DISABLED_BUILD } from '@/config/featureFlags';
import {
  Activity,
  Archive,
  BadgeCheck,
  BarChart2,
  Briefcase,
  CalendarClock,
  CheckSquare,
  ClipboardList,
  CreditCard,
  DatabaseZap,
  Gift,
  LayoutGrid,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  title: string;
  path: string;
  icon: LucideIcon;
  /** Marks the queue whose waiting count is shown as a badge. */
  badge?: 'submissions' | 'trialQueue' | 'applications' | 'newDemos';
}

/** The pages that exist only to sell plans. See BILLING_DISABLED_BUILD. */
export const BILLING_ONLY_PATHS = ['/payments', '/analytics', '/plans'] as const;

const ALL_NAV_ITEMS: NavItem[] = [
  { title: 'Dashboard', path: '/dashboard', icon: LayoutGrid },
  // Every company, testers included. Companies awaiting approval are counted
  // on Applications, where they are decided, not here as well.
  { title: 'Companies', path: '/companies', icon: Briefcase },
  // The companies marked as really using FinMatrix, apart from the testers.
  { title: 'Real businesses', path: '/businesses', icon: BadgeCheck },
  // Minutes of use per day: who is really using FinMatrix.
  { title: 'Activity', path: '/activity', icon: Activity },
  // Requests for full access, at sign-up or from a trial or plan. The badge
  // leaves testers out.
  { title: 'Applications', path: '/applications', icon: ClipboardList, badge: 'applications' },
  // Trials start by themselves after a short review window; the badge counts
  // only the ones held for a person.
  { title: 'Trials', path: '/trials', icon: Gift, badge: 'trialQueue' },
  { title: 'Demo requests', path: '/demo-requests', icon: CalendarClock, badge: 'newDemos' },
  { title: 'Migrations', path: '/migrations', icon: DatabaseZap },
  { title: 'Users', path: '/users', icon: Users },
  { title: 'Deleted accounts', path: '/deleted-accounts', icon: Archive },
  { title: 'Payments', path: '/payments', icon: CheckSquare, badge: 'submissions' },
  { title: 'Analytics', path: '/analytics', icon: BarChart2 },
  { title: 'Plans', path: '/plans', icon: CreditCard },
  { title: 'Settings', path: '/settings', icon: Settings },
];

export const NAV_ITEMS: NavItem[] = BILLING_DISABLED_BUILD
  ? ALL_NAV_ITEMS.filter(
      (item) => !(BILLING_ONLY_PATHS as readonly string[]).includes(item.path),
    )
  : ALL_NAV_ITEMS;
