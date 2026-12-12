import { startsBeforeRecording } from '@/models/activeTime';
import { formatDate } from '@/utils/date';

/**
 * Says when the graph begins before recording did, so its empty start is not
 * read as "nobody came".
 */
export function RecordingNote({ from, recordingSince }: { from: string; recordingSince: string | null }) {
  if (recordingSince === null) {
    return (
      <p className="text-caption text-text-tertiary">
        Nothing has been recorded yet. Time appears here as people use FinMatrix.
      </p>
    );
  }
  if (!startsBeforeRecording({ from, recordingSince })) return null;
  return (
    <p className="text-caption text-text-tertiary">Recorded since {formatDate(recordingSince)}.</p>
  );
}
