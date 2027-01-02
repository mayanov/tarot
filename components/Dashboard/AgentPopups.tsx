import React, { useEffect, useRef, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import Dialog from './ui/Dialog';
import Button from './ui/Button';
import Dropdown, { FIELD_BOX } from './ui/Dropdown';
import DateField from './ui/DateField';
import { PHONE_FOOT, TITLE } from './ui/FormRow';
import { RowMenu } from './ui/RowMenu';
import { AgentAsk, AgentItem, AgentList, askAgent, changeAgent, writeAgain } from '../../services/agent';
import { KIND_COLOR, LINES, TIMES, kindOf, plusDays, today } from './lib/agent';
import { drawPicture, pictureCount, pictureFiles, savePictures } from './lib/agentPicture';

const LABEL = 'block mb-1.5 text-[13px] text-text-subtle max-sm:text-[13px]';
const AREA = 'w-full rounded-[8px] border border-adm-line-2 bg-surface-1 px-[11px] py-2 text-[14px] leading-[1.55] text-text-light placeholder:text-text-subtle focus:border-lilac focus:outline-none max-sm:rounded-[10px] max-sm:text-[14px]';
const BODY = 'px-5 sm:px-6 py-5 max-sm:px-4 max-sm:py-3.5';

/** the pictures as they will be saved, drawn again shortly after their words change: the one
 *  chosen, large, and all of them small under it */
const Pictures: React.FC<{ item: AgentItem; at: number; onPick: (n: number) => void }> = ({ item, at, onPick }) => {
    const many = pictureCount(item);
    const [src, setSrc] = useState<string[]>([]);
    const [failed, setFailed] = useState(false);
    const drawn = useRef<string[]>([]);
    const wants = Array.from({ length: many }, (_, n) => JSON.stringify(item.slides ? [item.slides[n], n === many - 1] : [item.kind, item.sky, item.big, item.small]));
    useEffect(() => {
        let on = true;
        const t = window.setTimeout(async () => {
            for (const n of [at, ...wants.keys()]) {
                if (drawn.current[n] === wants[n]) continue;
                try {
                    const url = (await drawPicture(item, n)).toDataURL('image/jpeg', 0.85);
                    if (!on) return;
                    drawn.current[n] = wants[n];
                    setSrc((x) => { const y = [...x]; y[n] = url; return y.slice(0, many); });
                    setFailed(false);
                } catch { if (on) setFailed(true); return; }
            }
        }, drawn.current.length ? 250 : 0);
        return () => { on = false; window.clearTimeout(t); };
    }, [wants.join()]); // eslint-disable-line react-hooks/exhaustive-deps
    const words = (n: number) => (item.slides ? item.slides[n].text : [item.big, item.small]).filter(Boolean).join('. ');
    const shape = item.kind === 'story' ? 'aspect-[9/16] w-[250px] max-sm:w-[190px]' : 'aspect-[4/5] w-[340px] max-sm:w-[272px]';
    return (
        <div className="shrink-0 max-sm:mx-auto">
            <div className={`rounded-[10px] overflow-hidden bg-[#E9E4F0] ${shape}`}>
                {failed ? <p className="p-4 text-[13px] max-sm:text-[12px] text-[#1F1A2B]">The picture couldn’t be drawn. Close this and open it again.</p>
                    : src[at] && <img src={src[at]} alt={words(at)} className="block w-full h-full object-cover" />}
            </div>
            {many > 1 && (
                <div role="group" aria-label="Images" className="mt-3.5 flex gap-2 max-sm:justify-center">
                    {wants.map((_, n) => (
                        <button key={n} type="button" aria-label={`Image ${n + 1}`} aria-pressed={n === at} onClick={() => onPick(n)}
                            className={`aspect-[4/5] w-[79px] max-sm:w-[56px] rounded-[8px] overflow-hidden bg-[#E9E4F0] ${n === at ? 'outline outline-2 outline-offset-2 outline-[rgb(var(--adm-accent))]' : ''}`}>
                            {src[n] && <img src={src[n]} alt="" className="block w-full h-full object-cover" />}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

/** one line of words on a picture: it grows with its text, and has no line breaks */
const WordLine: React.FC<{ label: string; value: string; max: number; disabled: boolean; onChange: (v: string) => void }> = ({ label, value, max, disabled, onChange }) => {
    const el = useRef<HTMLTextAreaElement>(null);
    useEffect(() => { const e = el.current; if (e) { e.style.height = '0'; e.style.height = `${e.scrollHeight + 2}px`; } }, [value]);
    return <textarea ref={el} rows={1} aria-label={label} value={value} maxLength={max} disabled={disabled} onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))} className={`${AREA} block resize-none overflow-hidden !py-[5px]`} />;
};

/** one draft: read it, change it, decide */
export const AgentReview: React.FC<{
    item: AgentItem;
    onList: (d: AgentList) => void;
    onClose: () => void;
    showToast: (message: string, type: 'success' | 'error') => void;
}> = ({ item, onList, onClose, showToast }) => {
    const of = (x: AgentItem) => ({ big: x.big || '', small: x.small || '', caption: x.caption || '', day: x.day || '', time: x.time || '19:00', slides: x.slides?.map((s) => s.text) });
    const [at, setAt] = useState(0); // the picture shown large
    const [v, setV] = useState(of(item));
    const [busy, setBusy] = useState<'' | 'again' | 'save'>('');
    const [error, setError] = useState('');
    const set = (k: Exclude<keyof typeof v, 'slides'>) => (e: { target: { value: string } }) => { setError(''); setV((x) => ({ ...x, [k]: e.target.value })); };
    const social = item.kind !== 'seo';
    const waiting = item.status === 'waiting', planned = item.status === 'planned';
    const was = of(item);
    const dirty = social && (Object.keys(was) as (keyof typeof v)[]).some((k) => JSON.stringify(v[k]) !== JSON.stringify(was[k]));
    const setLine = (line: number, text: string) => { setError(''); setV((x) => ({ ...x, slides: x.slides?.map((s, n) => (n === at ? s.map((l, i) => (i === line ? text : l)) : s)) })); };
    // the draft with the words as they are now
    const now: AgentItem = { ...item, big: v.big, small: v.small, slides: item.slides?.map((s, n) => ({ ...s, text: v.slides?.[n] || s.text })) };
    const many = pictureCount(item);

    const run = async (what: 'again' | 'save', job: () => Promise<AgentList>, after?: (d: AgentList) => void) => {
        setBusy(what); setError('');
        try { const d = await job(); onList(d); after?.(d); }
        catch (e) { setError(e instanceof Error ? e.message : 'It didn’t work this time. Try again.'); }
        setBusy('');
    };
    const decide = (status: AgentItem['status'], said: string) => run('save',
        () => changeAgent(item.id, status === 'skipped' || !social ? { status } : { ...v, status }),
        () => { showToast(said, 'success'); onClose(); });
    const save = () => run('save', () => changeAgent(item.id, v), (d) => { if (d.item) setV(of(d.item)); showToast('Saved.', 'success'); });
    const again = (other = false) => {
        if (dirty && !window.confirm('Write it again? Your changes to this draft will be replaced.')) return;
        run('again', () => writeAgain(item.id, other), (d) => { if (d.item) { setAt(0); setV(of(d.item)); } });
    };
    const copy = async (text: string, said: string) => {
        try { await navigator.clipboard.writeText(text); showToast(said, 'success'); }
        catch { setError('Copying didn’t work. Select the text and copy it yourself.'); }
    };
    const savePicture = async () => {
        // (made as soon as they change, so a phone's share sheet can open right on the tap)
        try { await savePictures(files.current?.key === JSON.stringify(now) ? files.current.list : await pictureFiles(now, `mayanov-${item.kind}-${v.day}`)); }
        catch (e) { setError(e instanceof Error ? e.message : 'The picture couldn’t be made. Try again.'); }
    };

    const files = useRef<{ key: string; list: File[] } | null>(null);
    const ready = planned && social ? JSON.stringify(now) : '';
    useEffect(() => {
        if (!ready) return;
        const t = window.setTimeout(() => { pictureFiles(JSON.parse(ready), `mayanov-${item.kind}-${v.day}`).then((list) => { files.current = { key: ready, list }; }).catch(() => { /* the button tries again */ }); }, 600);
        return () => window.clearTimeout(t);
    }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

    // the buttons: what's less used on the left, the decision on the right
    const buttons = (phone: boolean) => {
        const c = phone ? PHONE_FOOT : '';
        const b = (label: React.ReactNode, onClick: () => void, main = false) => (
            <Button type="button" size="sm" variant={main ? 'primary' : 'secondary'} disabled={!!busy} onClick={onClick} className={c}>{label}</Button>
        );
        const gap = !phone && <span className="flex-1" />;
        if (waiting) return <>{b('Skip', () => decide('skipped', 'Skipped.'))}{social && (phone && item.kind === 'post'
            ? <RowMenu label="More" items={[{ label: 'Write again', onSelect: () => again(), disabled: !!busy }, { label: 'Try another kind', onSelect: () => again(true), disabled: !!busy }]} />
            : <>{b(busy === 'again' ? 'Writing…' : 'Write again', () => again())}{item.kind === 'post' && b('Try another kind', () => again(true))}</>)}{gap}{b('Approve', () => decide('planned', 'Approved. It’s under Planned.'), true)}</>;
        if (planned && social) {
            return <>{dirty ? b('Save', save) : b('Skip', () => decide('skipped', 'Skipped.'))}{gap}
                {b(<><Download size={14} />{phone ? (many > 1 ? 'Pictures' : 'Picture') : many > 1 ? `Download ${many} pictures` : 'Download picture'}</>, savePicture)}
                {item.kind === 'post' && b(<><Copy size={14} />{phone ? 'Caption' : 'Copy caption'}</>, () => copy(v.caption, 'Caption copied.'))}
                {b('Posted', () => decide('done', 'Marked as posted.'), true)}</>;
        }
        if (planned) return <>{b('Skip', () => decide('skipped', 'Skipped.'))}{gap}{b(<><Copy size={14} />Copy for Claude</>, () => copy(`Please make this SEO change on staging.\n\n${item.title}\n${item.found}\n\n${item.change}`, 'Copied. Paste it in the project chat.'))}{b('Done', () => decide('done', 'Marked as done.'), true)}</>;
        return <>{gap}{b('Not done yet', () => decide('planned', 'Back under Planned.'))}</>;
    };
    const locked = item.status === 'done' || !!busy;

    return (
        <Dialog size={social ? 'page' : 'wide'} phoneFit onClose={onClose} label={item.title}
            eyebrow={<span className="inline-flex items-center gap-2 font-normal text-[13px] max-sm:text-[12px]"><span aria-hidden className="w-2.5 h-2.5 rounded-full" style={{ background: KIND_COLOR[item.kind] }} />{kindOf(item)}</span>}
            title={<span className={TITLE}>{item.title}</span>} footer={buttons(false)} phoneFooter={buttons(true)}>
            {social ? (
                <div className={`${BODY} flex gap-6 max-sm:flex-col max-sm:gap-4`}>
                    <Pictures item={now} at={Math.min(at, many - 1)} onPick={setAt} />
                    <div className="min-w-0 flex-1 flex flex-col gap-4">
                        {v.slides ? (
                            <div role="group" aria-label={many > 1 ? `Words on image ${at + 1}` : 'Words on the picture'}>
                                <span className={LABEL}>{many > 1 ? `Words on image ${at + 1}` : 'Words on the picture'}</span>
                                <div className="space-y-2">
                                    {v.slides[Math.min(at, many - 1)].map((line, n) => <WordLine key={`${at}-${n}`} label={`Line ${n + 1}`} value={line} max={LINES[item.slides![at].t][n]} disabled={locked} onChange={(t) => setLine(n, t)} />)}
                                </div>
                            </div>
                        ) : <div>
                            <label htmlFor="ag-big" className={LABEL}>On the picture</label>
                            <input id="ag-big" value={v.big} maxLength={60} disabled={locked} onChange={set('big')} className={FIELD_BOX} />
                            <input aria-label="Small line on the picture" value={v.small} maxLength={90} disabled={locked} onChange={set('small')} className={`${FIELD_BOX} mt-2`} />
                        </div>}
                        {item.kind === 'post' && (
                            <div className="sm:flex-1 flex flex-col">
                                <label htmlFor="ag-caption" className={LABEL}>Caption</label>
                                <textarea id="ag-caption" value={v.caption} maxLength={2200} disabled={locked} onChange={set('caption')} className={`${AREA} flex-1 min-h-[190px] resize-y`} />
                            </div>
                        )}
                        <div className="grid grid-cols-2 gap-3">
                            <div><span className={LABEL}>Date</span><DateField aria-label="Date" value={v.day} disabled={locked} onChange={set('day')} className={FIELD_BOX} /></div>
                            <div><span className={LABEL}>Time</span>
                                {locked ? <div className={`${FIELD_BOX} flex items-center`}>{v.time}</div>
                                    : <Dropdown label="Time" value={v.time} onChange={(t) => setV((x) => ({ ...x, time: t }))} options={[...new Set([...TIMES, v.time])].sort().map((t) => ({ value: t, label: t }))} />}</div>
                        </div>
                        {busy === 'again' && <p role="status" className="text-[13px] max-sm:text-[12px] text-text-subtle">Writing three versions and keeping the best. This takes up to a minute.</p>}
                        {error && <p role="alert" className="text-[13px] max-sm:text-[12px] due-late-text">{error}</p>}
                    </div>
                </div>
            ) : (
                <div className={`${BODY} space-y-4 text-[14px] leading-[1.6] text-text-light max-sm:text-[14px]`}>
                    <div><h3 className={LABEL}>What I found</h3><p>{item.found}</p></div>
                    <div><h3 className={LABEL}>What changes</h3><p className="whitespace-pre-line">{item.change}</p></div>
                    {item.status !== 'done' && <p className="text-text-subtle">{waiting ? 'Approving changes nothing yet. Claude makes the change, and you check it on staging.' : 'Copy it and paste it in the project chat. Claude makes the change, and you check it on staging.'}</p>}
                    {error && <p role="alert" className="text-[13px] max-sm:text-[12px] due-late-text">{error}</p>}
                </div>
            )}
        </Dialog>
    );
};

const KINDS: [AgentAsk['kind'], string, string][] = [
    ['post', 'Instagram post', 'Why it’s fine to ask the same question twice'],
    ['campaign', 'Campaign', 'Valentine: 4 posts about love readings, warm and a bit funny'],
    ['seo', 'SEO', 'Help people looking for a tarot reader for events find me'],
];
const SHAPES: [AgentAsk['shape'], string][] = [['', 'Agent chooses'], ['one', 'One image'], ['several', 'Several images'], ['story', 'Story']];
/** Ask for something: what, what it's about and when */
export const AgentAskPopup: React.FC<{ onClose: () => void; onMade: (d: AgentList) => void }> = ({ onClose, onMade }) => {
    const [ask, setAsk] = useState<AgentAsk>({ kind: 'post', shape: '', about: '', from: plusDays(today(), 1), to: plusDays(today(), 14) });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = (x: Partial<AgentAsk>) => { setError(''); setAsk((a) => ({ ...a, ...x })); };
    const make = async () => {
        if (!ask.about.trim()) { setError('Say what it’s about.'); return; }
        setBusy(true); setError('');
        try { onMade(await askAgent(ask)); }
        catch (e) { setError(e instanceof Error ? e.message : 'It didn’t work this time. Try again.'); setBusy(false); }
    };
    const choice = (on: boolean, label: string, pick: () => void) => (
        <button key={label} type="button" aria-pressed={on} disabled={busy} onClick={pick}
            className={`h-[38px] max-sm:h-[36px] px-1 rounded-[8px] text-[14px] max-sm:text-[13px] font-semibold whitespace-nowrap transition-colors ${on ? 'bg-lilac/10 text-lilac shadow-[inset_0_0_0_2px_rgb(var(--adm-accent))]' : 'bg-surface-1 text-text-light shadow-[inset_0_0_0_1px_var(--adm-line-2)] hover:bg-adm-hover'}`}>{label}</button>
    );
    const buttons = (c = '') => <>
        <Button type="button" variant="secondary" size="sm" className={c} onClick={onClose}>Cancel</Button>
        <Button type="button" size="sm" className={c} disabled={busy} onClick={make}>{busy ? 'Writing, up to a minute…' : 'Make drafts'}</Button>
    </>;
    return (
        <Dialog size="wide" phoneFit onClose={onClose} label="Ask for something" title={<span className={TITLE}>Ask for something</span>} footer={buttons()} phoneFooter={buttons(PHONE_FOOT)}>
            <div className={`${BODY} space-y-4`}>
                <div role="group" aria-label="What to make" className="grid grid-cols-3 gap-2">
                    {KINDS.map(([id, label]) => choice(ask.kind === id, label, () => set({ kind: id })))}
                </div>
                <div>
                    <label htmlFor="ask-about" className={LABEL}>What is it about?</label>
                    <textarea id="ask-about" autoFocus rows={3} maxLength={600} disabled={busy} value={ask.about} placeholder={KINDS.find((k) => k[0] === ask.kind)![2]} onChange={(e) => set({ about: e.target.value })} className={`${AREA} block resize-y`} />
                </div>
                {ask.kind !== 'seo' && (
                    <div>
                        <span className={LABEL}>How it looks</span>
                        <div role="group" aria-label="How it looks" className="grid grid-cols-4 max-sm:grid-cols-2 gap-2">{SHAPES.map(([id, label]) => choice(ask.shape === id, label, () => set({ shape: id })))}</div>
                    </div>
                )}
                {ask.kind !== 'seo' && (
                    <div className="grid grid-cols-2 gap-3">
                        <div><span className={LABEL}>{ask.kind === 'post' ? 'Date' : 'From'}</span><DateField aria-label={ask.kind === 'post' ? 'Date' : 'From'} min={today()} value={ask.from} disabled={busy} onChange={(e) => set({ from: e.target.value })} className={FIELD_BOX} /></div>
                        {ask.kind === 'campaign' && <div><span className={LABEL}>To</span><DateField aria-label="To" min={ask.from} value={ask.to} disabled={busy} onChange={(e) => set({ to: e.target.value })} className={FIELD_BOX} /></div>}
                    </div>
                )}
                {error && <p role="alert" className="text-[13px] max-sm:text-[12px] due-late-text">{error}</p>}
            </div>
        </Dialog>
    );
};
