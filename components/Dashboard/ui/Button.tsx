import React from 'react';

// Standard admin button. Kills the ~11 ad-hoc bg-lilac variants that had drifted
// across rounded/size/weight/shadow. Use `variant` + `size`; pass className only for layout.
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

const VARIANT: Record<Variant, string> = {
    primary: 'bg-lilac text-white hover:bg-lilac/90',
    secondary: 'border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover',
    ghost: 'text-text-subtle hover:text-text-light hover:bg-adm-hover',
    danger: 'border border-coral/40 bg-surface-1 text-coral-deep hover:bg-coral/10',
};
const SIZE: Record<Size, string> = {
    sm: 'h-[32px] px-[12px] text-[13px] max-sm:h-[36px] max-sm:text-[14px] max-sm:rounded-[10px]',
    md: 'h-9 px-4 text-[13.5px] max-sm:h-[36px] max-sm:text-[14px] max-sm:rounded-[10px]',
};

interface Props extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: Variant;
    size?: Size;
}

const Button: React.FC<Props> = ({ variant = 'primary', size = 'md', className = '', children, ...rest }) => (
    <button
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT[variant]} ${SIZE[size]} ${className}`}
        {...rest}
    >
        {children}
    </button>
);

// The one standard look for buttons across the admin (as on a customer's popup): white with a
// thin border, rounded corners, a dark word. A row's action (Reply on WhatsApp, Send by email,
// Ask to pay, Mark paid) uses it too; the page's one main action is Button variant primary.
// (px, not rem: the admin's text is scaled to 90%, which made h-8 29px instead of 32)
// (on a phone every button is 44px tall, easy to tap: the board 'Admin on mobile')
export const BTN = 'inline-flex items-center justify-center gap-1.5 h-[32px] px-[12px] rounded-[8px] border border-adm-line-2 bg-surface-1 text-[13px] font-semibold text-text-light whitespace-nowrap hover:bg-adm-hover transition-colors disabled:opacity-50 max-sm:h-[36px] max-sm:text-[14px] max-sm:rounded-[10px]';
// a row's one button on a phone: drawn 36px tall and light (14px word), but 44px to tap (the
// invisible ::before reaches 4px above and below); the board 'Admin on mobile', compact
export const PHONE_BTN = "relative inline-flex items-center justify-center gap-1.5 h-[32px] min-w-[62px] px-2.5 shrink-0 rounded-[8px] border border-adm-line-2 bg-surface-1 text-[14px] max-sm:text-[13px] font-semibold text-text-light whitespace-nowrap active:bg-adm-hover transition-colors disabled:opacity-50 before:content-[''] before:absolute before:inset-x-0 before:-inset-y-1.5";
export const SOFT_BTN = BTN;

// Circular icon-only button (the refresh control pattern).
export const IconButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className = '', children, ...rest }) => (
    <button
        className={`grid place-items-center w-[32px] h-[32px] max-sm:w-[36px] max-sm:h-[36px] max-sm:rounded-[10px] rounded-lg border border-adm-line-2 bg-surface-1 text-text-subtle hover:text-text-light hover:bg-adm-hover transition-colors focus:outline-none disabled:opacity-50 ${className}`}
        {...rest}
    >
        {children}
    </button>
);

export default Button;
