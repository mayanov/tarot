// The AI agent's monthly SEO check: reads the live website the way Google first sees it and
// lists what's missing. Plain checks, no AI, so everything it says it found is really there.

const SITE = 'https://tarotreadingbymayanov.com';
const HOST = new URL(SITE).host;

async function get(path) {
  const res = await fetch(SITE + path, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'website-check' } });
  return { status: res.status, text: await res.text() };
}
const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const squash = (s) => unescape(String(s || '')).replace(/\s+/g, ' ').trim();
/** a tag's attributes, whatever their order */
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)].map((m) => [m[1].toLowerCase(), m[3] ?? m[4] ?? '']));

export function facts(html) {
  const head = html.replace(/<!--[\s\S]*?-->/g, '');
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => attrs(m[0]));
  const meta = (k) => squash(metas.find((m) => (m.name || m.property || '').toLowerCase() === k)?.content);
  const canonical = [...head.matchAll(/<link\b[^>]*>/gi)].map((m) => attrs(m[0])).find((l) => l.rel === 'canonical')?.href || '';
  return {
    title: squash((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head) || [])[1]), description: meta('description'),
    ogUrl: meta('og:url'), ogImage: meta('og:image'), canonical, noindex: /noindex/i.test(meta('robots')),
    business: /application\/ld\+json/i.test(head),
  };
}

const away = (url) => { try { const h = new URL(url).host; return h.replace(/^www\./, '') !== HOST ? h : ''; } catch { return ''; } };

/** the page's facts and what the two files say -> what to fix, the most useful first */
export function findings(f, hasSitemap, hasRobots) {
  const out = [];
  const add = (key, title, found, change) => out.push({ key, title, found, change });
  if (f.noindex) add('noindex', 'Let Google show your website', 'Your website tells Google not to show it in search results.', 'Remove the "noindex" line from the page.');
  if (!hasSitemap) {
    add('sitemap', 'Give Google a list of your pages',
      `Your website has no sitemap, the small file that tells Google which pages exist.${hasRobots ? '' : ' It has no robots.txt either, the file where Google looks for it.'}`,
      `Add sitemap.xml${hasRobots ? ' and name it in robots.txt' : ' and a robots.txt that points to it'}. Visitors see no difference.`);
  }
  const old = [f.ogUrl, f.ogImage, f.canonical].map(away).find(Boolean);
  if (old) {
    add('address', 'Use your own address everywhere', `When someone shares your website, the link or picture still points to the old address, ${old}.`,
      `Change it to ${HOST}. Visitors see no difference.`);
  }
  if (!f.canonical) {
    add('canonical', 'Tell Google your main address', 'The page doesn\u2019t say which address is the main one, so Google has to choose between copies.',
      `Add one line naming ${SITE}/ as the main address. Visitors see no difference.`);
  }
  if (f.title && !/tarot (online|indonesia|jakarta)|(baca|jasa) tarot/i.test(`${f.title} ${f.description}`)) {
    add('words', 'Use words people in Indonesia type', `On Google your website shows as \u201c${f.title}\u201d. The title and description are only in English, so someone searching in Indonesian may not find you.`,
      'New title: \u201cMayanov Tarot | Tarot Online Indonesia & Global\u201d. New description: \u201cBaca tarot online bareng Mayanov lewat chat, call, atau meetup. Honest, kind tarot readings in Indonesian and English.\u201d');
  }
  if (!f.business) {
    add('business', 'Introduce yourself to Google', 'The page has no business details written for Google: your name, what you do and your Instagram.',
      'Add them in the page\u2019s code, in the form Google reads. Visitors see no difference.');
  }
  return out;
}

export const page = async () => facts((await get('/')).text);

export async function check() {
  const [home, map, robots] = await Promise.all([get('/'), get('/sitemap.xml'), get('/robots.txt')]);
  if (home.status !== 200) throw new Error(`the website answered ${home.status}`);
  // (a missing file must really be a 404: a server error says nothing about it)
  if (map.status >= 500 || robots.status >= 500) throw new Error('the website is having trouble');
  return findings(facts(home.text),
    map.status === 200 && /<(urlset|sitemapindex)\b/i.test(map.text),
    robots.status === 200 && /user-agent\s*:/i.test(robots.text));
}
