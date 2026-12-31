import type { AgentItem } from '../../../services/agent';
import { fmtDate } from './format';

// How the AI agent's drafts are named, coloured and dated, in its list and its popups.
export const KIND_WORD: Record<AgentItem['kind'], string> = { post: 'Instagram post', story: 'Instagram story', seo: 'SEO fix' };
export const KIND_COLOR: Record<AgentItem['kind'], string> = { post: '#C8578F', story: '#C8578F', seo: '#3E7CC9' };

export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
export const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** "Mon, 4 Jan 27" */
export const dayLabel = (day: string) => `${new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}, ${fmtDate(day)}`;
/** its day has passed and it isn't posted yet */
export const isLate = (x: AgentItem) => !!x.day && x.day < today() && (x.status === 'waiting' || x.status === 'planned');

export const TIMES = Array.from({ length: 29 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
