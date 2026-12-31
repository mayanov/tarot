// The AI agent (Daily work > AI agent). It prepares, Sasa decides: every Monday three
// Instagram drafts for that week, once a month an SEO check, and any time what Sasa asks for.
// Everything starts as 'waiting'. Nothing here posts, sends or changes the website.
//
// item: { id, kind: 'post'|'story'|'seo', status: 'waiting'|'planned'|'done'|'skipped', title,
//   day, time, big, small, sky (which picture), caption, edited, about (what was asked),
//   key, found, change (SEO), createdAt, updatedAt }

import crypto from 'crypto';
import * as store from './agentStore.js';
import * as writer from './agentWriter.js';
import * as seo from './agentSeo.js';

const say = (text, code = 400) => Object.assign(new Error(text), { say: text, code });
const NO_KEY = 'The Cloudflare key isn\u2019t set up yet (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_TOKEN on Vercel).';

// days as 'YYYY-MM-DD', in Jakarta
export const jakartaDay = (ms = Date.now()) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
export const mondayOf = (day) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** the Monday to draft for now: this week's, or (the very first time, late in a week) the next */
export const weekDue = (doc, today) => {
  const mon = mondayOf(today);
  if (!doc.week) return today > addDays(mon, 2) ? addDays(mon, 7) : mon;
  return mon > doc.week ? mon : '';
};
/** post, story, post on Tuesday, Thursday and Saturday (those already gone move to the days left) */
export const weekSlots = (week, today) => {
  const days = [1, 3, 5].map((n) => addDays(week, n)).filter((d) => d > today);
  for (let d = addDays(week, 6); days.length < 3 && d > today && d >= week; d = addDays(d, -1)) if (!days.includes(d)) days.push(d);
  return days.sort().map((day, i) => ({ kind: i === 1 ? 'story' : 'post', day, time: '19:00' }));
};
/** n days spread evenly from the first to the last */
export const spread = (from, to, n) => {
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  return Array.from({ length: n }, (_, i) => addDays(from, n === 1 ? 0 : Math.round((i * span) / (n - 1))));
};
/** how many posts a campaign asks for: "4 posts", else 3 to 5 by its length */
export const countIn = (about, days) => {
  const m = /(\d+)\s*(?:x\s*)?(?:instagram\s*)?(?:posts?|postingan|konten|feeds?)\b/i.exec(about);
  return Math.max(1, Math.min(6, days, m ? Number(m[1]) : days >= 21 ? 5 : days >= 10 ? 4 : 3));
};

const SKIES = 4; // how many pictures lib/agentPicture.ts can draw
const make = (x, i, list) => {
  const now = new Date().toISOString();
  return { id: crypto.randomBytes(6).toString('hex'), status: 'waiting', ...(x.kind === 'seo' ? {} : { sky: (list.length + i) % SKIES }), ...x, createdAt: now, updatedAt: now };
};
const shown = (d) => (d.list || []).filter((x) => x.status !== 'skipped');
const answer = (d, more = {}) => {
  const today = jakartaDay();
  return { items: shown(d), ready: writer.isSetUp(), due: (writer.isSetUp() && !!weekDue(d, today)) || d.month !== today.slice(0, 7), ...more };
};

export const list = async () => answer(await store.read());

// a job is claimed first, so two open tabs (or the daily clock) never make the same drafts twice
const CLAIM_MS = 3 * 60_000;
async function claimed(name, isDue, work) {
  let mine = null;
  await store.update((d) => {
    mine = null;
    const what = isDue(d);
    if (!what || Date.now() - (d.claims[name] || 0) < CLAIM_MS) return null;
    mine = { what, doc: d };
    return { ...d, claims: { ...d.claims, [name]: Date.now() } };
  });
  if (!mine) return 0;
  try { return await work(mine.what, mine.doc); }
  catch (e) {
    await store.update((d) => ({ ...d, claims: { ...d.claims, [name]: 0 } })).catch(() => { /* it runs out by itself */ });
    throw e;
  }
}

/** whatever is due now: the week's drafts and the month's SEO check */
export async function runDue() {
  const today = jakartaDay();
  const jobs = [
    claimed('month', (d) => (d.month !== today.slice(0, 7) ? today.slice(0, 7) : ''), async (month) => {
      const found = await seo.check();
      let made = 0;
      await store.update((d) => {
        const now = new Date().toISOString();
        const keys = new Set(found.map((f) => f.key));
        // what was open and is fixed on the website now is done; what's still there isn't listed twice
        const kept = d.list.map((x) => (x.key && !keys.has(x.key) && (x.status === 'planned' || x.status === 'waiting') ? { ...x, status: 'done', updatedAt: now } : x));
        const known = new Set(kept.filter((x) => x.key && x.status !== 'done').map((x) => x.key));
        const add = found.filter((f) => !known.has(f.key)).map((f, i) => make({ kind: 'seo', ...f }, i, d.list));
        made = add.length;
        return { ...d, month, claims: { ...d.claims, month: 0 }, list: [...add, ...kept] };
      });
      return made;
    }),
  ];
  if (writer.isSetUp()) {
    jobs.push(claimed('week', (d) => weekDue(d, today), async (week, doc) => {
      const slots = weekSlots(week, today);
      const words = slots.length ? await writer.writePosts(slots, '', doc.list) : [];
      await store.update((d) => ({ ...d, week, claims: { ...d.claims, week: 0 }, list: [...slots.map((s, i) => make({ ...s, ...words[i] }, i, d.list)), ...d.list] }));
      return slots.length;
    }));
  }
  const done = await Promise.allSettled(jobs);
  const failed = done.filter((r) => r.status === 'rejected');
  failed.forEach((r) => console.error('[agent] a job failed:', r.reason?.message));
  if (failed.length === done.length) throw failed[0].reason;
  return answer(await store.read(), { made: done.reduce((n, r) => n + (r.value || 0), 0), partly: failed.length > 0 });
}

/** what Sasa asked for: { kind: 'post'|'campaign'|'seo', about, from, to } -> drafts, waiting */
export async function ask(input) {
  const kind = ['post', 'campaign', 'seo'].includes(input.kind) ? input.kind : '';
  const about = String(input.about || '').trim().slice(0, 600);
  if (!kind) throw say('Choose what to make.');
  if (!about) throw say('Say what it\u2019s about.');
  if (!writer.isSetUp()) throw say(NO_KEY, 503);
  const today = jakartaDay();
  let items;
  if (kind === 'seo') {
    const now = await seo.page().catch(() => null);
    items = [{ kind: 'seo', about, ...(await writer.writeSeo(about, now)) }];
  } else {
    const from = input.from, to = kind === 'post' ? input.from : input.to;
    if (!isDay(from) || !isDay(to)) throw say('Choose the day.');
    if (from < today) throw say('That day has passed. Choose a later one.');
    if (to < from) throw say('The last day is before the first one.');
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    if (days > 92) throw say('Choose at most three months.');
    const slots = spread(from, to, kind === 'post' ? 1 : countIn(about, days)).map((day) => ({ kind: 'post', day, time: '19:00' }));
    const words = await writer.writePosts(slots, about, (await store.read()).list);
    items = slots.map((s, i) => ({ ...s, about, ...words[i] }));
  }
  const d = await store.update((x) => ({ ...x, list: [...items.map((it, i) => make(it, i, x.list)), ...x.list] }));
  return answer(d, { made: items.length });
}

/** new words for a draft that's still waiting; its day and time stay */
export async function again(id) {
  if (!writer.isSetUp()) throw say(NO_KEY, 503);
  const { list: all } = await store.read();
  const old = all.find((x) => x.id === id);
  if (!old || old.kind === 'seo' || old.status !== 'waiting') throw say('It isn\u2019t waiting any more. Refresh the page.', 409);
  // (what it says now counts as "already made", so the new one is different)
  const [words] = await writer.writePosts([{ kind: old.kind, day: old.day }], old.about || '', all);
  return patch(id, (x) => ({ ...x, ...words, sky: ((x.sky || 0) + 1) % SKIES, edited: false }));
}

async function patch(id, fn) {
  let item = null;
  const d = await store.update((doc) => {
    item = null;
    const list = doc.list.map((x) => (x.id === id ? (item = { ...fn(x), updatedAt: new Date().toISOString() }) : x));
    return item ? { ...doc, list } : null;
  });
  if (!item) throw say('It isn\u2019t in the list any more. Refresh the page.', 404);
  return answer(d, { item });
}

const TEXT = { big: 60, small: 90, caption: 2200 }; // (Instagram's own limit for a caption)
const NEXT = { waiting: ['planned', 'skipped'], planned: ['done', 'waiting', 'skipped'], done: ['planned'], skipped: ['waiting'] };
/** Sasa's changes to the words, day and time, and the decision (status) */
export function change(id, input) {
  return patch(id, (x) => {
    const next = { ...x };
    if (x.kind !== 'seo') {
      for (const [k, max] of Object.entries(TEXT)) {
        if (typeof input[k] !== 'string') continue;
        const v = input[k].replace(/\r/g, '').trim().slice(0, max);
        if (v !== (x[k] || '')) { next[k] = v; next.edited = true; }
      }
      if (input.day !== undefined) { if (!isDay(input.day)) throw say('Choose the day.'); next.day = input.day; }
      if (input.time !== undefined) { if (!isTime(input.time)) throw say('Choose the time.'); next.time = input.time; }
      if (!next.big) throw say('The picture needs its words.');
      if (x.kind === 'post' && !next.caption) throw say('The caption is empty.');
    }
    if (input.status !== undefined && input.status !== x.status) {
      if (!(NEXT[x.status] || []).includes(input.status)) throw say('It was changed somewhere else. Refresh the page.', 409);
      if (input.status === 'planned' && x.status === 'waiting' && x.kind !== 'seo' && next.day < jakartaDay()) throw say('That day has passed. Choose a later one.');
      next.status = input.status;
    }
    return next;
  });
}
