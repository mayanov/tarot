import React, { useState, useEffect, useRef } from 'react';
import { PhoneBar } from './ui/PhoneBar';
import RowMenu from './ui/RowMenu';
import EmptyState from './ui/EmptyState';
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import { Users, Globe, Smartphone, Clock, Calendar, RefreshCcw, ChevronDown, BarChart2, Zap, Lock, LogIn, LogOut, Trash2, Plus, X, Menu, CheckCircle, AlertCircle, Wallet, Sun, Moon, Contact, Receipt, KeyRound, Sparkles, MousePointerClick, ArrowDownToLine, HelpCircle, Repeat, Inbox, Home, Bell, BookOpen, DatabaseBackup, FileText, WandSparkles } from 'lucide-react';
import { getMockAnalyticsData, DailyVisit, UserLocation, UserDevice, AnalyticsSummary, ServicePerformance, WhatsAppClicks, FormFunnels, Journey } from '../../services/mockAnalytics';
import { FaWhatsapp } from 'react-icons/fa';
import { initGoogleAPI, loginToGoogle, fetchGA4Data, resetAnalytics, undoAnalyticsReset } from '../../services/ga4';
import BookingsView from './BookingsView';
import EventsView from './EventsView';
import PricesView from './PricesView';
import ServiceFunnel from './ServiceFunnel';
import RevenueView from './RevenueView';
import OrderRulesView from './OrderRulesView';
import CustomersView from './CustomersView';
import UsersView from './UsersView';
import BackupView from './BackupView';
import NewYearReadingView from './NewYearReadingView';
import NewYearFinishedView from './NewYearFinishedView';
import PapersView from './PapersView';
import AgentView from './AgentView';
import { AGENT_CHANGED, loadAgent, type AgentList } from '../../services/agent';
import { backupStatus, backupDue, daysSince, download, BACKUP_DONE, type LastBackup } from '../../services/backup';
import { OPEN_CUSTOMER, OPEN_PAPER, OPEN_NEW_YEAR, takePendingNewYear, takePendingNewYearOpts, newYearIsFinished } from './lib/nav';
import NotificationsView from './NotificationsView';
import Dialog, { FIELD, FIELD_LABEL } from './ui/Dialog';
import { notesFrom, lastSeen, markSeen, readingTodo } from './lib/notifications';
import { getAllBookings, BOOKINGS_CHANGED, READS_CHANGED, dbReads, type Booking } from '../../services/booking';
import SalesView from './SalesView';
import { FilterBar, ViewTabs, FilterMenu, MenuHead, MenuOption } from './ui/Filters';
import DateRangeMenu, { daysAgoISO, todayISO, quickRangeOf } from './ui/DateRangeMenu';
import { LoaderCard } from './ui/InlineLoader';
import { TONE, type Tone } from './lib/sections';
import { fmtRange, fmtDate } from './lib/format';

// Same base as services/booking.ts — empty in prod (relative /api) so calls hit the
// deployed serverless API instead of a hardcoded localhost that only works in dev.
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';

interface AnalyticsDashboardProps {
    onLogout?: () => void;
}

// Sidebar nav, grouped by purpose and ordered most-used first (day-to-day
// operations → money → insights → admin). Data-driven so it stays tidy.
type View = 'today' | 'analytics' | 'users' | 'schedule' | 'orders' | 'sales' | 'revenue' | 'customers' | 'events' | 'rules' | 'backup' | 'newyear' | 'papers' | 'agent' | 'prices';
// Grouped by the job each page is for, each group with its own colour (lib/sections):
// the day's work first, then clients and their payments, the reports, the settings. A hover hint says what
// each page is for.
const NAV_GROUPS: { label: string; tone: Tone; items: { id: View; name: string; hint: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] }[] = [
    { label: 'Daily work', tone: 'work', items: [
        { id: 'today', name: 'Today', hint: "Who's coming and what to send", icon: Home },
        { id: 'schedule', name: 'Schedule', hint: 'Every session with a time', icon: Calendar },
        { id: 'orders', name: 'Orders', hint: 'Readings and chats to send', icon: Inbox },
        { id: 'agent', name: 'AI agent', hint: 'Instagram drafts and SEO fixes to approve', icon: WandSparkles },
    ] },
    { label: 'Clients & payments', tone: 'money', items: [
        { id: 'sales', name: 'Sales', hint: 'Mark payments as they come in', icon: Receipt },
        { id: 'papers', name: 'Quotes & invoices', hint: 'Make a quotation or invoice PDF', icon: FileText },
        { id: 'customers', name: 'Customers', hint: 'Who books, and who comes back', icon: Contact },
    ] },
    { label: 'Reports', tone: 'site', items: [
        { id: 'revenue', name: 'Money report', hint: 'How much came in, and is it growing?', icon: Wallet },
        { id: 'analytics', name: 'Site visits', hint: 'How people find and use the site', icon: BarChart2 },
    ] },
    { label: 'Settings', tone: 'admin', items: [
        { id: 'prices', name: 'Prices', hint: 'What every service costs, on the website and here', icon: FileText },
        { id: 'events', name: 'Site events', hint: "What the site's Events section shows", icon: Sparkles },
        { id: 'rules', name: 'Order rules', hint: 'What happens to bookings by itself', icon: BookOpen },
        { id: 'users', name: 'Manage users', hint: 'Who can sign in here', icon: Users },
        { id: 'backup', name: 'Backup', hint: 'Your own copy of everything', icon: DatabaseBackup },
    ] },
];

// each group's dot, light enough to read on the plum menu
const NAV_DOT: Record<Tone, string> = { work: '#B79AE6', money: '#6FD39A', people: '#F1A866', site: '#7FB6EA', admin: '#B5ABC9' };

// the phone's bottom bar: the pages used every day
const TAB_BAR: View[] = ['today', 'schedule', 'orders', 'sales'];

const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({ onLogout }) => {
    // State
    // the dates, as on Sales ('' = open: the last 7 days' start / until today); opens on the last 7 days
    const [rangeFrom, setRangeFrom] = useState<string>(() => daysAgoISO(6));
    const [rangeTo, setRangeTo] = useState<string>('');
    const startDate = rangeFrom || daysAgoISO(6);
    const endDate = rangeTo || todayISO();
    const [serviceTab, setServiceTab] = useState<'ID' | 'Global'>('ID');
    // Analytics in three parts instead of one long page: visits, the booking path, the site itself
    const [aTab, setATab] = useState<'overview' | 'bookings' | 'website'>('overview');

    // Real Data State
    const [useRealData, setUseRealData] = useState(false);
    const [isConnected, setIsConnected] = useState(false);
    const [isAuthorizing, setIsAuthorizing] = useState(false);
    const [apiError, setApiError] = useState<string | null>(null);

    const [data, setData] = useState<{
        dailyVisits: DailyVisit[];
        locations: UserLocation[];
        devices: UserDevice[];
        summary: AnalyticsSummary;
        topServicesID: ServicePerformance[];
        topServicesGlobal: ServicePerformance[];
        whatsapp?: WhatsAppClicks | null;
        form?: FormFunnels | null;
        journey?: Journey | null;
        since?: string | null;
    } | null>(null);
    const [resetBusy, setResetBusy] = useState(false);
    // which website's traffic: the real site, or the private staging copy (Vercel)
    const [site, setSite] = useState<'live' | 'staging'>('live');

    const [clientId, setClientId] = useState('1053786819507-t7aalq26e9djq7lkf3q6jge02jf36qdr.apps.googleusercontent.com');
    const [propertyId, setPropertyId] = useState('386315459');

    // View State (up here: the Analytics data waits for its screen to be opened)
    // opens on the day's work, or (back within 7 days, e.g. after signing in again) on the
    // screen that was open
    const [activeView, setActiveView] = useState<View>(() => {
        try {
            const v = JSON.parse(localStorage.getItem('mt:admin:view') || 'null');
            // (the New Year reading maker belongs to one booking: back after a reload, it's Orders)
            return v && Date.now() - v.at < 7 * 24 * 3600_000 ? (v.view === 'newyear' ? 'orders' : v.view) : 'today';
        } catch { return 'today'; }
    });
    useEffect(() => {
        try { localStorage.setItem('mt:admin:view', JSON.stringify({ view: activeView, at: Date.now() })); } catch { /* ignore */ }
    }, [activeView]);
    // a New Year Reading's booking opens its reading maker; Back returns to the screen it came from
    const [newYearFor, setNewYearFor] = useState<Booking | null>(null);
    const [newYearPage, setNewYearPage] = useState(0); // the page a sent reading opens at
    const [newYearBack, setNewYearBack] = useState<View>('orders');
    // a sent reading opens as finished pages; its Edit reading opens the maker ('edit')
    // the maker: a popup over whatever screen opened it (Orders, Today, the finished pages)
    const [newYearPop, setNewYearPop] = useState<Booking | null>(null);
    const viewNow = React.useRef(activeView);
    viewNow.current = activeView;
    useEffect(() => {
        const go = () => {
            const b = takePendingNewYear();
            const o = takePendingNewYearOpts();
            if (!b) return;
            setNotesOpen(false);
            if (o.maker || !newYearIsFinished(b)) { setNewYearPop(b); return; }
            setNewYearPage(o.page || 0);
            setNewYearFor(b); // (a sent one: its pages, over the screen, like opening the PDF)
        };
        window.addEventListener(OPEN_NEW_YEAR, go);
        return () => window.removeEventListener(OPEN_NEW_YEAR, go);
    }, []);
    useEffect(() => { if (activeView === 'newyear' && !newYearFor) setActiveView('orders'); }, [activeView, newYearFor]);
    // (the menu marks the screen the maker was opened from)
    const menuView: View = activeView === 'newyear' ? newYearBack : activeView;
    // a booking's details link to its customer: their details open
    const [customerPop, setCustomerPop] = useState(0);
    const viewRef = useRef(activeView);
    viewRef.current = activeView;
    useEffect(() => {
        // on Customers it opens there; anywhere else it opens as a popup over the screen
        const go = () => { if (viewRef.current !== 'customers') setCustomerPop((n) => n + 1); setNotesOpen(false); };
        window.addEventListener(OPEN_CUSTOMER, go);
        return () => window.removeEventListener(OPEN_CUSTOMER, go);
    }, []);
    // a booking's details ask for a quotation, invoice or receipt: go to Quotes & invoices (it opens it)
    useEffect(() => {
        const go = () => { setActiveView('papers'); setNotesOpen(false); };
        window.addEventListener(OPEN_PAPER, go);
        return () => window.removeEventListener(OPEN_PAPER, go);
    }, []);

    // Notifications: worked out from the bookings, which are fetched now, every minute
    // and whenever a screen changes one. "New" is anything after the last look (kept in
    // this browser); opening the page counts as a look, but what was new stays marked
    // there until you leave it or press Mark all read.
    const [allBookings, setAllBookings] = useState<Booking[]>([]);
    const [notesLoading, setNotesLoading] = useState(true);
    const [notesRefreshing, setNotesRefreshing] = useState(false);
    const [notesNow, setNotesNow] = useState(() => Date.now());
    const [seenAt, setSeenAt] = useState(lastSeen);
    const [pageSeenAt, setPageSeenAt] = useState(seenAt);
    const loadNotes = React.useCallback(async () => {
        setNotesRefreshing(true);
        try {
            // (the bell goes back 14 days; open and unpaid ones come whatever their age)
            // (a copy another admin tab got in the last 50 s will do)
            setAllBookings(await getAllBookings(localStorage.getItem('authToken') || undefined, { since: daysAgoISO(15), maxAgeMs: 50_000 }));
        } catch { /* keep what we had; the next try is a minute away */ }
        setNotesNow(Date.now());
        setNotesLoading(false);
        setNotesRefreshing(false);
    }, []);
    useEffect(() => {
        loadNotes();
        // every minute, but only while the admin is on screen: a tab left open in the
        // background (or several) doesn't ask the database anything; back on screen, it
        // catches up at once
        // near the end of the day's free database reads (80%), only every 5 minutes
        let last = 0;
        const tick = () => {
            if (document.hidden) return;
            const slow = dbReads && dbReads.used >= dbReads.limit * 0.8;
            if (slow && Date.now() - last < 5 * 60_000) return;
            last = Date.now();
            loadNotes();
        };
        const t = window.setInterval(tick, 60_000);
        window.addEventListener(BOOKINGS_CHANGED, loadNotes);
        document.addEventListener('visibilitychange', tick);
        return () => { window.clearInterval(t); window.removeEventListener(BOOKINGS_CHANGED, loadNotes); document.removeEventListener('visibilitychange', tick); };
    }, [loadNotes]);
    const notes = React.useMemo(() => notesFrom(allBookings, notesNow), [allBookings, notesNow]);
    // the backup reminder: one line in the bell when the last backup is two weeks old
    const [lastBackup, setLastBackup] = useState<LastBackup | null | undefined>(undefined);
    const [backupBusy, setBackupBusy] = useState(false);
    useEffect(() => {
        const read = () => backupStatus().then((s) => setLastBackup(s.last)).catch(() => { /* the next try is in 30 min */ });
        read();
        const t = window.setInterval(read, 30 * 60_000);
        window.addEventListener(BACKUP_DONE, read);
        return () => { window.clearInterval(t); window.removeEventListener(BACKUP_DONE, read); };
    }, []);
    // the database's free reads for today (about): a line in the bell from 60%
    const [reads, setReads] = useState(dbReads);
    useEffect(() => {
        const on = () => setReads(dbReads);
        window.addEventListener(READS_CHANGED, on);
        return () => window.removeEventListener(READS_CHANGED, on);
    }, []);
    const readsNote = reads && reads.used >= reads.limit * 0.6 ? { used: reads.used, limit: reads.limit } : null;
    const backupNote = lastBackup !== undefined && backupDue(lastBackup, notesNow) ? {
        days: daysSince(lastBackup, notesNow), busy: backupBusy,
        onDownload: async () => {
            setBackupBusy(true);
            try { await download('backup'); showToast('Backup downloaded. Keep it in Google Drive.', 'success'); }
            catch (e) { showToast(e instanceof Error ? e.message : 'Download failed. Try again.', 'error'); }
            setBackupBusy(false);
        },
    } : null;
    // the AI agent's count in the menu: asked once when the admin opens (its page asks by
    // itself), then kept up by the page's own changes
    const [agentWaiting, setAgentWaiting] = useState(0);
    useEffect(() => {
        const on = (e: Event) => setAgentWaiting(((e as CustomEvent<AgentList>).detail?.items || []).filter((x) => x.status === 'waiting').length);
        window.addEventListener(AGENT_CHANGED, on);
        if (viewNow.current !== 'agent') loadAgent().catch(() => { /* its page says what's wrong */ });
        return () => window.removeEventListener(AGENT_CHANGED, on);
    }, []);
    const [notesOpen, setNotesOpen] = useState(false);
    const onNotesPage = notesOpen;
    useEffect(() => {
        if (!notesOpen) return;
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.z-\\[90\\]')) setNotesOpen(false); };
        window.addEventListener('keydown', esc);
        return () => window.removeEventListener('keydown', esc);
    }, [notesOpen]);
    // what was new when the panel was opened stays marked in it (seenAt here is still the
    // last look before this one)
    useEffect(() => { if (onNotesPage) setPageSeenAt(seenAt); }, [onNotesPage]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        // while the panel is open, everything in it counts as seen (the badge stays clear)
        if (!onNotesPage) return;
        const now = Date.now();
        markSeen(now);
        setSeenAt(now);
    }, [onNotesPage, notes]);
    const unreadNotes = onNotesPage ? 0 : notes.filter((n) => n.at > seenAt).length + (backupNote ? 1 : 0) + (readsNote ? 1 : 0);
    const badge = unreadNotes > 9 ? '9+' : String(unreadNotes);
    // the menu's counts: readings to send (Today) and bookings not paid yet (Payments)
    const menuCounts = React.useMemo(() => {
        const t = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
        return {
            today: allBookings.filter((b) => readingTodo(b, notesNow)).length,
            unpaid: allBookings.filter((b) => !b.extraFor && b.source !== 'import' && b.paymentStatus !== 'paid' && b.status !== 'cancelled' && !(b.date && b.time && b.date < t && b.status === 'done')).length,
        };
    }, [allBookings, notesNow]);

    // Init: the date range and real data. Nothing is fetched yet: the dashboard opens on
    // Today, and Analytics' numbers (and Google's script, only needed to connect by hand)
    // took ~5 s on every open; they load when Analytics is first opened.
    useEffect(() => {
        setUseRealData(true);
    }, []);

    // Handle Connection
    const handleConnect = async () => {
        if (!clientId || !propertyId) return;
        setIsAuthorizing(true);
        setApiError(null);
        try {
            await initGoogleAPI(clientId);
            // check if already signed in or silent login possible
            // For now, we call loginToGoogle which checks token presence

            // Note: If user is not signed in to Google in browser context, this might popup.
            // Ideally we want this to happen "after admin login". 
            // Since this component is now "Admin Dashboard", we assume the user is ready.

            await loginToGoogle();
            setIsConnected(true);
            setUseRealData(true);
            loadData(true);
        } catch (e: any) {
            console.error(e);

            // Try to extract detailed error message from different Google API error formats
            let errorMessage = e.message || "Failed to connect.";

            if (e.result && e.result.error) {
                errorMessage = `${e.result.error.message} (Code: ${e.result.error.code})`;
            } else if (e.error && e.error.message) {
                errorMessage = e.error.message;
            }

            setApiError(errorMessage);
            setIsConnected(false);
        } finally {
            setIsAuthorizing(false);
        }
    };

    // Data Fetch
    const loadData = async (forceReal = false) => {
        if (!startDate || !endDate) return;

        setData(null);

        if (useRealData || forceReal) {
            try {
                // Determine if we need client-side auth
                // fetchGA4Data tries backend first. 
                const realData = await fetchGA4Data(propertyId, startDate, endDate, site);
                setData(realData);
                setApiError(null);
            } catch (e: any) {
                console.error("Dashboard Load Error:", e);

                let msg = e.message || "Unknown error";
                // Show friendly error encouraging manual auth ONLY if backend failed
                setApiError("Data unavailable. Please authorize Google access or check backend connection.");
                setData(null);
            }
        } else {
            // Mock Data Flow
            setTimeout(() => {
                setData(getMockAnalyticsData(startDate, endDate));
            }, 400);
        }
    };

    useEffect(() => {
        if (activeView !== 'analytics') return;
        loadData();
    }, [startDate, endDate, useRealData, isConnected, site, activeView === 'analytics']); // eslint-disable-line react-hooks/exhaustive-deps

    // Analytics reset: from now on the dashboard counts only from today. The data in
    // Google Analytics isn't deleted, so "Undo reset" brings the history back.
    const handleReset = async () => {
        if (!window.confirm('Reset analytics? The dashboard will count only from today. Nothing is deleted — you can undo this.')) return;
        setResetBusy(true);
        try { await resetAnalytics(); loadData(true); }
        catch { window.alert('Could not reset analytics. Please try again.'); }
        finally { setResetBusy(false); }
    };
    const handleUndoReset = async () => {
        setResetBusy(true);
        try { await undoAnalyticsReset(); loadData(true); }
        catch { window.alert('Could not undo the reset. Please try again.'); }
        finally { setResetBusy(false); }
    };

    // Loading State wrapper
    const isLoading = !data && !apiError;

    // User Management State
    // User Management State
    // View State
    const [sidebarOpen, setSidebarOpen] = useState(false); // mobile drawer
    const [theme, setTheme] = useState<'light' | 'dark'>(() => {
        try { return (localStorage.getItem('admin_theme') as 'light' | 'dark') || 'light'; } catch { return 'light'; }
    });
    // Traffic chart colours (validated pair, own steps per theme): Indonesia in the
    // brand purple, other countries in orange + dashed.
    const chartColors = theme === 'dark' ? { id: '#A07EE0', global: '#d95926' } : { id: '#7C52B8', global: '#eb6834' };
    const todayJakarta = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    useEffect(() => { try { localStorage.setItem('admin_theme', theme); } catch { /* ignore */ } }, [theme]);
    // Scale the whole admin down a touch (rem-based text + padding shrink uniformly;
    // the pixel-based calendar grid and pointer math are unaffected).
    useEffect(() => {
        const html = document.documentElement;
        const prev = html.style.fontSize;
        html.style.fontSize = '90%';
        return () => { html.style.fontSize = prev; };
    }, []);
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

    // Helper to show toast
    const showToast = (message: string, type: 'success' | 'error') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 3000);
    };

    // We do NOT return null here anymore, we render the skeleton structure
    return (
        <div className="admin-shell flex h-screen bg-bg-deep text-text-light font-sans overflow-hidden" data-theme={theme}>
            {/* MOBILE TOP BAR — hamburger to open the drawer */}
            {/* on a phone: one bar, the page's name, the bell and the page's + (the board 'Admin on mobile', compact); the menu is under More */}
            <div className="phone-bar lg:hidden fixed top-0 inset-x-0 z-40 h-14 max-sm:h-[48px] flex items-center gap-3 px-4 max-sm:gap-0 max-sm:pl-4 max-sm:pr-1 bg-[var(--adm-nav)] text-white">
                <button onClick={() => setSidebarOpen(true)} aria-label="Open menu" className="max-sm:hidden p-2 -ml-2 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors">
                    <Menu size={22} />
                </button>
                <h2 className="phone-bar-brand text-[22px] font-serif font-bold text-white">Mayanov</h2>
                <div id="phone-bar-title" className="sm:hidden flex-1 min-w-0 text-[20px] font-bold tracking-[-0.01em] text-white" />
                <button onClick={() => setNotesOpen((v) => !v)} aria-label={unreadNotes ? `Notifications, ${unreadNotes} new` : 'Notifications'} aria-expanded={notesOpen}
                    className={`relative ml-auto p-2 -mr-2 max-sm:p-0 max-sm:mr-0 max-sm:w-[44px] max-sm:h-[44px] max-sm:grid max-sm:place-items-center rounded-lg transition-colors hover:bg-white/10 ${onNotesPage ? 'text-white bg-white/10' : 'text-white/80 hover:text-white'}`}>
                    <Bell size={21} />
                    {unreadNotes > 0 && (
                        <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[var(--adm-nav)] text-[10px] font-bold flex items-center justify-center">{badge}</span>
                    )}
                </button>
                <div id="phone-bar-actions" className="sm:hidden flex items-center [&_button]:text-white" />
            </div>

            {/* MOBILE DRAWER BACKDROP */}
            {sidebarOpen && (
                <div className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} aria-hidden />
            )}

            {/* SIDEBAR — static on desktop, slide-in drawer on mobile */}
            <aside className={`fixed lg:static inset-y-0 left-0 z-50 w-72 lg:w-60 shrink-0 max-w-[82vw] bg-[var(--adm-nav)] text-[#E9E3F5] flex flex-col transition-transform duration-300 ease-out ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}>
                <div className="px-5 pt-5 pb-3 flex items-center justify-between">
                    <h2 className="text-[26px] leading-none font-serif font-bold text-white">Mayanov</h2>
                    <button onClick={() => setNotesOpen((v) => !v)} aria-label={unreadNotes ? `Notifications, ${unreadNotes} new` : 'Notifications'} aria-expanded={notesOpen}
                        className={`hidden lg:inline-flex relative p-2 -mr-2 rounded-lg transition-colors ${notesOpen ? 'text-white bg-white/15' : 'text-white/75 hover:text-white hover:bg-white/10'}`}>
                        <Bell size={19} />
                        {unreadNotes > 0 && (
                            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[var(--adm-nav)] text-[10px] font-bold flex items-center justify-center">{badge}</span>
                        )}
                    </button>
                    <button onClick={() => setSidebarOpen(false)} aria-label="Close menu" className="lg:hidden p-1.5 -mr-1.5 max-sm:p-0 max-sm:w-[44px] max-sm:h-[44px] max-sm:grid max-sm:place-items-center max-sm:-mr-3 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors">
                        <X size={20} />
                    </button>
                </div>

                {/* the pages in their groups: each group named, with its own colour dot and a
                    hairline between groups; the page that's open is a white tab */}
                {/* (min-h-0 lets it scroll on its own on a short screen; data-lenis-prevent keeps the
                    page's smooth scrolling from taking the wheel away from it) */}
                <nav className="flex-1 min-h-0 px-3 pb-3 overflow-y-auto overscroll-contain" data-lenis-prevent>
                    {NAV_GROUPS.map((group, gi) => (
                        <div key={group.label} role="group" aria-label={group.label} className={`space-y-px ${gi ? 'mt-1.5 pt-1.5 border-t border-white/10' : ''}`}>
                            <p className="px-3 pt-0.5 pb-1 flex items-center gap-2 text-[12.5px] font-semibold text-white/65">
                                <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: NAV_DOT[group.tone] }} />
                                {group.label}
                            </p>
                            {group.items.map((item) => {
                                const active = menuView === item.id;
                                const Icon = item.icon;
                                const count = item.id === 'today' ? (menuCounts.today ? String(menuCounts.today) : '')
                                    : item.id === 'agent' ? (agentWaiting ? String(agentWaiting) : '')
                                    : item.id === 'sales' ? (menuCounts.unpaid ? `${menuCounts.unpaid} not paid` : '') : '';
                                return (
                                    <button
                                        key={item.id}
                                        onClick={() => { setActiveView(item.id); setSidebarOpen(false); }}
                                        aria-current={active ? 'page' : undefined}
                                        title={item.hint}
                                        className={`w-full flex items-center gap-3 px-3 py-1.5 rounded-[10px] text-[14px] max-sm:h-[44px] max-sm:py-0 max-sm:text-[15px] transition-colors ${active ? 'bg-white text-[#251B3A] font-semibold' : 'text-[#D9D1EA] hover:text-white hover:bg-white/10'}`}
                                    >
                                        <Icon size={17} className={active ? 'text-[#4A3482]' : 'opacity-70'} />
                                        <span className="flex-1 text-left">{item.name}</span>
                                        {count && <span className={`text-[12.5px] tabular-nums ${item.id === 'sales' ? (active ? 'text-[#8A5A00] font-semibold' : 'text-[#F1C27A]') : active ? 'text-[#4A3482]' : 'text-white/70'}`}>{count}</span>}
                                    </button>
                                );
                            })}
                        </div>
                    ))}
                </nav>

                <div className="shrink-0 px-3 pt-2 pb-3 space-y-0.5 border-t border-white/10">
                    <button
                        onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                        className="w-full flex items-center gap-3 px-3 py-2 text-sm text-[#B5ABC9] hover:text-white hover:bg-white/10 rounded-[10px] transition-colors max-sm:h-[44px] max-sm:py-0 max-sm:text-[15px]"
                    >
                        {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                        <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
                    </button>
                    {onLogout && (
                        <button
                            onClick={onLogout}
                            className="w-full flex items-center gap-3 px-3 py-2 text-sm text-[#B5ABC9] hover:text-white hover:bg-white/10 rounded-[10px] transition-colors max-sm:h-[44px] max-sm:py-0 max-sm:text-[15px]"
                        >
                            <LogOut size={16} />
                            <span>Log out</span>
                        </button>
                    )}
                </div>
            </aside>

            {/* NOTIFICATIONS — the bell's panel: beside the sidebar on a computer, under the top bar on a phone */}
            {notesOpen && <>
                <div className="fixed inset-0 z-[60] bg-black/20 lg:bg-transparent" onClick={() => setNotesOpen(false)} aria-hidden />
                <div role="dialog" aria-label="Notifications"
                    className="fixed z-[61] inset-x-0 top-14 max-sm:top-[48px] bottom-0 lg:inset-auto lg:top-3 lg:left-[15.5rem] lg:w-[420px] lg:max-h-[calc(100vh-1.5rem)] lg:h-[640px] bg-surface-1 lg:border lg:border-adm-line lg:rounded-2xl shadow-2xl overflow-hidden animate-[fade-up_0.2s_ease-out]">
                    <NotificationsView backup={backupNote} reads={readsNote} bookings={allBookings} notes={notes} now={notesNow} seenAt={pageSeenAt} loading={notesLoading} refreshing={notesRefreshing}
                        onRefresh={loadNotes} onMarkAll={() => setPageSeenAt(Date.now())} onClose={() => setNotesOpen(false)} />
                </div>
            </>}

            {/* MAIN CONTENT AREA */}
            <main className="flex-1 overflow-y-auto relative bg-bg-deep" data-lenis-prevent>
                {/* Mobile Header (Hamburger would go here if we were doing mobile fully, keeping simple for now) */}
                {/* MAIN CONTENT SWITCHER */}
                {/* a customer opened from a booking, over the screen it was opened on */}
                {customerPop > 0 && activeView !== 'customers' && <CustomersView key={customerPop} popup onClosed={() => setCustomerPop(0)} />}
                {newYearFor && !newYearPop && (
                    <NewYearFinishedView key={`v-${newYearFor.id}`} booking={newYearFor} showToast={showToast} startPage={newYearPage}
                        onBack={() => setNewYearFor(null)}
                        onEdit={() => setNewYearPop(newYearFor)} />
                )}
                {newYearPop && (
                    <NewYearReadingView key={newYearPop.id} booking={newYearPop} showToast={showToast}
                        onSaved={(r) => {
                            setNewYearPop((b) => (b && b.id === newYearPop.id ? { ...b, newYearReading: r } : b));
                            setNewYearFor((b) => (b && b.id === newYearPop.id ? { ...b, newYearReading: r } : b)); // (the finished pages under it, drawn again)
                        }}
                        onClose={() => { setNewYearPop(null); window.setTimeout(() => window.dispatchEvent(new Event(BOOKINGS_CHANGED)), 300); }} />
                )}
                {activeView === 'today' || activeView === 'schedule' || activeView === 'orders' ? (
                    <BookingsView view={activeView === 'orders' ? 'orders' : activeView === 'today' ? 'today' : 'calendar'}
                        onOpen={(v) => setActiveView(v === 'orders' ? 'orders' : 'schedule')} />
                ) : activeView === 'events' ? (
                    <EventsView />
                ) : activeView === 'prices' ? (
                    <PricesView />
                ) : activeView === 'sales' ? (
                    <SalesView />
                ) : activeView === 'revenue' ? (
                    <RevenueView />
                ) : activeView === 'rules' ? (
                    <OrderRulesView />
                ) : activeView === 'customers' ? (
                    <CustomersView />
                ) : activeView === 'users' ? (
                    <UsersView showToast={showToast} />
                ) : activeView === 'backup' ? (
                    <BackupView showToast={showToast} />
                ) : activeView === 'papers' ? (
                    <PapersView showToast={showToast} />
                ) : activeView === 'agent' ? (
                    <AgentView showToast={showToast} />
                ) : isLoading ? (
                    <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8">
                        <LoaderCard />
                    </div>
                ) : (
                    /* ANALYTICS VIEW (Default) — on a phone a column with the title first, then the Google notice */
                    <div className="space-y-5 pt-20 lg:pt-8 p-4 md:px-8 max-sm:pt-[64px] max-sm:space-y-0 max-sm:flex max-sm:flex-col max-sm:gap-5">
                        {/* on a phone: the name, Refresh and Reset (under ⋯) up in the dark bar */}
                        <PhoneBar title="Site visits">
                            <RowMenu phoneBare label="More" items={[
                                { label: 'Refresh', onSelect: () => loadData() },
                                { label: 'Reset analytics…', onSelect: handleReset, disabled: resetBusy },
                            ]} />
                        </PhoneBar>
                        {/* Configuration Panel (Only show if error or explicit disconnected state) */}
                        {(!isConnected && !isAuthorizing && apiError) && (
                            <div className="bg-surface-1 border border-lilac/30 p-4 rounded-xl mb-6 flex items-center justify-between gap-4 animate-in fade-in slide-in-from-top-4 max-sm:mb-0 max-sm:flex-col max-sm:items-stretch max-sm:gap-3 max-sm:rounded-[14px] max-sm:p-3.5">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 bg-red-500/20 rounded-lg text-red-300">
                                        <Lock size={20} />
                                    </div>
                                    <div>
                                        <h3 className="text-sm max-sm:text-[15px] font-bold text-text-light">Google Authorization Required</h3>
                                        <p className="text-[12.5px] max-sm:text-[14px] text-text-subtle">
                                            {apiError.includes('popup_closed')
                                                ? "Pop-up was closed. Please authorize to view data."
                                                : "Please sign in to Google to view real analytics data."}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    onClick={handleConnect}
                                    className="inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed h-9 px-4 text-[13.5px] bg-lilac text-white hover:bg-lilac/90 max-sm:h-[44px] max-sm:w-full max-sm:rounded-[10px] max-sm:text-[15px]"
                                >
                                    <LogIn size={14} />
                                    Authorize Access
                                </button>
                            </div>
                        )}

                        {/* Header Area */}
                        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-end gap-6 max-sm:gap-0 max-sm:-order-1">
                            <div className="max-sm:w-full">
                                <div className="flex items-center gap-3 max-sm:empty:hidden">
                                    <h1 className="max-sm:hidden text-[26px] sm:text-[40px] font-bold tracking-[-0.02em] leading-tight text-text-light">
                                        Site visits
                                    </h1>
                                    {isConnected && (
                                        <span className="px-2 py-0.5 bg-green-500/20 text-green-400 text-[12.5px] font-semibold rounded border border-green-500/20">
                                            Live data
                                        </span>
                                    )}
                                </div>
                                <p className="text-text-subtle mt-1 text-sm max-sm:hidden">
                                    How people find and use the site · <span className="text-text-light font-medium">{fmtRange(startDate, endDate)}</span>
                                    {' · '}<span className="text-text-light font-medium">{site === 'live' ? 'tarotreadingbymayanov.com' : 'mayanov-tarot.vercel.app (staging)'}</span>
                                </p>
                                {data?.since && (
                                    <p className="mt-1.5 text-[12.5px] text-text-subtle">
                                        Analytics reset — counting from <span className="text-text-light font-medium">{fmtDate(data.since)}</span>.{' '}
                                        <button onClick={handleUndoReset} disabled={resetBusy} className="text-lilac hover:underline disabled:opacity-50">Undo reset</button>
                                    </p>
                                )}
                            </div>

                            {/* Enhanced Controls Toolbar */}
                            <div className="max-sm:hidden w-full xl:w-auto flex flex-wrap items-center xl:justify-end gap-2 sm:gap-3">
                                <button
                                    onClick={handleReset}
                                    disabled={resetBusy}
                                    className="px-3 py-2 text-[12.5px] font-semibold whitespace-nowrap text-text-subtle hover:text-text-light hover:bg-adm-hover rounded-lg transition-colors disabled:opacity-50"
                                    title="Start counting from today (history stays in Google Analytics; can be undone)"
                                >
                                    Reset analytics
                                </button>
                                <button
                                    onClick={() => loadData()}
                                    className="ml-auto xl:ml-0 p-2 bg-lilac/10 text-lilac hover:bg-lilac hover:text-white rounded-lg transition-colors flex items-center justify-center"
                                    title="Refresh Data"
                                >
                                    <RefreshCcw size={16} className={`${isLoading ? 'animate-spin' : ''}`} />
                                </button>
                            </div>
                        </div>

                        {/* the views and filters, as on Sales */}
                        <FilterBar tabs={<ViewTabs label="What to show" value={aTab} onChange={setATab}
                            options={[{ id: 'overview', label: 'Overview' }, { id: 'bookings', label: 'Bookings' }, { id: 'website', label: 'Website' }]} />}>
                            {/* the booking and website numbers are per market */}
                            {aTab !== 'overview' && (
                                <FilterMenu active label={serviceTab === 'ID' ? 'Indonesia (IDR)' : 'Global (USD)'}>
                                    <MenuHead>Where they live</MenuHead>
                                    <MenuOption on={serviceTab === 'ID'} onPick={() => setServiceTab('ID')}>Indonesia (IDR)</MenuOption>
                                    <MenuOption on={serviceTab === 'Global'} onPick={() => setServiceTab('Global')}>Global (USD)</MenuOption>
                                </FilterMenu>
                            )}
                            <FilterMenu active={site !== 'live'} label={site === 'live' ? 'Live site' : 'Staging'}>
                                <MenuHead>Which website's visitors</MenuHead>
                                <MenuOption on={site === 'live'} onPick={() => setSite('live')}>Live site</MenuOption>
                                <MenuOption on={site === 'staging'} onPick={() => setSite('staging')}>Staging</MenuOption>
                            </FilterMenu>
                            <DateRangeMenu from={rangeFrom} to={rangeTo} anyDate={false} active={quickRangeOf(rangeFrom, rangeTo) !== 'Last 7 days'}
                                icon={<Calendar size={15} className="mr-0.5" />} onChange={(f, t) => { setRangeFrom(f); setRangeTo(t); }} />
                        </FilterBar>

                        {/* ERROR STATE */}
                        {apiError && !data ? (
                            <div className="flex flex-col items-center justify-center p-12 rounded-2xl bg-surface-1">
                                <Lock className="w-12 h-12 text-red-400 mb-4" />
                                <h3 className="text-xl font-bold mb-2">Access Denied / Error</h3>
                                <p className="text-text-subtle text-center max-w-md">{apiError}</p>
                                <button onClick={() => { setUseRealData(false); setIsConnected(false); setApiError(null); loadData(); }} className="mt-6 text-lilac hover:underline">Return to Demo Mode</button>
                            </div>
                        ) : (
                            <>
                                {/* Summary Cards */}
                                {aTab === 'overview' && <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
                                    <SummaryCard
                                        icon={<Users className="text-lilac" />}
                                        label="Total Visits"
                                        value={data?.summary?.totalVisits.toLocaleString()}
                                        trend={!useRealData ? "+12%" : undefined}
                                        loading={isLoading}
                                    />
                                    <SummaryCard
                                        icon={<Clock className="text-teal-accent" />}
                                        label="Avg. Duration"
                                        value={data?.summary?.avgDuration}
                                        trend={!useRealData ? "-5%" : undefined}
                                        isNegative
                                        loading={isLoading}
                                    />
                                    <SummaryCard
                                        icon={<Globe className="text-gold-accent" />}
                                        label="Top Location"
                                        value={data?.locations[0]?.country || 'N/A'}
                                        loading={isLoading}
                                    />
                                    <SummaryCard
                                        icon={<Smartphone className="text-teal-accent" />}
                                        label="Top Device"
                                        value={data?.devices[0]?.device || 'N/A'}
                                        loading={isLoading}
                                    />
                                </div>}

                                {/* Main Charts Area */}
                                <div className="flex flex-col gap-6">

                                    {aTab === 'overview' && (<>
                                    {/* 1. Visual Traffic Trend */}
                                    <div className="bg-surface-1 p-5 rounded-2xl relative min-h-[400px]">
                                        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                                            <h3 className="text-[18px] font-semibold text-text-light flex items-center gap-2">
                                                <Calendar size={20} className="text-lilac" />
                                                Visual Traffic Trend
                                            </h3>
                                        </div>

                                        {isLoading ? (
                                            <div className="absolute inset-0 flex items-center justify-center bg-surface-1/50 backdrop-blur-sm rounded-2xl z-10 border border-adm-line">
                                                <RefreshCcw className="animate-spin text-lilac" size={32} />
                                            </div>
                                        ) : (
                                            <div className="h-[250px] w-full">
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <AreaChart data={data?.dailyVisits} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                                        <defs>
                                                            <linearGradient id="colorID" x1="0" y1="0" x2="0" y2="1">
                                                                <stop offset="5%" stopColor={chartColors.id} stopOpacity={0.28} />
                                                                <stop offset="95%" stopColor={chartColors.id} stopOpacity={0} />
                                                            </linearGradient>
                                                            <linearGradient id="colorGlobal" x1="0" y1="0" x2="0" y2="1">
                                                                <stop offset="5%" stopColor={chartColors.global} stopOpacity={0.18} />
                                                                <stop offset="95%" stopColor={chartColors.global} stopOpacity={0} />
                                                            </linearGradient>
                                                        </defs>
                                                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(128,128,128,0.18)" vertical={false} />
                                                        <XAxis
                                                            dataKey="date"
                                                            tickFormatter={chartDay}
                                                            stroke="#8A879360"
                                                            tick={{ fill: 'var(--adm-axis)', fontSize: 10 }}
                                                            tickLine={false}
                                                            axisLine={false}
                                                            interval="preserveStartEnd"
                                                            dy={10}
                                                        />
                                                        <YAxis
                                                            stroke="#8A879360"
                                                            tick={{ fill: 'var(--adm-axis)', fontSize: 10 }}
                                                            tickLine={false}
                                                            axisLine={false}
                                                        />
                                                        <Tooltip content={<CustomTooltip />} />
                                                        <Area
                                                            type="monotone"
                                                            dataKey="visitsID"
                                                            name="Indonesia"
                                                            stroke={chartColors.id}
                                                            strokeWidth={2}
                                                            fillOpacity={1}
                                                            fill="url(#colorID)"
                                                            animationDuration={1500}
                                                        />
                                                        <Area
                                                            type="monotone"
                                                            dataKey="visitsGlobal"
                                                            name="Other countries"
                                                            stroke={chartColors.global}
                                                            strokeWidth={2}
                                                            strokeDasharray="5 4"
                                                            fillOpacity={1}
                                                            fill="url(#colorGlobal)"
                                                            animationDuration={1500}
                                                        />
                                                    </AreaChart>
                                                </ResponsiveContainer>
                                            </div>
                                        )}
                                        {endDate === todayJakarta && (
                                            <p className="mt-4 text-[12.5px] text-text-subtle">
                                                Today isn't over yet, so its numbers are still coming in and the last point looks lower. Google Analytics can also take a few hours to count recent visits.
                                            </p>
                                        )}
                                    </div>

                                    </>)}

                                    {aTab === 'bookings' && (<>
                                    {/* 2. Service Engagement Section */}
                                    <div className="bg-surface-1 rounded-2xl overflow-hidden relative min-h-[300px]">
                                        <div className="p-5 border-b border-adm-line flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                                            <h3 className="text-[18px] font-semibold text-text-light flex items-center gap-2">
                                                <BarChart2 size={20} className="text-gold-accent" />
                                                Booking Funnel
                                            </h3>
                                        </div>

                                        {isLoading ? (
                                            <div className="absolute inset-0 top-[80px] flex items-center justify-center bg-surface-1/50 backdrop-blur-sm z-10 border-t border-adm-line">
                                                <RefreshCcw className="animate-spin text-gold-accent" size={32} />
                                            </div>
                                        ) : (
                                            <ServiceFunnel
                                                services={(serviceTab === 'ID' ? data?.topServicesID : data?.topServicesGlobal) || []}
                                            />
                                        )}
                                    </div>

                                    {/* The booking form, step by step, for the market chosen above: how many
                                        got to each step (and what share of those who opened it), then the
                                        payments that didn't go through */}
                                    {(() => {
                                        const f = data?.form?.[serviceTab];
                                        // (the global readings have no date & time step)
                                        const steps = (f?.steps || []).filter((s) => !(serviceTab === 'Global' && s.step === 'schedule'));
                                        const opened = steps[0]?.count || 0;
                                        return (
                                            <div className="bg-surface-1 p-5 rounded-2xl flex flex-col relative">
                                                <div className="flex items-start justify-between gap-4 mb-6">
                                                    <h3 className="text-[18px] font-semibold text-text-light flex items-center gap-2">
                                                        <BarChart2 size={20} className="text-gold-accent" />
                                                        Booking form steps
                                                    </h3>
                                                    <span className="text-[12.5px] text-text-subtle mt-1.5">{serviceTab === 'ID' ? 'Indonesia (IDR)' : 'Global (USD)'}</span>
                                                </div>
                                                {isLoading ? (
                                                    <div className="flex items-center justify-center py-10">
                                                        <RefreshCcw className="animate-spin text-gold-accent" size={28} />
                                                    </div>
                                                ) : !f ? (
                                                    <p className="text-sm text-text-subtle">The booking form report couldn’t be loaded.</p>
                                                ) : !opened ? (
                                                    <p className="text-sm text-text-subtle">Nobody opened the booking form in this period.</p>
                                                ) : (
                                                    <>
                                                        <div className="space-y-5">
                                                            {steps.map((s, i) => {
                                                                const share = Math.round((s.count / opened) * 100);
                                                                const prev = steps[i - 1]?.count;
                                                                const lost = i > 0 && prev ? prev - s.count : 0;
                                                                return (
                                                                    <div key={s.step}>
                                                                        <div className="flex justify-between gap-4 text-sm mb-2">
                                                                            <span className="text-text-light">{s.label}{s.step === 'schedule' && <span className="text-text-subtle font-normal"> (sessions with a time)</span>}</span>
                                                                            <span className="text-text-light tabular-nums text-[14px] whitespace-nowrap">
                                                                                {s.count} · {share}%{lost > 0 && <span className="text-rose-400"> · −{lost}</span>}
                                                                            </span>
                                                                        </div>
                                                                        <div className="h-1.5 w-full bg-surface-2 rounded-full overflow-hidden">
                                                                            <div className="h-full bg-gradient-to-r from-gold-accent to-lilac rounded-full transition-all duration-1000 ease-out" style={{ width: `${Math.min(100, share)}%` }} />
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                        <div className="mt-7 pt-5 border-t border-adm-line">
                                                            <div className="text-sm font-medium text-text-light mb-3">Payments that didn’t go through</div>
                                                            {f.issues.length ? (
                                                                <ul className="space-y-2">
                                                                    {f.issues.map((i) => (
                                                                        <li key={i.reason} className="flex justify-between gap-4 text-sm">
                                                                            <span className="text-text-subtle">{i.label}</span>
                                                                            <span className="tabular-nums text-[14px] text-text-light">{i.count}</span>
                                                                        </li>
                                                                    ))}
                                                                </ul>
                                                            ) : (
                                                                <p className="text-sm text-text-subtle">None in this period.</p>
                                                            )}
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        );
                                    })()}

                                    {/* WhatsApp clicks: in all (and how many people), then per place on the site */}
                                    <div className="bg-surface-1 p-5 rounded-2xl flex flex-col relative">
                                        <div className="flex items-start justify-between gap-4 mb-6">
                                            <h3 className="text-[18px] font-semibold text-text-light flex items-center gap-2">
                                                <span className="text-teal-accent inline-flex"><FaWhatsapp size={20} /></span>
                                                WhatsApp clicks
                                            </h3>
                                            {!isLoading && (
                                                <div className="text-right">
                                                    <div className="text-[26px] tabular-nums text-text-light leading-none">{data?.whatsapp ? data.whatsapp.clicks : '—'}</div>
                                                    <div className="mt-1 text-[12.5px] text-text-subtle">
                                                        {data?.whatsapp ? `by ${data.whatsapp.people} ${data.whatsapp.people === 1 ? 'person' : 'people'}` : 'couldn’t load'}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {isLoading ? (
                                            <div className="flex items-center justify-center py-10">
                                                <RefreshCcw className="animate-spin text-teal-accent" size={28} />
                                            </div>
                                        ) : data?.whatsapp?.places.length ? (
                                            <div className="space-y-5">
                                                {data.whatsapp.places.map((p) => (
                                                    <div key={p.place}>
                                                        <div className="flex justify-between gap-4 text-sm mb-2">
                                                            <span className="text-text-light">{p.place}</span>
                                                            <span className="text-text-light tabular-nums text-[14px] whitespace-nowrap">{p.clicks} · {p.people} {p.people === 1 ? 'person' : 'people'}</span>
                                                        </div>
                                                        <div className="h-1.5 w-full bg-surface-2 rounded-full overflow-hidden">
                                                            <div
                                                                className="h-full bg-gradient-to-r from-teal-accent to-teal-dark rounded-full transition-all duration-1000 ease-out"
                                                                style={{ width: `${(p.clicks / (data.whatsapp!.places[0]?.clicks || 1)) * 100}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="text-sm text-text-subtle">{data?.whatsapp ? 'No WhatsApp clicks in this period.' : 'The WhatsApp report couldn’t be loaded.'}</p>
                                        )}
                                    </div>

                                    </>)}

                                    {/* The visit beyond the form, for the market chosen above: which "Book"
                                        buttons get pressed (and bookings by where the visitor first pressed
                                        one), how far down the page people get, the FAQ questions opened, and
                                        the site-version switches */}
                                    {(() => {
                                        const j = data?.journey;
                                        const m = j?.[serviceTab];
                                        const market = serviceTab === 'ID' ? 'Indonesia (IDR)' : 'Global (USD)';
                                        const ppl = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
                                        const Bar = ({ value, max }: { value: number; max: number }) => (
                                            <div className="h-1.5 w-full bg-surface-2 rounded-full overflow-hidden">
                                                <div className="h-full bg-gradient-to-r from-gold-accent to-lilac rounded-full transition-all duration-1000 ease-out" style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
                                            </div>
                                        );
                                        const Card = ({ icon, title, sub, children }: { icon: React.ReactNode; title: string; sub?: string; children: React.ReactNode }) => (
                                            <div className="bg-surface-1 p-5 rounded-2xl flex flex-col relative">
                                                <div className="flex items-start justify-between gap-4 mb-6">
                                                    <h3 className="text-[18px] font-semibold text-text-light flex items-center gap-2">{icon}{title}</h3>
                                                    {sub && <span className="text-[12.5px] text-text-subtle mt-1.5 whitespace-nowrap">{sub}</span>}
                                                </div>
                                                {isLoading ? (
                                                    <div className="flex items-center justify-center py-10"><RefreshCcw className="animate-spin text-gold-accent" size={28} /></div>
                                                ) : !j ? (
                                                    <p className="text-sm text-text-subtle">This report couldn’t be loaded.</p>
                                                ) : children}
                                            </div>
                                        );
                                        const books = m?.books || [];
                                        const booked = books.reduce((n, b) => n + b.booked, 0);
                                        const sections = m?.sections || [];
                                        const top = sections[0]?.people || 0;
                                        const faq = m?.faq || [];
                                        const switches = j?.switches || [];
                                        return (
                                            <>
                                                {aTab === 'bookings' && <Card icon={<MousePointerClick size={20} className="text-gold-accent" />} title="Where bookings start" sub={market}>
                                                    {!books.length ? (
                                                        <p className="text-sm text-text-subtle">No “Book” buttons pressed in this period.</p>
                                                    ) : (
                                                        <>
                                                            <div className="space-y-5">
                                                                {books.map((b) => (
                                                                    <div key={b.place}>
                                                                        <div className="flex justify-between gap-4 text-sm mb-2">
                                                                            <span className="text-text-light">{b.label}</span>
                                                                            <span className="text-text-light tabular-nums text-[14px] whitespace-nowrap">{b.clicks} · {ppl(b.people)} · {b.booked} booked</span>
                                                                        </div>
                                                                        <Bar value={b.clicks} max={books[0]?.clicks || 0} />
                                                                    </div>
                                                                ))}
                                                            </div>
                                                            <p className="mt-5 text-[12.5px] text-text-subtle leading-relaxed">
                                                                Presses of each “Book” button. “Booked” counts the {booked} {booked === 1 ? 'booking' : 'bookings'} by where that visitor first pressed one; “No button recorded” means they got to the form some other way.
                                                            </p>
                                                        </>
                                                    )}
                                                </Card>}

                                                {aTab === 'website' && (<>
                                                <Card icon={<ArrowDownToLine size={20} className="text-gold-accent" />} title="How far people scroll" sub={market}>
                                                    {!top ? (
                                                        <p className="text-sm text-text-subtle">No visits recorded in this period.</p>
                                                    ) : (
                                                        <>
                                                            <div className="space-y-4">
                                                                {sections.filter((s) => s.people || s.id !== 'events').map((s) => (
                                                                    <div key={s.id}>
                                                                        <div className="flex justify-between gap-4 text-sm mb-2">
                                                                            <span className="text-text-light">{s.label}</span>
                                                                            <span className="text-text-light tabular-nums text-[14px] whitespace-nowrap">{Math.round((s.people / top) * 100)}% · {ppl(s.people)}</span>
                                                                        </div>
                                                                        <Bar value={s.people} max={top} />
                                                                    </div>
                                                                ))}
                                                            </div>
                                                            <p className="mt-5 text-[12.5px] text-text-subtle leading-relaxed">Share of visitors who reached each part of the page, in page order.</p>
                                                        </>
                                                    )}
                                                </Card>

                                                <Card icon={<HelpCircle size={20} className="text-gold-accent" />} title="FAQ questions opened" sub={market}>
                                                    {!faq.length ? (
                                                        <p className="text-sm text-text-subtle">No FAQ questions opened in this period.</p>
                                                    ) : (
                                                        <div className="space-y-5 max-h-[420px] overflow-y-auto pr-2 custom-scrollbar">
                                                            {faq.map((q) => (
                                                                <div key={q.question}>
                                                                    <div className="flex justify-between gap-4 text-sm mb-2">
                                                                        <span className="text-text-light">{q.question}</span>
                                                                        <span className="text-text-light tabular-nums text-[14px] whitespace-nowrap">{q.opens} · {ppl(q.people)}</span>
                                                                    </div>
                                                                    <Bar value={q.opens} max={faq[0]?.opens || 0} />
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </Card>

                                                <Card icon={<Repeat size={20} className="text-gold-accent" />} title="Site-version switches" sub="Both versions">
                                                    {!switches.length ? (
                                                        <p className="text-sm text-text-subtle">Nobody switched between Global and Indonesia in this period.</p>
                                                    ) : (
                                                        <>
                                                            <div className="space-y-5">
                                                                {switches.map((s) => (
                                                                    <div key={`${s.to}-${s.country}`}>
                                                                        <div className="flex justify-between gap-4 text-sm mb-2">
                                                                            <span className="text-text-light">To {s.to === 'ID' ? 'Indonesia' : 'Global'} <span className="text-text-subtle font-normal">· visitors in {s.country}</span></span>
                                                                            <span className="text-text-light tabular-nums text-[14px] whitespace-nowrap">{s.count} · {ppl(s.people)}</span>
                                                                        </div>
                                                                        <Bar value={s.count} max={switches[0]?.count || 0} />
                                                                    </div>
                                                                ))}
                                                            </div>
                                                            <p className="mt-5 text-[12.5px] text-text-subtle leading-relaxed">Someone in Indonesia switching to Indonesia (or elsewhere switching to Global) means the site guessed their location wrong.</p>
                                                        </>
                                                    )}
                                                </Card>
                                                </>)}
                                            </>
                                        );
                                    })()}

                                    {/* 3. Geography Breakdown: with the visits, on Overview */}
                                    {aTab === 'overview' && (
                                    <div className="bg-surface-1 p-5 rounded-2xl flex flex-col relative min-h-[400px]">
                                        <h3 className="text-[18px] font-semibold text-text-light mb-6 flex items-center gap-2">
                                            <Globe size={20} className="text-teal-accent" />
                                            Geography
                                        </h3>

                                        {isLoading ? (
                                            <div className="absolute inset-0 flex items-center justify-center bg-surface-1/50 backdrop-blur-sm rounded-2xl z-10 border border-adm-line">
                                                <RefreshCcw className="animate-spin text-teal-accent" size={32} />
                                            </div>
                                        ) : (
                                            <div className="flex-grow overflow-y-auto pr-2 custom-scrollbar text-[14px] text-text-light">
                                                <div className="flex justify-between gap-3 pb-2 border-b border-adm-line text-[12.5px] font-semibold text-text-subtle"><span>City</span><span>Visits</span></div>
                                                {data?.locations.map((loc, idx) => (
                                                    <div key={idx} className="flex justify-between gap-3 py-2.5 border-b border-adm-line last:border-0">
                                                        <span className="truncate">{loc.city}, {loc.country}</span><span className="tabular-nums">{loc.count}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                )}
                {/* room for the phone's bottom bar */}
                <div aria-hidden className="h-20 max-sm:h-[calc(53px+env(safe-area-inset-bottom))] lg:hidden" />
            </main>

            {/* PHONE BOTTOM BAR — the day's pages one tap away; the rest are under Menu */}
            <nav aria-label="Main" className={`${sidebarOpen ? 'hidden' : ''} lg:hidden fixed bottom-0 inset-x-0 z-40 bg-surface-1 border-t border-adm-line pb-[env(safe-area-inset-bottom)]`}>
                <div className="grid grid-cols-5 h-[62px] max-sm:h-[52px]">
                    {TAB_BAR.map((id) => {
                        const group = NAV_GROUPS.find((g) => g.items.some((i) => i.id === id))!;
                        const item = group.items.find((i) => i.id === id)!;
                        const active = menuView === id;
                        const Icon = item.icon;
                        return (
                            <button key={id} type="button" onClick={() => { setActiveView(id); setSidebarOpen(false); }} aria-current={active ? 'page' : undefined}
                                className={`relative flex flex-col items-center justify-center gap-[3px] max-sm:gap-[2px] text-[12px] transition-colors [&_svg]:max-sm:w-[21px] [&_svg]:max-sm:h-[21px] ${active ? 'text-lilac font-bold' : 'text-text-subtle font-medium'}`}>
                                <Icon size={23} />
                                {item.name}
                            </button>
                        );
                    })}
                    {/* everything else: the full menu */}
                    {(() => {
                        const elsewhere = !TAB_BAR.includes(menuView);
                        return (
                            <button type="button" onClick={() => setSidebarOpen(true)} aria-label="Menu, more pages"
                                className={`relative flex flex-col items-center justify-center gap-[3px] max-sm:gap-[2px] text-[12px] transition-colors [&_svg]:max-sm:w-[21px] [&_svg]:max-sm:h-[21px] ${elsewhere ? 'text-lilac font-bold' : 'text-text-subtle font-medium'}`}>
                                <Menu size={23} strokeWidth={1.7} />
                                More
                            </button>
                        );
                    })()}
                </div>
            </nav>

            {/* TOAST NOTIFICATION */}
            {toast && (
                <div className={`fixed bottom-20 lg:bottom-6 right-4 lg:right-6 p-4 rounded-xl shadow-2xl flex items-center gap-3 animate-in slide-in-from-right-10 fade-in duration-300 z-50 border ${toast.type === 'success' ? 'bg-green-500/10 border-green-500/20 text-green-400' : 'bg-red-500/10 border-red-500/20 text-red-300'}`}>
                    {toast.type === 'success' ? <CheckCircle size={20} /> : <AlertCircle size={20} />}
                    <span className="font-bold text-sm">{toast.message}</span>
                    <button onClick={() => setToast(null)} className="ml-2 hover:opacity-75">
                        <X size={16} />
                    </button>
                </div>
            )}
        </div>
    );
};

const SummaryCard = ({ icon, label, value, trend, isNegative, loading }: any) => (
    <div className="bg-surface-1 p-4 rounded-2xl flex flex-col gap-2 group min-h-[140px] relative overflow-hidden">
        {loading ? (
            <div className="absolute inset-0 flex items-center justify-center bg-surface-1 z-10">
                <div className="flex flex-col gap-3 w-full px-5">
                    <div className="w-8 h-8 bg-adm-hover rounded-lg animate-pulse" />
                    <div className="h-3 w-20 bg-adm-hover rounded animate-pulse" />
                    <div className="h-8 w-32 bg-adm-hover rounded animate-pulse" />
                </div>
            </div>
        ) : (
            <>
                <div className="flex justify-between items-start">
                    <div className="p-2 rounded-lg bg-surface-2 group-hover:bg-adm-hover transition-colors">
                        {icon}
                    </div>
                    {trend && (
                        <span className={`text-[12.5px] font-bold px-2 py-1 rounded-full ${isNegative ? 'bg-red-500/20 text-red-300' : 'bg-green-500/20 text-green-300'}`}>
                            {trend}
                        </span>
                    )}
                </div>
                <div>
                    <h4 className="text-text-subtle text-sm mb-0.5">{label}</h4>
                    <p className="text-[26px] font-bold tracking-[-0.02em] tabular-nums text-text-light">{value}</p>
                </div>
            </>
        )}
    </div>
);

/** a day on the visits chart, however it arrives ("Dec 25", "20261225", "2026-12-25"): "25 Dec" */
const chartDay = (v: string) => {
    const t = String(v), iso = /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}` : t;
    if (/^\d{4}-\d{2}-\d{2}/.test(iso)) return fmtDate(iso).split(' ').slice(0, 2).join(' ');
    return t.replace(/^([A-Z][a-z]{2}) 0?(\d{1,2})$/, '$2 $1');
};

const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
        // Calculate Total
        const total = payload.reduce((sum: number, entry: any) => sum + (entry.value || 0), 0);

        return (
            <div className="bg-surface-1 border border-adm-line-2 p-4 rounded-xl shadow-xl">
                <p className="text-text-subtle text-[12.5px] font-semibold mb-3">{chartDay(label)}</p>
                <div className="space-y-2">
                    {payload.slice(0).reverse().map((entry: any, index: number) => (
                        <div key={index} className="flex items-center justify-between gap-6 text-sm">
                            <div className="flex items-center gap-2">
                                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
                                <span className="text-text-subtle">{entry.name}</span>
                            </div>
                            <span className="font-bold text-text-light tabular-nums">{entry.value}</span>
                        </div>
                    ))}
                    <div className="pt-2 border-t border-adm-line-2 flex justify-between items-center gap-6 mt-2">
                        <span className="text-lilac font-semibold text-[12.5px]">Total visits</span>
                        <span className="text-lilac font-bold text-[18px] tabular-nums">{total}</span>
                    </div>
                </div>
            </div>
        );
    }
    return null;
};

export default AnalyticsDashboard;
