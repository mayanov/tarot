import React, { useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { fmtDate } from '../lib/format';

// A form's date, written as everywhere in the admin ("28 Dec 26"), not the way the computer
// writes it. It's the computer's own date field underneath: a click opens its calendar, and
// typing numbers shows it to type in.
const DateField: React.FC<Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>> = ({ className = '', value, ...rest }) => {
    const [typing, setTyping] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    return (
        <span className={`relative flex items-center justify-between gap-2 cursor-pointer tabular-nums whitespace-nowrap focus-within:!border-lilac ${className}`}>
            <span aria-hidden className={`truncate ${value ? '' : 'text-text-subtle'}`}>{value ? fmtDate(String(value)) : 'Choose a day'}</span>
            <CalendarDays aria-hidden size={15} className="shrink-0 text-text-subtle" />
            <input ref={input} type="date" value={value} {...rest}
                onClick={() => { if (!typing) try { input.current?.showPicker(); } catch { /* it opens by itself */ } }}
                onKeyDown={(e) => { if (/^\d$/.test(e.key) || e.key.startsWith('Arrow')) setTyping(true); }}
                onBlur={() => setTyping(false)}
                className={`absolute inset-0 w-full h-full px-[11px] border-0 rounded-[inherit] bg-surface-1 text-inherit outline-none cursor-pointer ${typing ? '' : 'opacity-0'}`} />
        </span>
    );
};

export default DateField;
