import React from 'react';
import { Search } from 'lucide-react';

// Shared form-control styling for the admin dashboard. One focus treatment
// (border-lilac, no ring) so inputs/selects stop drifting between files.
const CONTROL = 'rounded-lg border border-adm-line-2 bg-bg-dark text-sm text-text-light focus:border-lilac focus:outline-none';

// Text input with a leading search icon.
export const SearchInput: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className = '', ...rest }) => (
    <div className="relative flex-1">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-subtle max-sm:w-[19px] max-sm:h-[19px]" />
        {/* (on a phone: 44px tall, easy to tap) */}
        <input className={`w-full h-8 pl-9 pr-3 py-0 max-sm:h-[36px] max-sm:pl-10 max-sm:rounded-[10px] ${CONTROL} ${className}`} {...rest} />
    </div>
);

export { CONTROL };
