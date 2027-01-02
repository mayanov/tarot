import { fmtShort, fmtDate } from './lib/format';
import React, { useEffect, useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';
import { RowMenu, type RowMenuItem } from './ui/RowMenu';
import PaperPopup from './PaperPopup';
import type { Booking } from '../../services/booking';
import {
    type Paper, type Bank, type PaperType, TYPE_WORD, loadPapersShared, papersOfBooking, paperState, paperForBooking,
    amountOf, askOf, money, paperPdf, fileName,
} from './lib/papers';

// A booking's papers, in its details popup: the quotation, invoice and receipts made for it
// (from the booking, and the ones made from those), each to open or download, and the next
// one to make from "+ Add" in the heading (quotation, invoice or receipt), which opens the paper
// popup over this one, filled in (the board 'Quotes, invoices and receipts, cleaner'). Uses the admin's one copy of the papers, so it adds no reads of its own.
// Nothing here changes the booking.

const BookingPapers: React.FC<{ b: Booking; onLeave?: () => void }> = ({ b }) => {
    const [all, setAll] = useState<Paper[] | null>(null);
    const [bank, setBank] = useState<Bank | null>(null);
    const [failed, setFailed] = useState(false);
    const [popup, setPopup] = useState<{ start: Paper; type: PaperType } | null>(null);

    useEffect(() => {
        let off = false;
        loadPapersShared().then((r) => { if (!off) { setAll(r.papers); setBank(r.bank); } }).catch(() => { if (!off) setFailed(true); });
        return () => { off = true; };
    }, [b.id]);

    const go = (p: Paper) => setPopup({ start: p, type: p.type });
    const download = async (x: Paper) => {
        const url = URL.createObjectURL(await paperPdf(x, x.no!, bank, all || []));
        const a = Object.assign(document.createElement('a'), { href: url, download: fileName(x, x.no!) });
        document.body.appendChild(a); a.click(); a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };

    const mine = all ? papersOfBooking(b.id, all).sort((x, y) => (x.createdAt || '').localeCompare(y.createdAt || '')) : [];
    const quote = [...mine].reverse().find((x) => x.type === 'quotation');

    // as the board "Booking detail, documents": a box titled Documents with "+ Add ▾" (the
    // same 3 choices every time, each filled in from the paper before it when there is one,
    // else from the booking), then only the documents that exist, one row each: what it is,
    // its date, the amount and Download. Click a row to open it.
    const makeItems: RowMenuItem[] = all ? [
        // (an invoice: paid so far from the booking and its receipts; it asks for the DP until one's paid, then the final payment)
        ...(['quotation', 'invoice', 'receipt'] as PaperType[]).map((t) => ({ label: TYPE_WORD[t], onSelect: () => go(paperForBooking(b, t, all)) })),
    ] : [];
    const receipts = mine.filter((x) => x.type === 'receipt');
    const name = (x: Paper) => {
        if (x.type === 'invoice') return askOf(x) === 'dp' ? 'Invoice, down payment' : askOf(x) === 'final' ? 'Invoice, final payment' : 'Invoice';
        if (x.type !== 'receipt') return TYPE_WORD[x.type];
        if (paperState(x, all || []) === 'dp') return 'Receipt, down payment';
        return receipts.length > 1 || (x.paidBefore || 0) > 0 ? 'Receipt, final payment' : 'Receipt, full payment';
    };
    // every invoice (a DP one and a final one), each followed by its receipts
    const invoices = mine.filter((x) => x.type === 'invoice');
    const ordered = [quote, ...invoices.flatMap((inv) => [inv, ...receipts.filter((r) => r.fromId === inv.id)]),
        ...receipts.filter((r) => !invoices.some((inv) => inv.id === r.fromId))].filter(Boolean) as Paper[];

    return (
        <div className="px-5 sm:px-6 pb-4 max-sm:px-4 max-sm:py-2.5">
            <div className="rounded-[14px] border border-adm-line-2 px-[18px] pt-2.5 pb-1.5 max-sm:border-0 max-sm:rounded-none max-sm:p-0">
                <div className="flex items-center justify-between h-6 max-sm:h-[26px]">
                    <span className="text-[12px] font-semibold text-text-subtle max-sm:text-[14px] max-sm:font-bold max-sm:text-text-light">Documents</span>
                    {all && <RowMenu label="Add a document" trigger={<>+ Add <ChevronDown size={13} /></>} items={makeItems} />}
                </div>
                {failed ? <p className="py-2 text-[13.5px] max-sm:text-[12.5px] text-text-subtle">Couldn’t load the documents just now.</p>
                    : !all ? <p className="py-2 text-[13.5px] max-sm:text-[12.5px] text-text-subtle">Loading…</p>
                    : ordered.length > 0 && <div className="divide-y divide-adm-line">{ordered.map((x) => (
                        <div key={x.id}>
                        {/* on a phone: what it is over its date, the amount, a download icon (the board 'Admin on mobile') */}
                        <div role="button" tabIndex={0} onClick={() => go(x)} onKeyDown={(e) => { if (e.key === 'Enter') go(x); }}
                            className="sm:hidden flex items-center gap-3 min-h-[50px] py-1 tabular-nums cursor-pointer">
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[15px] max-sm:text-[14px] font-semibold text-text-light">{name(x)}</span>
                                <span className="block text-[13.5px] max-sm:text-[12.5px] text-text-subtle">{fmtDate(x.issued)}</span>
                            </span>
                            <span className="shrink-0 text-[15px] max-sm:text-[14px] text-text-light">{fmtShort(amountOf(x), x.currency)}</span>
                            <button type="button" onClick={(e) => { e.stopPropagation(); download(x); }} aria-label={`Download ${TYPE_WORD[x.type].toLowerCase()} ${x.no}`}
                                className="relative shrink-0 grid place-items-center w-[36px] h-[36px] rounded-[9px] border border-adm-line-2 bg-surface-1 text-text-light before:content-[''] before:absolute before:-inset-1"><Download size={16} /></button>
                        </div>
                        <div role="button" tabIndex={0} onClick={() => go(x)} onKeyDown={(e) => { if (e.key === 'Enter') go(x); }} title="Open it"
                            className="max-sm:hidden grid grid-cols-[minmax(0,1fr)_120px_140px_96px] items-center h-[46px] text-[14px] text-text-light tabular-nums cursor-pointer hover:text-lilac">
                            <span className="truncate">{name(x)}</span>
                            <span className="whitespace-nowrap">{fmtDate(x.issued)}</span>
                            <span className="whitespace-nowrap text-right pr-5">{money(amountOf(x), x.currency)}</span>
                            <button type="button" onClick={(e) => { e.stopPropagation(); download(x); }} aria-label={`Download ${TYPE_WORD[x.type].toLowerCase()} ${x.no}`}
                                className="w-full h-8 rounded-lg border border-adm-line-2 bg-surface-1 text-[13px] max-sm:text-[12px] font-semibold text-text-light hover:bg-adm-hover">Download</button>
                        </div>
                        </div>
                    ))}</div>}
            </div>
            {popup && all && <PaperPopup start={popup.start} type={popup.type} papers={all} bank={bank} onClose={() => setPopup(null)}
                onSaved={(x) => { setAll((l) => [x, ...(l || []).filter((y) => y.id !== x.id)]); setPopup(null); }} />}
        </div>
    );
};

export default BookingPapers;
