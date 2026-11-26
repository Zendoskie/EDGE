import { AlertTriangle, FileSpreadsheet, ListChecks } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import type { GradebookImportResult } from '@/lib/gradebook-excel';

const MAX_ERRORS_SHOWN = 12;

export function GradeImportDialog({
  open,
  onOpenChange,
  fileName,
  result,
  importing,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fileName: string;
  result: GradebookImportResult | null;
  importing: boolean;
  onConfirm: () => void;
}) {
  const changeCount = result?.changes.length ?? 0;
  const maxScoreChanges = result?.maxScoreChanges ?? [];
  const totalChanges = changeCount + maxScoreChanges.length;
  const shownErrors = result?.errors.slice(0, MAX_ERRORS_SHOWN) ?? [];
  const hiddenErrors = (result?.errors.length ?? 0) - shownErrors.length;

  return (
    <Dialog open={open} onOpenChange={(next) => (!importing ? onOpenChange(next) : undefined)}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5" />
            Review Excel import
          </DialogTitle>
          <DialogDescription className="break-all">{fileName}</DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <SummaryTile label="Students matched" value={result.matchedStudents} />
              <SummaryTile label="Assessments" value={result.mappedActivities} />
              <SummaryTile label="Grades to update" value={changeCount} tone={changeCount > 0 ? 'good' : 'muted'} />
              <SummaryTile label="Already up to date" value={result.unchanged} />
            </div>

            {maxScoreChanges.length > 0 ? (
              <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-xs">
                <p className="font-medium text-foreground">
                  {maxScoreChanges.length} assessment total{maxScoreChanges.length === 1 ? '' : 's'} will change
                </p>
                <ul className="mt-1 space-y-0.5 text-muted-foreground">
                  {maxScoreChanges.map((change) => (
                    <li key={change.activityId}>
                      {change.title}: <span className="tabular-nums">{change.from} → {change.to}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {result.unknownColumns.length > 0 ? (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                <p className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {result.unknownColumns.length} column{result.unknownColumns.length === 1 ? '' : 's'} skipped
                </p>
                <p className="mt-1 text-muted-foreground">
                  These columns do not match an assessment in this subject: {result.unknownColumns.join(', ')}
                </p>
              </div>
            ) : null}

            {result.errors.length > 0 ? (
              <div className="space-y-1.5">
                <p className="flex items-center gap-1.5 text-xs font-medium text-destructive">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {result.errors.length} cell{result.errors.length === 1 ? '' : 's'}/row
                  {result.errors.length === 1 ? '' : 's'} skipped
                </p>
                <ul className="max-h-40 space-y-1 overflow-auto rounded-md border border-border/70 bg-muted/30 p-2 text-xs">
                  {shownErrors.map((error, index) => (
                    <li key={`${error.row}-${index}`} className="text-muted-foreground">
                      <span className="font-medium text-foreground">Row {error.row}:</span> {error.message}
                    </li>
                  ))}
                  {hiddenErrors > 0 ? (
                    <li className="text-muted-foreground">…and {hiddenErrors} more.</li>
                  ) : null}
                </ul>
              </div>
            ) : null}

            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <ListChecks className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Student IDs and names must match an active student enrolled in this subject. Only non-blank, valid cells are imported. Enter points, not percentages. Blank cells are ignored, so existing grades are never cleared. Editing the # Max Score row updates the assessment total.
            </p>

            {totalChanges === 0 ? (
              <p className="text-sm text-muted-foreground">No grade or total-score changes found in this file.</p>
            ) : null}
          </div>
        ) : null}

        <DialogFooter className="sticky bottom-0 gap-2 bg-card pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={importing}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={importing || totalChanges === 0}>
            {importing ? 'Importing...' : importButtonLabel(changeCount, maxScoreChanges.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function importButtonLabel(gradeCount: number, maxScoreCount: number): string {
  const grades = `${gradeCount} grade${gradeCount === 1 ? '' : 's'}`;
  const maxScores = `${maxScoreCount} max score${maxScoreCount === 1 ? '' : 's'}`;
  if (gradeCount > 0 && maxScoreCount > 0) return `Import ${grades} + ${maxScores}`;
  if (maxScoreCount > 0) return `Update ${maxScores}`;
  return `Import ${grades}`;
}

function SummaryTile({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: number;
  tone?: 'default' | 'good' | 'muted';
}) {
  return (
    <div className="rounded-md border border-border/70 bg-muted/20 p-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="mt-0.5 flex items-center gap-1 text-lg font-semibold leading-none">
        {value}
        {tone === 'good' ? <Badge variant="secondary" className="text-xs">ready</Badge> : null}
      </div>
    </div>
  );
}
