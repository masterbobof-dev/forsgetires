import { supabase } from './supabaseClient';
import { fold, looseWord, swapLayout, twinsOf } from './searchQuery';

/**
 * The parts analogs directory: every row is one card — which part, from which car it fits, numbers, how sure we are.
 * All rows are loaded once (a few hundred) and searched right on the phone: instant, with Ukrainian/Russian words,
 * a wrong keyboard layout and part numbers typed with or without dashes.
 */

export type AnalogStatus = 'checked' | 'owner' | 'list' | 'catalog' | 'unverified' | 'nofit';
export interface Analog {
  id: number; kind: 'china' | 'military'; brand: string; model: string; model_slug: string; variant: string | null;
  node: string; part: string; donor: string | null; numbers: string[]; status: AnalogStatus; note: string | null;
  source: string | null; topic_id: number | null; sort: number;
}
export interface ShopMatch { num: string; id: number; title: string; slug: string | null; price: string | null; in_stock: boolean }

export const STATUS: Record<AnalogStatus, { label: string; short: string; icon: string; cls: string; help: string }> = {
  checked: { label: 'Перевірено нами', short: 'Перевірено', icon: '✅', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40', help: 'Ставили самі — працює.' },
  owner: { label: 'Поставив власник', short: 'Досвід власника', icon: '🔧', cls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30', help: 'Власник машини пише, що сам встановив. Це один досвід, а не гарантія — звіряйте розміри.' },
  catalog: { label: 'За каталогом', short: 'Каталог', icon: '📘', cls: 'bg-sky-500/10 text-sky-300 border-sky-500/30', help: 'Збіг номерів у каталозі. Обов’язково звіряйте за VIN і модифікацією.' },
  list: { label: 'Форумний список', short: 'Зі списку', icon: '📋', cls: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30', help: 'Номер або донор із форумного списку аналогів; окремого звіту про встановлення немає.' },
  unverified: { label: 'На перевірці', short: 'Не перевірено', icon: '❓', cls: 'bg-amber-500/10 text-amber-300 border-amber-500/30', help: 'Знахідка без точного номера чи підтвердження. Не купуйте наосліп.' },
  nofit: { label: 'НЕ підходить', short: 'Не підходить', icon: '⛔', cls: 'bg-red-500/15 text-red-300 border-red-500/40', help: 'Перевірено, що не стає або небезпечно. Це попередження, а не порада.' },
};
/** order of statuses inside a node: the surest first, «does not fit» last */
export const STATUS_ORDER: AnalogStatus[] = ['checked', 'owner', 'catalog', 'list', 'unverified', 'nofit'];

export const NODES: { name: string; icon: string; safety?: boolean }[] = [
  { name: 'Гальма', icon: '🛑', safety: true }, { name: 'Підвіска', icon: '🔩', safety: true }, { name: 'Рульове', icon: '🎯', safety: true },
  { name: 'Трансмісія', icon: '⚙️', safety: true }, { name: 'Двигун', icon: '🔧' }, { name: 'Паливна система', icon: '⛽', safety: true },
  { name: 'Електрика і світло', icon: '💡' }, { name: 'Опалення і клімат', icon: '🌡️' }, { name: 'Кузов і салон', icon: '🚪' },
  { name: 'Колеса і диски', icon: '🛞' }, { name: 'Інше', icon: '📦' },
];
export const nodeInfo = (n: string) => NODES.find(x => x.name === n) || { name: n, icon: '📦' };

export const KINDS = { china: 'Китайські авто', military: 'Військові та робочі авто' } as const;
export const analogsPath = (slug?: string | null, q?: string) => `/forum/analogy${slug ? `-${slug}` : ''}${q ? `?q=${encodeURIComponent(q)}` : ''}`;
/** the model without its brand at the start («Chery Tiggo T11» → «Tiggo T11») */
export const shortModel = (a: Pick<Analog, 'brand' | 'model'>) => (a.model.startsWith(a.brand + ' ') ? a.model.slice(a.brand.length + 1) : a.model);

let cache: Promise<Analog[]> | null = null;
export const fetchAnalogs = (): Promise<Analog[]> => {
  if (!cache) {
    cache = Promise.resolve(supabase.from('forum_analogs').select('id, kind, brand, model, model_slug, variant, node, part, donor, numbers, status, note, source, topic_id, sort').order('sort').limit(5000))
      .then(({ data, error }) => { if (error) throw error; return (data || []) as Analog[]; });
    cache.catch(() => { cache = null; });
  }
  return cache;
};

export const shopMatches = async (numbers: string[]): Promise<Map<string, ShopMatch[]>> => {
  const map = new Map<string, ShopMatch[]>();
  const list = [...new Set(numbers.map(compact).filter(n => n.length >= 5))].slice(0, 80);
  if (!list.length) return map;
  const { data } = await supabase.rpc('forum_analog_shop', { p_numbers: list });
  for (const r of (data || []) as ShopMatch[]) { const a = map.get(r.num) || []; if (a.length < 3) a.push(r); map.set(r.num, a); }
  return map;
};
export const compact = (n: string) => n.toUpperCase().replace(/[^0-9A-Z]/g, '');

// ---------- search ----------
/** Ukrainian and Russian names of the same parts (the notes are mostly in Russian, people type both) */
const SYN: string[][] = [
  ['кульов', 'шаров'], ['пильов', 'пильник', 'пыльник'], ['важ', 'рычаг', 'рычаж'], ['гальм', 'тормоз'], ['ступиц', 'маточин'],
  ['підшипник', 'подшипник'], ['ремін', 'ремен', 'ремн'], ['фільтр', 'фильтр'], ['свіч', 'свеч'], ['зчеплен', 'сцеплен'],
  ['стійк', 'стойк'], ['радіатор', 'радиатор'], ['пічк', 'печк', 'отопит'], ['дзеркал', 'зеркал'], ['двер', 'двір'], ['скло', 'стекл'],
  ['рульов', 'рулев'], ['ресор', 'рессор'], ['хрестовин', 'крестовин'], ['глушник', 'глушител'], ['палив', 'топлив'],
  ['олив', 'масл'], ['натягувач', 'натяжител', 'натяжн'], ['подушк', 'опор'], ['наконечник'], ['тяг'], ['помп'],
  ['амортизатор', 'аморт'], ['генератор'], ['стартер'], ['датчик'], ['колодк'], ['диск'], ['барабан'], ['сайлентблок', 'сайлент'],
  ['стабілізатор', 'стабилизатор'], ['втулк'], ['пружин'], ['прокладк'], ['сальник'], ['форсунк'], ['термостат'], ['кардан'],
  ['шрус', 'граната'], ['піввіс', 'полуос'], ['цилиндр', 'циліндр'], ['суппорт', 'супорт'], ['ліхтар', 'фонар'], ['фар'],
  ['вимикач', 'выключател', 'перемикач', 'переключател'], ['склоочисн', 'стеклоочист', 'двірник', 'дворник'],
];
const synonymsOf = (w: string): string[] => {
  for (const g of SYN) for (const stem of g) if (w.startsWith(stem) || (w.length >= 4 && stem.startsWith(w))) return g;
  return [];
};

type Indexed = Analog & { hay: string; nums: string };
const indexCache = new WeakMap<Analog[], Indexed[]>();
const indexed = (all: Analog[]): Indexed[] => {
  let r = indexCache.get(all);
  if (!r) {
    r = all.map(a => ({
      ...a,
      hay: ' ' + fold([a.part, a.donor, a.note, a.model, a.variant, a.node, a.numbers.join(' ')].filter(Boolean).join(' ')) + ' ',
      nums: ' ' + a.numbers.map(compact).join(' ') + ' ',
    }));
    indexCache.set(all, r);
  }
  return r;
};
const rx = (w: string) => w.replace(/\./g, '[.]').replace(/_/g, '.');

/** does one typed word fit this card (its Ukrainian/Russian spellings and twins count too) */
const wordTest = (raw: string): ((x: Indexed) => boolean) => {
  const w = raw.toLowerCase();
  const num = compact(w);
  const isNum = /\d/.test(w) && num.length >= 3;
  const alts = [...new Set([fold(w), fold(looseWord(w)), ...twinsOf(w).map(fold), ...synonymsOf(w).map(a => fold(looseWord(a)))].filter(Boolean))];
  const rxs = alts.map(a => new RegExp(`[ ]${rx(a)}`));
  return x => (isNum && x.nums.includes(` ${num}`) ) || (isNum && num.length >= 5 && x.nums.includes(num)) || rxs.some(r => r.test(x.hay));
};

/** cards that fit what was typed; the surest and the closest first */
export const searchAnalogs = (all: Analog[], query: string, filter?: (a: Analog) => boolean): Analog[] => {
  const run = (q: string) => {
    const words = q.toLowerCase().split(/[\s,;]+/).filter(w => fold(w).replace(/ /g, '').length >= 2);
    if (!words.length) return [];
    const tests = words.map(wordTest);
    return indexed(all).filter(x => (!filter || filter(x)) && tests.every(t => t(x)));
  };
  let found = run(query);
  if (!found.length) { const sw = swapLayout(query); if (sw) found = run(sw); }
  const rank = (a: Analog) => STATUS_ORDER.indexOf(a.status);
  return found.sort((a, b) => rank(a) - rank(b) || a.sort - b.sort);
};

// the model looked at last (shown on the forum's front page)
const LAST_KEY = 'forum_last_model';
export const rememberModel = (a: Pick<Analog, 'model' | 'model_slug'>) => { try { localStorage.setItem(LAST_KEY, JSON.stringify({ model: a.model, slug: a.model_slug })); } catch { /* private mode */ } };
export const lastModel = (): { model: string; slug: string } | null => { try { return JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch { return null; } };
