// The AI agent's drafts (Daily work > AI agent), kept on the server (server/agent.js).
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '';

/** one picture of a post: its layout (t), its words in order, and what's painted on it */
export interface AgentSlide {
    t: 'pickCover' | 'pickCard' | 'cardCover' | 'idea' | 'cardEnd' | 'listCover' | 'listItem' | 'howCover' | 'howStep' | 'thought' | 'joke' | 'ask';
    text: string[];
    tone: string;
    card?: string; cards?: string[]; art?: string; n?: number;
}
export interface AgentItem {
    id: string;
    kind: 'post' | 'story' | 'seo';
    status: 'waiting' | 'planned' | 'done' | 'skipped';
    title: string;
    day?: string; time?: string;
    look?: string; slides?: AgentSlide[];
    big?: string; small?: string; sky?: number; caption?: string;
    found?: string; change?: string;
    updatedAt: string;
}
export interface AgentList { items: AgentItem[]; ready: boolean; due: boolean; made?: number; partly?: boolean; item?: AgentItem }
export interface AgentAsk { kind: 'post' | 'campaign' | 'seo'; shape: '' | 'one' | 'several' | 'story'; about: string; from: string; to: string }

/** fired with the new list whenever it changes, so the menu's count follows */
export const AGENT_CHANGED = 'mt:agent-changed';

async function call(path = '', method = 'GET', body?: unknown): Promise<AgentList> {
    const res = await fetch(`${API_BASE}/api/admin/agent${path}`, {
        method, credentials: 'include',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('authToken') || ''}` },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || 'It didn’t work this time. Try again in a minute.');
    window.dispatchEvent(new CustomEvent(AGENT_CHANGED, { detail: out }));
    return out as AgentList;
}

export const loadAgent = () => call();
/** makes whatever is due now (Monday's drafts, the month's SEO check) */
export const runAgent = () => call('/run', 'POST', {});
export const askAgent = (ask: AgentAsk) => call('/ask', 'POST', ask);
/** new words; other: as another kind of post */
export const writeAgain = (id: string, other = false) => call(`/${id}/again`, 'POST', { other });
export const changeAgent = (id: string, change: Partial<Pick<AgentItem, 'big' | 'small' | 'caption' | 'day' | 'time' | 'status'>> & { slides?: string[][] }) => call(`/${id}`, 'PUT', change);
