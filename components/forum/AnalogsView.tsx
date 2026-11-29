import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ChevronDown, ChevronRight, Copy, Check, MessageSquare, ShoppingCart, Loader2, X, Info, ArrowLeft } from 'lucide-react';
import { linkClick, navigateTo } from '../../navigation';
import { productPath } from '../../productUrl';
import { forumPath } from '../../forum';
import {
  fetchAnalogs, searchAnalogs, rememberModel, shopMatches, compact, analogsPath, shortModel, nodeInfo, NODES, STATUS, STATUS_ORDER, KINDS,
  type Analog, type AnalogStatus, type ShopMatch,
} from '../../forumAnalogs';

/**
 * «Аналоги запчастин»: a search line, brands → models, and on a model's page its parts by nodes (brakes, suspension…).
 * Each record is a card: the part, the car it comes from, numbers to copy, how sure it is, a note, «in the shop», «discuss».
 * The explanations of the marks are one tap away, not a wall of text before the list.
 */

const SURE: AnalogStatus[] = ['checked', 'owner', 'catalog'];

const Badge: React.FC<{ s: AnalogStatus }> = ({ s }) => {
  const [open, setOpen] = useState(false);
  const st = STATUS[s];
  return (
    <span className="relative inline-block">
      <button type="button" onClick={() => setOpen(o => !o)} className={`text-[11px] font-black px-2 py-0.5 rounded-full border ${st.cls}`}>{st.icon} {st.short}</button>
      {open && (
        <span onClick={() => setOpen(false)} className="absolute z-20 left-0 top-7 w-64 bg-zinc-800 border border-zinc-600 rounded-xl p-3 text-xs text-zinc-200 shadow-xl font-normal">
          <b className="block mb-1">{st.icon} {st.label}</b>{st.help}
        </span>
      )}
    </span>
  );
};

const NumberChip: React.FC<{ n: string }> = ({ n }) => {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={() => { navigator.clipboard?.writeText(n).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => undefined); }}
      title="Скопіювати номер" className="inline-flex items-center gap-1 font-mono text-xs font-bold bg-black/50 border border-zinc-700 hover:border-[#FFC300] text-white rounded-lg px-2 py-1">
      {n} {done ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} className="text-zinc-500" />}
    </button>
  );
};

const Card: React.FC<{ a: Analog; shop: Map<string, ShopMatch[]>; showModel?: boolean }> = ({ a, shop, showModel }) => {
  const [more, setMore] = useState(false);
  const goods = a.numbers.flatMap(n => shop.get(compact(n)) || []);
  const longNote = (a.note || '').length > 140;
  return (
    <li className={`bg-zinc-900 border rounded-2xl p-3.5 ${a.status === 'nofit' ? 'border-red-900/60' : 'border-zinc-800'}`}>
      <div className="flex flex-wrap items-center gap-2 mb-1.5">
        <Badge s={a.status} />
        {showModel && <a href={analogsPath(a.model_slug)} onClick={linkClick(analogsPath(a.model_slug))} className="text-[11px] font-bold text-[#FFC300] hover:underline">{a.model}</a>}
      </div>
      <h3 className={`font-bold leading-snug ${a.status === 'nofit' ? 'text-red-200' : 'text-white'}`}>{a.part}</h3>
      {a.donor && <p className="text-sm text-zinc-300 mt-0.5"><span className="text-zinc-500">{a.status === 'nofit' ? 'не ставити з:' : 'підходить з:'}</span> <b>{a.donor}</b></p>}
      {a.numbers.length > 0 && <div className="flex flex-wrap gap-1.5 mt-2">{a.numbers.map(n => <NumberChip key={n} n={n} />)}</div>}
      {a.note && (
        <p className={`text-xs text-zinc-400 mt-2 leading-relaxed ${!more && longNote ? 'line-clamp-2' : ''}`}>
          {a.note}{a.source ? <span className="text-zinc-600"> · {a.source}</span> : null}
        </p>
      )}
      {longNote && <button type="button" onClick={() => setMore(m => !m)} className="text-[11px] text-zinc-500 font-bold mt-0.5">{more ? 'Згорнути' : 'Детальніше'}</button>}
      {a.variant && <p className="text-[11px] text-zinc-600 mt-1">{a.variant}</p>}
      <div className="flex flex-wrap gap-2 mt-2.5">
        {goods.slice(0, 2).map(g => (
          <a key={g.id} href={productPath(g)} onClick={linkClick(productPath(g))} className="inline-flex items-center gap-1.5 bg-[#FFC300] text-black text-xs font-black rounded-lg px-2.5 py-1.5 max-w-full">
            <ShoppingCart size={14} className="shrink-0" /> <span className="truncate">{g.in_stock ? 'Є в магазині' : 'Під замовлення'}{g.price ? ` · ${g.price} грн` : ''}</span>
          </a>
        ))}
        {a.topic_id && (
          <a href={forumPath({ id: a.topic_id, title: `Аналоги запчастин ${a.model}` })} onClick={linkClick(forumPath({ id: a.topic_id, title: `Аналоги запчастин ${a.model}` }))}
            className="inline-flex items-center gap-1.5 border border-zinc-700 text-zinc-300 hover:border-zinc-500 text-xs font-bold rounded-lg px-2.5 py-1.5">
            <MessageSquare size={14} /> Обговорити
          </a>
        )}
      </div>
    </li>
  );
};

/** the shop's goods with the numbers of the cards on the screen */
const useShop = (cards: Analog[]) => {
  const [shop, setShop] = useState<Map<string, ShopMatch[]>>(new Map());
  const key = cards.slice(0, 60).map(c => c.id).join(',');
  useEffect(() => {
    let off = false;
    shopMatches(cards.slice(0, 60).flatMap(c => c.numbers)).then(m => { if (!off) setShop(m); }, () => undefined);
    return () => { off = true; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return shop;
};

const Legend: React.FC = () => {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-6 bg-zinc-900/60 border border-zinc-800 rounded-2xl">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center gap-2 px-4 py-3 text-sm font-bold text-zinc-300">
        <Info size={16} className="text-[#FFC300]" /> Що означають позначки і як цим користуватися {open ? <ChevronDown size={16} className="ml-auto" /> : <ChevronRight size={16} className="ml-auto" />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-2 text-sm text-zinc-400">
          {STATUS_ORDER.map(s => <p key={s}><b className="text-zinc-200">{STATUS[s].icon} {STATUS[s].label}</b> — {STATUS[s].help}</p>)}
          <p className="pt-2 border-t border-zinc-800">Описи подано так, як їх написали власники машин (часто російською). Перед покупкою звіряйте номер за VIN або приносьте стару деталь — підберемо: <a href="tel:+380991674424" className="text-[#FFC300] font-bold">099 167 44 24</a>.</p>
        </div>
      )}
    </div>
  );
};

const AnalogsView: React.FC<{ slug: string | null }> = ({ slug }) => {
  const [all, setAll] = useState<Analog[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [sure, setSure] = useState(false);
  const [kind, setKind] = useState<'all' | 'china' | 'military'>('all');
  const [brand, setBrand] = useState<string | null>(null);
  const [openNodes, setOpenNodes] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(40);
  const inputRef = useRef<HTMLInputElement>(null);
  /** the brand whose models were last scrolled to (the list of models opens below the brands) */
  const brandRef = useRef<string | null>(null);

  useEffect(() => { fetchAnalogs().then(setAll, () => setFailed(true)); }, []);
  useEffect(() => { setLimit(40); }, [q, slug, sure]);
  // keep the search in the address (back button and sharing work)
  useEffect(() => {
    const t = setTimeout(() => {
      const url = analogsPath(slug, q.trim() || undefined);
      if (url !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, '', url);
    }, 400);
    return () => clearTimeout(t);
  }, [q, slug]);

  const modelRows = useMemo(() => (all && slug ? all.filter(a => a.model_slug === slug) : []), [all, slug]);
  const model = modelRows[0];
  useEffect(() => {
    document.title = model ? `Аналоги запчастин ${model.model} — форум «Форсаж»` : 'Аналоги запчастин — довідник форуму «Форсаж»';
    if (model) rememberModel(model);
  }, [model]);

  const filter = (a: Analog) => (!sure || SURE.includes(a.status)) && (!slug || a.model_slug === slug);
  const results = useMemo(() => (all && q.trim() ? searchAnalogs(all, q, filter) : null), [all, q, sure, slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = results || (slug ? modelRows.filter(a => !sure || SURE.includes(a.status)) : []);
  const shop = useShop(results ? results.slice(0, limit) : shown);

  // brands and models (the start page)
  const brands = useMemo(() => {
    const m = new Map<string, { kind: Analog['kind']; models: Map<string, { slug: string; name: string; n: number; sure: number }> }>();
    for (const a of all || []) {
      const b = m.get(a.brand) || { kind: a.kind, models: new Map() };
      const x = b.models.get(a.model_slug) || { slug: a.model_slug, name: shortModel(a), n: 0, sure: 0 };
      x.n++; if (SURE.includes(a.status)) x.sure++;
      b.models.set(a.model_slug, x); m.set(a.brand, b);
    }
    return [...m.entries()].map(([name, v]) => ({ name, kind: v.kind, models: [...v.models.values()], n: [...v.models.values()].reduce((s, x) => s + x.n, 0) }))
      .sort((a, b) => b.n - a.n);
  }, [all]);

  if (failed) return <p className="text-zinc-400 py-10 text-center">Не вдалося завантажити довідник. Перевірте інтернет і оновіть сторінку.</p>;
  if (!all) return <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-[#FFC300]" size={32} /></div>;

  const searchBox = (
    <div className="sticky z-30 -mx-4 px-4 py-2 bg-[#09090b]/95 backdrop-blur" style={{ top: 'var(--header-h, 64px)' }}>
      <div className="relative">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} inputMode="search" enterKeyHint="search"
          placeholder={model ? 'Деталь або номер: «кульова», «колодки»…' : 'Деталь, машина чи номер: «пильник ШРУС»'}
          className="w-full bg-zinc-900 border border-zinc-700 focus:border-[#FFC300] rounded-2xl pl-10 pr-10 py-3 text-white text-base outline-none" />
        {q && <button type="button" onClick={() => { setQ(''); inputRef.current?.focus(); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-label="Очистити"><X size={18} /></button>}
      </div>
      <label className="inline-flex items-center gap-2 mt-2 text-xs text-zinc-400 font-bold">
        <input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} className="w-4 h-4 accent-[#FFC300]" /> Тільки перевірені (власник або каталог)
      </label>
    </div>
  );

  const crumbs = (
    <nav className="flex flex-wrap items-center gap-1 text-xs font-bold text-zinc-500 mb-3">
      <a href="/forum" onClick={linkClick('/forum')} className="hover:text-white">Форум</a><ChevronRight size={12} />
      <a href={analogsPath()} onClick={linkClick(analogsPath())} className="hover:text-white">Аналоги запчастин</a>
      {model && <><ChevronRight size={12} /><span className="text-zinc-300">{model.model}</span></>}
    </nav>
  );

  // --- search results (everywhere, or inside one model) ---
  if (results) {
    return (
      <div>
        {crumbs}
        {searchBox}
        <p className="text-sm text-zinc-400 my-3">{results.length ? <>Знайдено: <b className="text-white">{results.length}</b>{model ? ` на ${model.model}` : ''}</> : 'Нічого не знайдено. Спробуйте коротше слово («колод», «кульов») або номер без пробілів.'}</p>
        {results.length === 0 && model && <button type="button" onClick={() => navigateTo(analogsPath(null, q))} className="text-[#FFC300] text-sm font-bold mb-3">Шукати на всіх машинах →</button>}
        <ul className="space-y-2.5">{results.slice(0, limit).map(a => <Card key={a.id} a={a} shop={shop} showModel={!model} />)}</ul>
        {results.length > limit && <button type="button" onClick={() => setLimit(l => l + 40)} className="w-full mt-3 py-3 rounded-xl bg-zinc-800 text-white font-bold">Показати ще</button>}
        <Legend />
      </div>
    );
  }

  // --- one model: its parts by nodes ---
  if (slug) {
    if (!model) return <div>{crumbs}<p className="text-zinc-400 py-6">Такої машини в довіднику немає. <a href={analogsPath()} onClick={linkClick(analogsPath())} className="text-[#FFC300] font-bold">Усі машини</a></p></div>;
    const byNode = NODES.map(n => ({ ...n, rows: shown.filter(a => a.node === n.name).sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.sort - b.sort) })).filter(n => n.rows.length);
    const topics = [...new Set(modelRows.map(a => a.topic_id).filter(Boolean))] as number[];
    const owners = modelRows.filter(a => SURE.includes(a.status)).length;
    const toggle = (n: string) => setOpenNodes(s => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; });
    return (
      <div>
        {crumbs}
        <h1 className="text-2xl md:text-3xl font-black text-white leading-tight">Аналоги запчастин {model.model}</h1>
        <p className="text-sm text-zinc-400 mt-1 mb-2"><b className="text-white">{modelRows.length}</b> замін з інших машин · <b className="text-emerald-300">{owners}</b> підтверджено власниками або каталогом</p>
        {searchBox}
        <div className="flex flex-wrap gap-1.5 my-3">
          {byNode.map(n => (
            <button key={n.name} type="button" onClick={() => { setOpenNodes(new Set([n.name])); document.getElementById(`node-${n.name}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
              className="text-xs font-bold bg-zinc-900 border border-zinc-800 hover:border-[#FFC300] text-zinc-200 rounded-full px-3 py-1.5">{n.icon} {n.name} <span className="text-zinc-500">{n.rows.length}</span></button>
          ))}
        </div>
        <div className="space-y-2.5">
          {byNode.map(n => {
            const open = openNodes.has(n.name) || byNode.length === 1;
            return (
              <section key={n.name} id={`node-${n.name}`} style={{ scrollMarginTop: 'calc(var(--header-h, 64px) + 90px)' }} className="bg-zinc-950 border border-zinc-800 rounded-2xl">
                <button type="button" onClick={() => toggle(n.name)} className="w-full flex items-center gap-3 px-4 py-3.5 text-left">
                  <span className="text-2xl">{n.icon}</span>
                  <span className="flex-1"><span className="block font-black text-white text-lg">{n.name}</span>
                    <span className="block text-xs text-zinc-500">{n.rows.length} {n.rows.length === 1 ? 'заміна' : n.rows.length < 5 ? 'заміни' : 'замін'}{n.rows.some(r => r.status === 'nofit') ? ' · є «не підходить»' : ''}</span></span>
                  {open ? <ChevronDown className="text-zinc-400" /> : <ChevronRight className="text-zinc-400" />}
                </button>
                {open && (
                  <div className="px-3 pb-3">
                    {n.safety && <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2 mb-2.5">⚠️ Вузол безпеки: звіряйте розміри й кріплення, після заміни — перевірка у майстра.</p>}
                    <ul className="space-y-2.5">{n.rows.map(a => <Card key={a.id} a={a} shop={shop} />)}</ul>
                  </div>
                )}
              </section>
            );
          })}
        </div>
        {topics.length > 0 && (
          <div className="mt-5 bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
            <p className="text-white font-bold">Ставили щось інше? Розкажіть!</p>
            <p className="text-sm text-zinc-400 mb-3">Напишіть у темі: що поставили, з якої машини, номер і що довелося доробити.</p>
            <a href={forumPath({ id: topics[0], title: `Аналоги запчастин ${model.model}` })} onClick={linkClick(forumPath({ id: topics[0], title: `Аналоги запчастин ${model.model}` }))}
              className="inline-flex items-center gap-2 bg-[#FFC300] text-black font-black rounded-xl px-4 py-2.5 text-sm"><MessageSquare size={16} /> Обговорення {model.model}</a>
          </div>
        )}
        <Legend />
      </div>
    );
  }

  // --- the start: brands → models ---
  const list = brands.filter(b => kind === 'all' || b.kind === kind);
  return (
    <div>
      {crumbs}
      <h1 className="text-2xl md:text-3xl font-black text-white">🔍 Аналоги запчастин</h1>
      <p className="text-sm text-zinc-400 mt-1 mb-2">{all.length} замін для {new Set(all.map(a => a.model_slug)).size} машин: що ставили з інших авто, номери й доробки.</p>
      {searchBox}
      <div className="flex gap-2 my-3 overflow-x-auto">
        {([['all', 'Усі'], ['china', KINDS.china], ['military', KINDS.military]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => { setKind(k); setBrand(null); }} className={`shrink-0 text-sm font-bold rounded-full px-4 py-2 ${kind === k ? 'bg-[#FFC300] text-black' : 'bg-zinc-900 border border-zinc-800 text-zinc-300'}`}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {list.map(b => (
          <button key={b.name} type="button" onClick={() => setBrand(brand === b.name ? null : b.name)}
            className={`text-left rounded-2xl p-3 border transition-colors ${brand === b.name ? 'border-[#FFC300] bg-[#FFC300]/10' : 'border-zinc-800 bg-zinc-900 hover:border-zinc-600'}`}>
            <span className="block font-black text-white text-lg leading-tight">{b.name}</span>
            <span className="block text-xs text-zinc-500">{b.models.length} {b.models.length === 1 ? 'модель' : b.models.length < 5 ? 'моделі' : 'моделей'} · {b.n} замін</span>
          </button>
        ))}
      </div>
      {brand && (
        <div ref={el => { if (el && brandRef.current !== brand) { brandRef.current = brand; el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }} className="mt-3 bg-zinc-950 border border-[#FFC300]/40 rounded-2xl p-2 animate-in fade-in duration-200">
          <p className="px-2 py-1 text-xs font-bold text-zinc-500 uppercase">{brand}: оберіть модель</p>
          {brands.find(b => b.name === brand)?.models.sort((a, b) => b.n - a.n).map(m => (
            <a key={m.slug} href={analogsPath(m.slug)} onClick={linkClick(analogsPath(m.slug))} className="flex items-center gap-3 px-3 py-3 rounded-xl hover:bg-zinc-800/60">
              <span className="flex-1 font-bold text-white">{m.name}</span>
              <span className="text-xs text-zinc-500">{m.n} замін{m.sure ? ` · ${m.sure} ✓` : ''}</span>
              <ChevronRight size={16} className="text-zinc-500" />
            </a>
          ))}
        </div>
      )}
      <Legend />
    </div>
  );
};

export const AnalogsBackLink: React.FC = () => (
  <a href={analogsPath()} onClick={linkClick(analogsPath())} className="inline-flex items-center gap-1 text-sm text-zinc-400 font-bold"><ArrowLeft size={14} /> До довідника</a>
);

export default AnalogsView;
