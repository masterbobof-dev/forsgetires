import React, { useEffect, useMemo, useState } from 'react';
import { Search, ChevronRight, X, Car as CarIcon, Flame, Clock } from 'lucide-react';
import { linkClick } from '../../navigation';
import { fetchTopics, fetchMyCars, rootSections, childSections, sectionSlugs, type ForumSection, type ForumTopic, type Car } from '../../forum';
import { fetchAnalogs, searchAnalogs, analogsPath, lastModel, STATUS, type Analog } from '../../forumAnalogs';
import { fold } from '../../searchQuery';

/**
 * The forum's front page: one search for topics and the analogs directory, «my car», big tiles of the sections,
 * and the topics — new or popular.
 */

type Stats = Record<string, { topics: number; replies: number; last: string | null }>;
const ICONS: Record<string, string> = {
  shyny: '🛞', dysky: '💿', akb: '🔋', remont: '🔧', masla: '🛢️', 'kytayski-avto': '🚙', 'viyskovi-avto': '🪖',
  'synelnykove-adresy': '📍', inshe: '💬',
};
const sectionHref = (slug: string) => `/forum?c=${slug}`;

/** which models of the directory are the person's cars (by make and model words) */
const carModels = (cars: Car[], all: Analog[]) => {
  const models = [...new Map(all.map(a => [a.model_slug, a])).values()];
  const out: { car: Car; a: Analog; n: number }[] = [];
  for (const c of cars) {
    const make = fold(c.make), words = fold(c.model).split(' ').filter(w => w.length >= 2);
    const hit = models.find(m => fold(m.model).includes(make) && words.some(w => ` ${fold(m.model)} `.includes(` ${w}`)));
    if (hit) out.push({ car: c, a: hit, n: all.filter(x => x.model_slug === hit.model_slug).length });
  }
  return out;
};

const ForumHome: React.FC<{
  sections: ForumSection[]; stats: Stats; latest: ForumTopic[]; userId?: string;
  header: React.ReactNode; extras?: React.ReactNode; TopicRow: React.FC<{ t: ForumTopic; all: ForumSection[]; showSection?: boolean }>;
}> = ({ sections, stats, latest, userId, header, extras, TopicRow }) => {
  const [q, setQ] = useState('');
  const [topics, setTopics] = useState<ForumTopic[] | null>(null);
  const [analogs, setAnalogs] = useState<Analog[]>([]);
  const [tab, setTab] = useState<'new' | 'popular'>('new');
  const [popular, setPopular] = useState<ForumTopic[] | null>(null);
  const [mine, setMine] = useState<{ car: Car; a: Analog; n: number }[]>([]);
  const [seen] = useState(lastModel);

  useEffect(() => { fetchAnalogs().then(setAnalogs, () => undefined); }, []);
  useEffect(() => {
    if (!userId || !analogs.length) { setMine([]); return; }
    fetchMyCars().then(cars => setMine(carModels(cars, analogs)), () => undefined);
  }, [userId, analogs]);
  useEffect(() => {
    if (tab === 'popular' && !popular) fetchTopics({ popular: true, limit: 15 }).then(setPopular, () => setPopular([]));
  }, [tab, popular]);
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setTopics(null); return; }
    const t = setTimeout(() => { fetchTopics({ search: s, limit: 30 }).then(setTopics, () => setTopics([])); }, 350);
    return () => clearTimeout(t);
  }, [q]);
  const found = useMemo(() => (q.trim().length >= 2 && analogs.length ? searchAnalogs(analogs, q) : []), [q, analogs]);
  const stat = (slug: string) => sectionSlugs(sections, slug).reduce((a, s) => a + (stats[s]?.topics || 0), 0);
  const searching = q.trim().length >= 2;

  return (
    <>
      {header}
      {/* one search for everything */}
      <div className="sticky z-30 -mx-3 md:-mx-4 px-3 md:px-4 py-2 mb-3 bg-[#09090b]/95 backdrop-blur" style={{ top: 'var(--header-h, 64px)' }}>
        <div className="relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input value={q} onChange={e => setQ(e.target.value)} inputMode="search" enterKeyHint="search" placeholder="Пошук: тема, деталь або номер"
            className="w-full bg-zinc-900 border border-zinc-700 focus:border-[#FFC300] rounded-2xl pl-10 pr-10 py-3 text-white text-base outline-none" />
          {q && <button type="button" onClick={() => setQ('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-label="Очистити"><X size={18} /></button>}
        </div>
      </div>

      {searching ? (
        <div className="space-y-6">
          <section>
            <h2 className="text-sm font-black uppercase text-zinc-400 mb-2">🔍 В аналогах запчастин · {found.length}</h2>
            {found.length === 0 ? <p className="text-sm text-zinc-500">Немає збігів.</p> : (
              <ul className="space-y-1.5">
                {found.slice(0, 5).map(a => (
                  <li key={a.id}>
                    <a href={analogsPath(a.model_slug, q)} onClick={linkClick(analogsPath(a.model_slug, q))} className="flex items-start gap-2 bg-zinc-900 border border-zinc-800 hover:border-[#FFC300] rounded-xl px-3 py-2.5">
                      <span title={STATUS[a.status].label}>{STATUS[a.status].icon}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-white font-bold text-sm leading-snug">{a.part}{a.donor ? <span className="text-zinc-400 font-normal"> ← {a.donor}</span> : null}</span>
                        <span className="block text-[11px] text-[#FFC300] font-bold">{a.model}</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {found.length > 5 && <a href={analogsPath(null, q)} onClick={linkClick(analogsPath(null, q))} className="inline-block mt-2 text-[#FFC300] text-sm font-bold">Усі {found.length} у довіднику →</a>}
          </section>
          <section>
            <h2 className="text-sm font-black uppercase text-zinc-400 mb-2">💬 У темах форуму{topics ? ` · ${topics.length}` : ''}</h2>
            {!topics ? <p className="text-sm text-zinc-500">Шукаємо…</p> : topics.length === 0 ? <p className="text-sm text-zinc-500">Немає збігів. Спробуйте інше слово або створіть тему.</p>
              : <ul className="space-y-2">{topics.map(t => <TopicRow key={t.id} t={t} all={sections} showSection />)}</ul>}
          </section>
        </div>
      ) : (
        <>
          {/* my car(s) and the model looked at last */}
          {(mine.length > 0 || seen) && (
            <div className="flex flex-col gap-2 mb-4">
              {mine.map(({ car, a, n }) => (
                <a key={car.id} href={analogsPath(a.model_slug)} onClick={linkClick(analogsPath(a.model_slug))} className="flex items-center gap-3 bg-zinc-900 border border-emerald-500/30 hover:border-emerald-400 rounded-2xl px-4 py-3">
                  <CarIcon className="text-emerald-400 shrink-0" />
                  <span className="flex-1 min-w-0"><b className="block text-white">Моя машина: {car.make} {car.model}</b><span className="text-xs text-zinc-400">{n} замін з інших авто в довіднику</span></span>
                  <ChevronRight className="text-zinc-500" />
                </a>
              ))}
              {seen && !mine.some(m => m.a.model_slug === seen.slug) && (
                <a href={analogsPath(seen.slug)} onClick={linkClick(analogsPath(seen.slug))} className="flex items-center gap-3 bg-zinc-900 border border-zinc-800 hover:border-zinc-600 rounded-2xl px-4 py-2.5">
                  <Clock size={18} className="text-zinc-400 shrink-0" />
                  <span className="flex-1 min-w-0 text-sm text-zinc-300">Ви дивилися: <b className="text-white">{seen.model}</b></span>
                  <ChevronRight size={18} className="text-zinc-500" />
                </a>
              )}
            </div>
          )}
          {extras}
          {/* the sections as tiles */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 mb-6">
            {rootSections(sections).map(r => {
              const kids = childSections(sections, r.id);
              return (
                <a key={r.id} href={sectionHref(r.slug)} onClick={linkClick(sectionHref(r.slug))}
                  className="bg-zinc-900 border border-zinc-800 hover:border-[#FFC300] rounded-2xl p-3.5 flex flex-col gap-1 transition-colors">
                  <span className="text-3xl leading-none">{ICONS[r.slug] || '💬'}</span>
                  <span className="font-black text-white leading-tight mt-1">{r.name}</span>
                  <span className="text-[11px] text-zinc-500">{stat(r.slug)} тем{kids.length ? ` · ${kids.length} розд.` : ''}</span>
                  {kids.length > 0 && <span className="text-[11px] text-zinc-400 line-clamp-2">{kids.map(k => k.name).join(' · ')}</span>}
                </a>
              );
            })}
          </div>
          {/* topics: new / popular */}
          <div className="flex gap-2 mb-3">
            <button type="button" onClick={() => setTab('new')} className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold ${tab === 'new' ? 'bg-[#FFC300] text-black' : 'bg-zinc-900 border border-zinc-800 text-zinc-300'}`}><Clock size={15} /> Нове</button>
            <button type="button" onClick={() => setTab('popular')} className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold ${tab === 'popular' ? 'bg-[#FFC300] text-black' : 'bg-zinc-900 border border-zinc-800 text-zinc-300'}`}><Flame size={15} /> Популярне</button>
          </div>
          {(() => {
            const list = tab === 'new' ? latest : popular;
            if (!list) return <p className="text-zinc-500 text-sm py-6 text-center">Завантажуємо…</p>;
            if (!list.length) return <p className="text-zinc-400 py-8 text-center">Тут поки немає тем. Станьте першим!</p>;
            return <ul className="space-y-2">{list.map(t => <TopicRow key={t.id} t={t} all={sections} showSection />)}</ul>;
          })()}
        </>
      )}
    </>
  );
};

export default ForumHome;
