import React from 'react';
import { FaWhatsapp } from 'react-icons/fa';

// The one WhatsApp button (the board 'One WhatsApp button'): always green with a near-black logo
// and word, the logo first. It means one thing: this opens WhatsApp. Its word is one of Reply,
// Ask to pay, Ask again, Confirm, or WhatsApp when it just opens the chat.
const GREEN = 'border border-[#25D366] bg-[#25D366] text-[#1F1A2B] font-semibold whitespace-nowrap hover:border-[#1FBE5B] hover:bg-[#1FBE5B] transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-lilac focus-visible:ring-offset-2';
const ROW = 'inline-flex items-center justify-center';

/** on the computer: 32px tall, everywhere */
export const WA_BTN = `${ROW} gap-1.5 h-[32px] px-[12px] rounded-[8px] text-[13px] max-sm:h-[32px] max-sm:text-[13px] ${GREEN}`;
/** the logo alone, only beside another button in a table */
export const WA_ICON_BTN = `${ROW} h-[32px] w-[32px] shrink-0 rounded-[8px] ${GREEN}`;
/** the full width of its place in a popup: 32px on the computer, 40px on a phone */
export const WA_WIDE_BTN = `${ROW} w-full gap-2 h-[32px] px-[12px] rounded-[8px] text-[13px] max-sm:h-[36px] max-sm:rounded-[10px] max-sm:text-[14px] ${GREEN}`;
/** in a list on a phone: 36px tall, 44px to tap (as PHONE_BTN) */
export const WA_PHONE_BTN = `relative ${ROW} gap-1.5 h-[32px] min-w-[62px] px-2.5 shrink-0 rounded-[8px] text-[14px] max-sm:text-[13px] ${GREEN} before:content-[''] before:absolute before:inset-x-0 before:-inset-y-1.5`;

/** the logo; marked, so a list that hides its buttons' icons keeps this one */
export const WaLogo: React.FC<{ size?: number }> = ({ size = 14 }) => <FaWhatsapp data-wa="" aria-hidden size={size} className="shrink-0" />;
