import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Safety resources banner shown inside the AI Coach when a safety concern is detected.
 * Kept intentionally static: the crisis numbers must never be model-generated.
 */
export function CrisisResourcesBanner({ show }: { show: boolean }) {
  if (!show) return null;

  return (
    <div
      role="alert"
      className={cn(
        'mt-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-foreground',
      )}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div className="space-y-1">
          <p className="font-semibold text-destructive">
            If you or someone you know is in crisis, please reach out now:
          </p>
          <p>Crisis Text Line: text HOME to 741741</p>
          <p>Suicide &amp; Crisis Lifeline: 988 (US) or 111 (UK)</p>
          <p>Emergency services: 911</p>
          <p className="text-muted-foreground">
            You deserve support. Please also tell a trusted adult, school counselor, or mental
            health professional.
          </p>
        </div>
      </div>
    </div>
  );
}
