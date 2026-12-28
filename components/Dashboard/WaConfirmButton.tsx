import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, CircleCheck, Wallet } from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import type { Booking } from '../../services/booking';
import { amountForBooking, fmtMoney, paidOwed } from './lib/format';
import { SOFT_BTN, PHONE_BTN } from './ui/Button';

// "Send confirmation" for a booking: opens Mayanov's own WhatsApp (app or web) on the
// customer's chat with the confirmation already typed, to send with one tap. An
// ordinary WhatsApp message, so it costs nothing and needs no Meta setup. The dashboard
// remembers when it was sent (POST /api/admin/bookings/:id/wa-confirmed).

/** The customer's number as WhatsApp links want it (0812… → 62812…), or '' */
export const waNumberOf = (contact?: string) => {
  const c = contact || '';
  // "WA: 0812…" from the form, or a bare number on an order typed in by hand
  const raw = (c.match(/WA:\s*([^·]+)/i) || [])[1] || (c.replace(/[^\s:·]+@[^\s·]+/g, '').match(/\+?\d[\d\s-]{7,}/) || [])[0] || '';
  let d = raw.replace(/\D/g, '');
  // "+81 90…" (global form: country code first) is kept as it is; a local number is Indonesian
  if (raw.trim().startsWith('+')) { /* already international */ }
  else if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return d.length >= 10 && d.length <= 15 ? d : '';
};

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

const scheduleOf = (b: Booking, id: boolean) => {
  if (!b.date || !b.time) return id ? 'Tanpa jadwal tetap, aku akan menghubungimu di sini' : 'No fixed time, I’ll message you here';
  const day = new Date(`${b.date}T12:00:00+07:00`).toLocaleDateString(id ? 'id-ID' : 'en-GB', {
    weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta',
  });
  const [h, m] = b.time.split(':').map(Number);
  return `${day} · ${b.time}–${hhmm(h * 60 + m + (b.durationMin > 0 ? b.durationMin : 60))} ${id ? 'WIB' : '(Jakarta time)'}`;
};

// the same amount the Sales and Revenue pages count (paid online → the exact charge)
const totalOf = (b: Booking) => { const a = amountForBooking(b); return a ? fmtMoney(a.amount, a.currency) : ''; };

export const confirmationText = (b: Booking) => {
  const id = b.market === 'ID';
  const first = (b.name || '').trim().split(/\s+/)[0] || (id ? 'kamu' : 'there');
  const service = (b.serviceName || '').split(' · ').filter((p) => !/^(Rp|\$)/i.test(p.trim())).join(' · ');
  const total = totalOf(b);
  const paid = b.paymentStatus === 'paid';
  // Konsultasi via Chat has no time: the customer sends their question and gets a voice note back
  const chat = b.serviceId === 'chat' || /via chat/i.test(b.serviceName || '');
  return id
    ? [
        `Halo ${first}, booking kamu di Mayanov Tarot sudah terkonfirmasi ✨`,
        '',
        `Layanan: ${service}`,
        chat ? null : `Jadwal: ${scheduleOf(b, true)}`,
        total ? `Total: ${total}${paid ? ' (lunas)' : ''}` : null,
        '',
        chat
          ? 'Silahkan drop konteks dan pertanyaannya, hasil akan aku jawab segera melalui voice note. Terima kasih! ☺️'
          : 'Kalo ada yang mau ditanya bisa langsung chat aja yaa. See you! ☺️',
      ].filter((l) => l !== null).join('\n')
    : [
        `Hi ${first}, your booking with Mayanov Tarot is confirmed ✨`,
        '',
        `Service: ${service}`,
        `When: ${scheduleOf(b, false)}`,
        total ? `Total: ${total}${paid ? ' (paid)' : ''}` : null,
        '',
        'If there’s anything you’d like to ask, just message me here. See you! ☺️',
      ].filter((l) => l !== null).join('\n');
};

// "Ask to pay": the total and how to pay it (BCA transfer, or the QRIS picture Mayanov
// sends right after, since a link can't carry an image), and to send the proof here
const BANK = { name: 'BCA', number: '2671708182', holder: 'Maya Noviana Andriana' };
export const paymentRequestText = (b: Booking) => {
  const id = b.market === 'ID';
  const first = (b.name || '').trim().split(/\s+/)[0] || (id ? 'kamu' : 'there');
  const service = (b.serviceName || '').split(' · ').filter((p) => !/^(Rp|\$)/i.test(p.trim())).join(' · ');
  const total = totalOf(b);
  const timed = !!(b.date && b.time);
  // an event with its DP in: what's asked for is the rest (pelunasan)
  const a = b.deposit ? amountForBooking(b) : null;
  const rest = a ? paidOwed(b).owed : 0;
  const restLine = a && rest > 0 ? (id ? `Pelunasan: ${fmtMoney(rest, a.currency)}` : `Balance due: ${fmtMoney(rest, a.currency)}`) : null;
  return id
    ? [
        `Halo ${first}, terima kasih sudah booking di Mayanov Tarot ✨`,
        '',
        `Layanan: ${service}`,
        timed ? `Jadwal: ${scheduleOf(b, true)}` : null,
        total ? `Total: ${total}` : null,
        restLine,
        '',
        'Pembayarannya bisa lewat:',
        `• Transfer ${BANK.name} ${BANK.number} a.n. ${BANK.holder}`,
        '• QRIS (gambarnya aku kirim di bawah ini)',
        '',
        'Kalau sudah, kirim bukti bayarnya di sini ya. Terima kasih! ☺️',
      ].filter((l) => l !== null).join('\n')
    : [
        `Hi ${first}, thank you for booking with Mayanov Tarot ✨`,
        '',
        `Service: ${service}`,
        timed ? `When: ${scheduleOf(b, false)}` : null,
        total ? `Total: ${total}` : null,
        restLine,
        '',
        'I’ll send the payment link right here. Once it’s paid, you’re all set! ☺️',
      ].filter((l) => l !== null).join('\n');
};

const sentLabel = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

// The QRIS sticker (public/payment-qris-full.jpg) as a PNG, the one picture type every
// browser can put on the clipboard. Made once, ahead of the click, so copying it is instant.
let qrisPromise: Promise<Blob> | null = null;
const qrisPng = (): Promise<Blob> => (qrisPromise ||= fetch('/payment-qris-full.jpg')
  .then((r) => { if (!r.ok) throw new Error('QRIS image'); return r.blob(); })
  .then((blob) => createImageBitmap(blob))
  .then((bmp) => new Promise<Blob>((resolve, reject) => {
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    c.toBlob((png) => (png ? resolve(png) : reject(new Error('QRIS png'))), 'image/png');
  }))
  .catch((e) => { qrisPromise = null; throw e; }));
/** puts the QRIS picture on the clipboard, to paste into the chat; true when it worked.
 *  Called straight from the click (browsers only allow it then), before WhatsApp opens. */
export const copyQris = (): Promise<boolean> => {
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return Promise.resolve(false);
    return navigator.clipboard.write([new ClipboardItem({ 'image/png': qrisPng() })]).then(() => true, () => false);
  } catch { return Promise.resolve(false); }
};

// the two messages: the payment request and the confirmation (as it always was)
const KIND = {
  pay: { text: paymentRequestText, path: 'wa-pay-asked', field: 'waPayAskSentAt', label: 'Ask to pay', hint: 'Total, BCA and QRIS (copied to paste)' },
  confirm: { text: confirmationText, path: 'wa-confirmed', field: 'waConfirmSentAt', label: 'Send confirmation', hint: 'Booked, with the date and total' },
} as const;
type Kind = keyof typeof KIND;
export type WaField = (typeof KIND)[Kind]['field'];
/** opens WhatsApp with the confirmation typed in (in the click, so it isn't blocked as a
 *  pop-up), then notes when it was sent; null when it couldn't be noted (WhatsApp still opened) */
export async function sendWaConfirmation(b: Booking): Promise<{ field: WaField; at: string } | null> {
  const number = waNumberOf(b.contact);
  if (!number) return null;
  const k = KIND.confirm;
  window.open(`https://api.whatsapp.com/send?phone=${number}&text=${encodeURIComponent(k.text(b))}`, '_blank', 'noopener');
  try {
    const token = localStorage.getItem('authToken');
    const r = await fetch(`/api/admin/bookings/${encodeURIComponent(b.id)}/${k.path}`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const data = await r.json().catch(() => ({}));
    return r.ok && data[k.field] ? { field: k.field, at: data[k.field] } : null;
  } catch { return null; }
}

/** One WhatsApp button: a click opens a little menu with the two messages, Ask to pay and
 *  Send confirmation (each says when it was last sent). Picking one opens Mayanov's
 *  WhatsApp on the customer's chat with it typed in, and remembers it was sent; Ask to pay
 *  also copies the QRIS picture to paste after it (onNote says whether that worked). The
 *  button itself shows the latest one sent. The menu is fixed to the screen, so a table
 *  that clips its rows doesn't cut it off. */
// direct 'pay': no menu, the button itself sends Ask to pay (Today's Not paid yet)
const WaConfirmButton: React.FC<{ b: Booking; onSent: (field: WaField, at: string) => void; onNote?: (text: string, kind: 'ok' | 'err') => void; compact?: boolean; direct?: 'pay' | 'confirm'; big?: boolean; short?: boolean; secondary?: boolean; withOpen?: boolean; iconOnly?: boolean; label?: string }> = ({ b, onSent, onNote, direct, big, short, secondary, withOpen, iconOnly, label }) => {
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const number = waNumberOf(b.contact);
  const paid = b.paymentStatus === 'paid';
  // have the QRIS ready before it's asked for
  useEffect(() => { if (menu && !paid) qrisPng().catch(() => { /* tried again on the click */ }); }, [menu, paid]);
  // closes on a click elsewhere, Escape, scrolling or resizing
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', close); window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true);
    };
  }, [menu]);
  if (!number) return null;

  const send = async (kind: Kind) => {
    const k = KIND[kind];
    setMenu(null);
    // the QRIS on the clipboard first (it has to start in the click, while this page has focus)
    if (kind === 'pay') {
      copyQris().then((ok) => {
        setQrFailed(!ok);
        onNote?.(ok ? 'QRIS copied: paste it in the chat after the message.' : 'Couldn’t copy the QRIS. Use “Copy QRIS”, then paste it in the chat.', ok ? 'ok' : 'err');
      });
    }
    // open WhatsApp first (in the click, so it isn't blocked as a pop-up), then record it
    // api.whatsapp.com rather than wa.me: wa.me's redirect garbles emoji into "�" on
    // WhatsApp Web and the desktop app
    window.open(`https://api.whatsapp.com/send?phone=${number}&text=${encodeURIComponent(k.text(b))}`, '_blank', 'noopener');
    setBusy(true);
    try {
      const token = localStorage.getItem('authToken');
      const r = await fetch(`/api/admin/bookings/${encodeURIComponent(b.id)}/${k.path}`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data[k.field]) onSent(k.field, data[k.field]);
    } catch { /* WhatsApp still opened; only the note is missing */ } finally { setBusy(false); }
  };

  const open = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (menu) { setMenu(null); return; }
    const r = btnRef.current!.getBoundingClientRect();
    const W = 288, H = (paid ? 112 : 172) + (withOpen ? 60 : 0);
    const up = r.bottom + H + 8 > window.innerHeight;
    setMenu({ top: up ? r.top - 6 : r.bottom + 6, left: Math.max(8, Math.min(r.right - W, window.innerWidth - W - 8)), up });
  };

  // the button shows the latest message sent: the confirmation, else the payment request
  const last = b.waConfirmSentAt ? `Confirmed ${sentLabel(b.waConfirmSentAt).split(',')[0]}`
    : b.waPayAskSentAt && !paid ? `Asked to pay ${sentLabel(b.waPayAskSentAt).split(',')[0]}` : '';
  // one message: an icon, its name with when it was last sent, and one quiet line on what it says
  const Item: React.FC<{ kind: Kind }> = ({ kind }) => {
    const k = KIND[kind];
    const at = b[k.field];
    const Icon = kind === 'pay' ? Wallet : CircleCheck;
    return (
      <button type="button" role="menuitem" onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); send(kind); }}
        className="w-full flex items-start gap-3 text-left px-3 py-2.5 rounded-lg hover:bg-adm-hover-2 focus-visible:bg-adm-hover-2 outline-none transition-colors">
        <span className={`mt-0.5 shrink-0 grid place-items-center w-7 h-7 rounded-full ${kind === 'pay' ? 'bg-coral/15 text-coral-deep' : 'bg-sage/15 text-sage'}`}>
          <Icon size={15} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold text-text-light">{k.label}</span>
            {at && <span className="text-[11px] text-text-subtle whitespace-nowrap">Sent {sentLabel(at).split(',')[0]}</span>}
          </span>
          <span className="block text-[12.5px] leading-snug text-text-subtle mt-0.5">{k.hint}</span>
        </span>
      </button>
    );
  };

  const qrRetry = qrFailed && (
    <button type="button" title="Copy the QRIS picture, to paste it in the chat"
      onClick={(e) => { e.stopPropagation(); copyQris().then((ok) => { setQrFailed(!ok); onNote?.(ok ? 'QRIS copied: paste it in the chat.' : 'Couldn’t copy the QRIS on this browser.', ok ? 'ok' : 'err'); }); }}
      className="inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-8 px-3 text-[13px] border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover">Copy QRIS</button>
  );
  // direct 'confirm': one button that sends the confirmation (Sales, for a paid booking)
  if (direct === 'confirm') return (
    <button type="button" disabled={busy} onClick={(e) => { e.stopPropagation(); send('confirm'); }}
      title="Opens WhatsApp with the confirmation typed in" className={SOFT_BTN}>
      <FaWhatsapp size={14} />{short ? 'Confirm' : 'Send confirmation'}
    </button>
  );
  if (direct === 'pay') {
    const asked = b.waPayAskSentAt ? `Asked ${sentLabel(b.waPayAskSentAt).split(',')[0]}` : '';
    const first = (b.name || '').trim().split(/\s+/)[0] || 'them';
    if (big) return (
      <span className="block">
        <button type="button" disabled={busy || paid} onClick={(e) => { e.stopPropagation(); send('pay'); }}
          title="Opens WhatsApp with the total, BCA and QRIS"
          className={secondary ? 'w-full h-[42px] inline-flex items-center justify-center gap-2 rounded-[10px] border border-adm-line-2 bg-surface-1 text-text-light px-4 text-[14px] font-semibold hover:bg-adm-hover transition-colors disabled:opacity-50'
            : 'w-full inline-flex items-center justify-center gap-2 rounded-xl bg-lilac text-white px-4 py-3 text-[14px] font-semibold hover:bg-lilac/90 transition-colors disabled:opacity-50'}>
          <FaWhatsapp size={16} />{secondary ? (asked ? 'Send payment details again' : 'Send payment details') : asked ? `Ask ${first} again` : `Ask ${first} to pay on WhatsApp`}
        </button>
        {asked && <span className="block mt-1.5 text-center text-[12.5px] text-text-subtle">{asked}</span>}
        {qrRetry && <span className="mt-1.5 flex justify-center">{qrRetry}</span>}
      </span>
    );
    return (
      <span className="inline-flex items-center gap-1.5">
        <button type="button" disabled={busy || paid} onClick={(e) => { e.stopPropagation(); send('pay'); }}
          title={asked ? `${asked} · click to ask again (opens WhatsApp with the total, BCA and QRIS)` : 'Opens WhatsApp with the total, BCA and QRIS'}
          aria-label={iconOnly ? (asked ? `${asked}, ask again on WhatsApp` : 'Ask to pay on WhatsApp') : undefined}
          className={label ? PHONE_BTN : iconOnly ? `inline-flex items-center justify-center h-8 w-8 rounded-lg border border-adm-line-2 bg-surface-1 hover:bg-adm-hover transition-colors disabled:opacity-50 ${asked ? 'text-text-subtle' : 'text-text-light'}`
            : asked && short ? 'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[13px] whitespace-nowrap text-text-subtle hover:text-text-light hover:bg-adm-hover transition-colors disabled:opacity-50' : SOFT_BTN}>
          {!label && <FaWhatsapp size={iconOnly ? 16 : 14} />}
          {/* once asked, still a real button ("Ask again"); the date it was asked shows beside it in the row */}
          {label || !iconOnly && (asked ? (short ? asked : 'Ask again') : short ? 'WhatsApp' : 'Ask to pay')}
        </button>
        {qrRetry}
      </span>
    );
  }

  // just the chat, nothing typed (to answer a question, send a voice note)
  const openChat = () => { setMenu(null); window.open(`https://api.whatsapp.com/send?phone=${number}`, '_blank', 'noopener'); };
  const trigger = big
    ? <button ref={btnRef} type="button" onClick={open} onMouseDown={(e) => e.stopPropagation()} disabled={busy} aria-haspopup="menu" aria-expanded={!!menu}
        title="Pick a message to send on WhatsApp"
        className={`w-full h-[42px] inline-flex items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-colors disabled:opacity-50 ${secondary ? 'border border-adm-line-2 bg-surface-1 text-text-light hover:bg-adm-hover' : 'bg-lilac text-white hover:bg-lilac/90'}`}>
        <FaWhatsapp size={16} />WhatsApp<ChevronDown size={14} className={`transition-transform ${menu ? 'rotate-180' : ''}`} />
      </button>
    : null;
  return (
    <>
      {trigger || <button ref={btnRef} type="button" onClick={open} onMouseDown={(e) => e.stopPropagation()} disabled={busy} aria-haspopup="menu" aria-expanded={!!menu}
        title={last ? `${last} · click to send a message` : 'Send a WhatsApp message: ask to pay, or the confirmation'}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12.5px] whitespace-nowrap transition-colors disabled:opacity-50 ${last ? 'text-text-subtle hover:text-text-light hover:bg-adm-hover-2' : 'border border-adm-line-2 text-text-light font-medium hover:bg-adm-hover-2'}`}>
        <span className={last ? '' : 'text-[#1fae55]'}><FaWhatsapp size={13} /></span>
        {last || 'WhatsApp'}
        <ChevronDown size={12} className={`transition-transform ${menu ? 'rotate-180' : ''}`} />
      </button>}
      {qrRetry}
      {menu && (
        <div role="menu" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}
          className="fixed z-[120] w-72 rounded-xl bg-surface-1 border border-adm-line-3 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.28)] overflow-hidden"
          style={{ top: menu.top, left: menu.left, transform: menu.up ? 'translateY(-100%)' : undefined }}>
          <div className="flex items-center gap-2 px-4 pt-3 pb-2 border-b border-adm-line text-[11px] font-semibold uppercase tracking-[0.1em] text-text-subtle">
            <span className="text-[#1fae55]"><FaWhatsapp size={13} /></span>
            <span className="truncate">Message {(b.name || '').trim().split(/\s+/)[0] || 'them'}</span>
          </div>
          <div className="p-1.5">
            {withOpen && (
              <button type="button" role="menuitem" onMouseDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); openChat(); }}
                className="w-full flex items-start gap-3 text-left px-3 py-2.5 rounded-lg hover:bg-adm-hover-2 focus-visible:bg-adm-hover-2 outline-none transition-colors">
                <span className="mt-0.5 shrink-0 grid place-items-center w-7 h-7 rounded-full bg-[#25D366]/15 text-[#1fae55]"><FaWhatsapp size={15} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-text-light">Open the chat</span>
                  <span className="block text-[12.5px] leading-snug text-text-subtle mt-0.5">Nothing typed: to answer, or send a voice note</span>
                </span>
              </button>
            )}
            {!paid && <Item kind="pay" />}
            <Item kind="confirm" />
          </div>
        </div>
      )}
    </>
  );
};

export default WaConfirmButton;
