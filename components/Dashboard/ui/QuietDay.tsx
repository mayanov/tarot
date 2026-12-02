import React from 'react';
import { EmptyState } from './EmptyState';

// Today with no sessions: instead of an empty hour grid, the moon drawing and a line or two
// of text (the admin's empty state, at its largest).

/** the panel's content on a day with no sessions */
export const QuietDay: React.FC<{ note?: React.ReactNode; next?: React.ReactNode }> = ({ note, next }) => (
    <EmptyState art="moon" size="lg" title="No sessions today" note={note}
        extra={next && <p className="rounded-full bg-adm-hover px-3.5 py-1.5 text-[12.5px] text-text-subtle">{next}</p>} />
);

export default QuietDay;
