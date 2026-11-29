import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FileWarning, Loader2 } from 'lucide-react';
import { RecordCorrectionDialog } from '@/components/RecordCorrectionDialog';

type CorrectionRow = {
  id: string;
  subject_id: string | null;
  correction_type: 'grade' | 'attendance' | 'score' | 'other';
  record_reference: string;
  current_value: string;
  proposed_value: string;
  status: 'pending' | 'under_review' | 'resolved' | 'rejected';
  created_at: string | null;
  subjects?: { code: string | null; name: string | null } | null;
};

const TYPE_LABEL: Record<string, string> = {
  grade: 'Grade',
  attendance: 'Attendance',
  score: 'Score',
  other: 'Other',
};

function statusVariant(status: CorrectionRow['status']) {
  if (status === 'resolved') return 'default' as const;
  if (status === 'rejected') return 'destructive' as const;
  return 'secondary' as const;
}

export function MyCorrectionsList() {
  const { user } = useAuth();
  const [dialogOpen, setDialogOpen] = useState(false);

  const {
    data: corrections = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['student-record-corrections', user?.id],
    enabled: !!user?.id,
    queryFn: async (): Promise<CorrectionRow[]> => {
      const { data, error: queryError } = await supabase
        .from('academic_record_corrections')
        .select('*, subjects(code, name)')
        .eq('student_id', user!.id)
        .order('created_at', { ascending: false });
      if (queryError) throw queryError;
      return (data ?? []) as unknown as CorrectionRow[];
    },
  });

  if (!user?.id) return null;

  return (
    <Card className="bg-card/90">
      <CardHeader className="flex flex-row items-center justify-between gap-3 pb-2 pt-3 px-4">
        <CardTitle className="text-base">My correction requests</CardTitle>
        <Button size="sm" variant="outline" onClick={() => setDialogOpen(true)} className="gap-1.5">
          <FileWarning className="h-4 w-4" />
          Report a correction
        </Button>
      </CardHeader>

      <CardContent className="px-4 pb-4">
        {isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading your correction requests...
          </p>
        ) : error ? (
          <p className="text-sm text-destructive">
            Could not load your correction requests: {(error as Error).message}
          </p>
        ) : corrections.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No correction requests yet. If a grade, score, or attendance record looks wrong, use
            "Report a correction" above.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Current</TableHead>
                  <TableHead>Correct</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Submitted</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {corrections.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      {c.subjects?.code ? (
                        <span>
                          {c.subjects.code}
                          {c.subjects.name ? ` - ${c.subjects.name}` : ''}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">All / attendance</span>
                      )}
                    </TableCell>
                    <TableCell>{TYPE_LABEL[c.correction_type] ?? c.correction_type}</TableCell>
                    <TableCell>{c.record_reference}</TableCell>
                    <TableCell>{c.current_value}</TableCell>
                    <TableCell>{c.proposed_value}</TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(c.status)}>{c.status.replace('_', ' ')}</Badge>
                    </TableCell>
                    <TableCell>
                      {c.created_at ? new Date(c.created_at).toLocaleString() : '-'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <RecordCorrectionDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </Card>
  );
}
