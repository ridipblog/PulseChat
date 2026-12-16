import { Check, CheckCheck } from 'lucide-react';

/**
 * Message delivery/read receipt ticks:
 * - sent: single muted/white tick
 * - delivered: double green tick
 * - read: double blue tick
 */
export default function MessageTicks({ status }) {
  if (status === 'read') {
    return (
      <span title="Read" aria-label="Read" className="inline-flex items-center text-sky-500 dark:text-sky-400">
        <CheckCheck className="h-3.5 w-3.5" />
      </span>
    );
  }

  if (status === 'delivered') {
    return (
      <span title="Delivered" aria-label="Delivered" className="inline-flex items-center text-emerald-600 dark:text-emerald-400">
        <CheckCheck className="h-3.5 w-3.5" />
      </span>
    );
  }

  return (
    <span title="Sent" aria-label="Sent" className="inline-flex items-center opacity-65">
      <Check className="h-3.5 w-3.5" />
    </span>
  );
}
