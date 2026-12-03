import { ExternalLink, MessageSquareText } from 'lucide-react';
import { cn } from '@/utils/cn';
import { LEADFIX_URL } from '../navigation';

/**
 * Cross-app launcher to the sister product, LeadFix.
 *
 * A clean white tile with a subtle border and rounded corners, matching the
 * product-switcher pattern: blue chat-style icon on the left,
 * product name plus an external-link mark. Because LeadFix is a separate
 * application on its own domain, this is a plain external anchor that opens
 * in a new tab (never a router link), with `rel="noopener noreferrer"` so the
 * opened tab cannot reach back into this one. It matches the collapsed-rail
 * behaviour of the nav items: the label is hidden on the collapsed desktop
 * rail but kept for the mobile drawer, and the accessible name is always
 * present via `aria-label`.
 */
export function SidebarAppSwitcher({ collapsed }: { collapsed: boolean }) {
  return (
    <div className="border-t border-sidebar-border px-2.5 py-3">
      <a
        href={LEADFIX_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open LeadFix in a new tab"
        title="Open LeadFix in a new tab"
        className={cn(
          'flex h-10 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[13px] font-medium text-blue-600 transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1',
          collapsed && 'lg:justify-center',
        )}
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-blue-50">
          <MessageSquareText className="h-4 w-4 text-blue-600" aria-hidden="true" />
        </span>
        <span className={cn('flex min-w-0 flex-1 items-center gap-1', collapsed && 'lg:hidden')}>
          <span className="truncate">LeadFix</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-blue-500" aria-hidden="true" />
        </span>
      </a>
    </div>
  );
}
