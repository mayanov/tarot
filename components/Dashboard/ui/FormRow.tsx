import React from 'react';

// One row of a popup's form (Add admin, Add event): its label at the left (above on a phone),
// the field, and a line under it.

/** a popup's title */
export const TITLE = 'font-serif';
/** the popup's buttons at the bottom, on a phone */
export const PHONE_FOOT = '!h-[36px] !rounded-[10px] !text-[14px]';
// the fields of Add booking: 32px tall, and on a phone 44px with the label above
const F = 'w-full h-[32px] rounded-lg border bg-surface-1 px-3 text-sm text-text-light placeholder:text-text-subtle focus:outline-none focus:ring-[3px] max-sm:h-[36px] max-sm:rounded-[10px] max-sm:text-[14px]';
const F_OK = 'border-adm-line-2 focus:border-lilac focus:ring-lilac/15';
const F_BAD = 'border-[#C2412D] ring-[3px] ring-[#C2412D]/15 focus:ring-[#C2412D]/15';

export const FormRow: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; note?: string; bad?: string }> = ({ id, label, note, bad, ...input }) => (
    <div className="grid sm:grid-cols-[6rem_minmax(0,1fr)] gap-x-3 py-1.5 max-sm:py-[7px]">
        <label htmlFor={id} className="whitespace-nowrap text-[13px] leading-[32px] text-text-subtle max-sm:text-[13px] max-sm:leading-normal max-sm:mb-1.5">{label}</label>
        <div className="min-w-0">
            <input id={id} className={`${F} ${bad ? F_BAD : F_OK}`} aria-invalid={bad ? true : undefined} aria-describedby={bad || note ? `${id}-note` : undefined} {...input} />
            {(bad || note) && <p id={`${id}-note`} role={bad ? 'alert' : undefined} className={`mt-1.5 text-[13px] max-sm:text-[12px] leading-[1.45] ${bad ? 'due-late-text' : 'text-text-subtle'}`}>{bad || note}</p>}
        </div>
    </div>
);

export default FormRow;
