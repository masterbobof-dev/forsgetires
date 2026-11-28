import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flag, HelpCircle, Pause, Play, Volume2, VolumeX, X, Plus, Minus, Maximize2, Crosshair } from 'lucide-react';
import {
  makeReplayer, GOLD, wallEdges, closedSquares, innerDot, march, canAct, dist, canDot, canBuild, reach, targets, hireSpots, income, buildingAt, unitAt, home, players,
  COST, HP, HIRED_AT, NAMES_UA, LAND_PER_POINT, LIVE_TICK, liveTick, type BotLevel, type Action, type BuildKind, type UnitKind, type FState,
} from './fortress';
import { buildFx, useFx, unitPose, aimAt, dropOffset, appearScale, shakeOffset, Tank, HeavyTank, Soldier, FxLayer, HealthBar } from './fortressFx';
import { play, unlockSound, soundOn, setSoundOn } from './sound';
import { OreDeposit, MineSite, Scaffold, MineIcon } from './paperMine';

/**
 * The board of «Точки: Фортеці» drawn like a school notebook: blue squares, a red margin, walls and dots in ballpoint
 * ink, cities hatched with the player's colour. One finger moves the board, two fingers (or the buttons) zoom.
 * The rules live in fortress.ts.
 */
export const PCOLORS = ['', '#dc2626', '#2563eb', '#16a34a', '#ca8a04'];
export const PNAMES = ['', 'Червоні', 'Сині', 'Зелені', 'Жовті'];
const STEP = 20, PAD = 12;
type Tool = 'dot' | BuildKind | UnitKind;
/** the bar below the board: the same pictures as on the map */
const TOOLS: { k: Tool; label: string }[] = [
  { k: 'dot', label: 'Точка' },
  { k: 'tower', label: 'Башта' }, { k: 'citadel', label: 'Цитадель' },
  { k: 'barracks', label: 'Казарма' }, { k: 'factory', label: 'Завод' },
  { k: 'mine', label: 'Шахта' }, { k: 'house', label: 'Житло' }, { k: 'market', label: 'Ринок' }, { k: 'hospital', label: 'Шпиталь' },
  { k: 'worker', label: 'Робітник' }, { k: 'soldier', label: 'Воїн' }, { k: 'tank', label: 'Легкий танк' }, { k: 'heavy', label: 'Важкий танк' },
];
const isBuild = (t: Tool): t is BuildKind => t !== 'dot' && t !== 'soldier' && t !== 'tank' && t !== 'heavy';
const isUnit = (t: Tool): t is UnitKind => t === 'soldier' || t === 'tank' || t === 'heavy' || t === 'worker';
const toolPic = (t: Tool, p: number) => (t === 'dot' ? '/game/pillar.webp' : t === 'tower' ? `/game/tower${p}.webp` : t === 'soldier' || t === 'worker' ? `/game/soldier${p}.webp`
  : t === 'tank' ? `/game/tank${p}.webp` : t === 'heavy' ? `/game/heavy${p}.webp` : `/game/${t}.webp`);
/** rocks and forest of the map (pictures by the owner), one picture per point, chosen by the point */
const GROUND_PIC: Record<number, { src: string; w: number; h: number }[]> = {
  1: [{ src: '/game/rock1.webp', w: 22, h: 13.8 }, { src: '/game/rock2.webp', w: 17, h: 13.3 }, { src: '/game/rock3.webp', w: 13, h: 10.5 }],
  2: [{ src: '/game/tree1.webp', w: 18, h: 20.6 }, { src: '/game/pine.webp', w: 13, h: 21.3 }, { src: '/game/tree2.webp', w: 15, h: 19 }, { src: '/game/bush.webp', w: 15, h: 13.5 }],
};

/** buildings (drawn by the owner): the tower flies the player's flag, the others stand on a base of his colour */
const BPIC: Record<BuildKind, { w: number; h: number; dy: number }> = {
  tower: { w: 16, h: 27.9, dy: 9 }, barracks: { w: 19.5, h: 15.3, dy: 8 }, market: { w: 19.5, h: 14.3, dy: 8 },
  house: { w: 18, h: 11.6, dy: 7 }, factory: { w: 20, h: 11.7, dy: 7 }, hospital: { w: 20, h: 10.5, dy: 7 }, citadel: { w: 23, h: 14.4, dy: 8 },
  mine: { w: 22, h: 26, dy: 8 },
};
/** a building; an unfinished one stands in wooden scaffolding, half-transparent, with the turns left */
export const Building: React.FC<{ x: number; y: number; color: string; k: BuildKind; p: number; left?: number }> = ({ x, y, color, k, p, left }) => {
  const b = BPIC[k];
  if (k === 'mine') return <><MineSite x={x} y={y} color={color} working={!left} />{!!left && <Scaffold x={x} y={y + 2} w={24} h={28} left={left} />}</>;
  return (
    <>
      <ellipse cx={x} cy={y + 5.5} rx={9.5} ry={3.6} fill={color} opacity={0.35} stroke={color} strokeWidth={1.2} />
      <image href={k === 'tower' ? `/game/tower${p}.webp` : `/game/${k}.webp`} x={x - b.w / 2} y={y + b.dy - b.h} width={b.w} height={b.h} opacity={left ? 0.5 : 1} />
      {!!left && <Scaffold x={x} y={y} w={b.w * 0.85} h={b.h} left={left} />}
    </>
  );
};
const calm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** the game state, replayed once and then moved forward only by the new actions */
const useFortState = (actions: Action[], n: number, size: [number, number], live: boolean) => {
  const replayer = useRef(makeReplayer());
  return useMemo(() => replayer.current(actions, n, size, live), [actions, n, size[0], size[1], live]); // eslint-disable-line react-hooks/exhaustive-deps
};

const FortressBoard: React.FC<{
  actions: Action[]; n: number; size: [number, number]; me: number; vsBot: boolean; joined: boolean; busy: boolean;
  onAct: (a: Action) => void;
  /** the live game against computers (real time): the board itself moves the world on, a round every LIVE_TICK ms */
  live?: boolean; level?: BotLevel; onBatch?: (list: Action[]) => void;
  footer?: React.ReactNode;
}> = ({ actions, n, size, me, vsBot, joined, busy, onAct, live = false, level = 'normal', onBatch, footer }) => {
  const s = useFortState(actions, n, size, live);
  const { fx, now, add, busyUntil } = useFx();
  // the pictures are loaded at once, so the first explosion is not empty
  useEffect(() => { for (const f of ['wall', 'pillar', 'wallbroken', 'boom', 'smoke', 'shell', 'wreck', 'soldier-dead', 'rubble', 'crater', 'market', 'barracks', ...players(s).flatMap(p => [`tank${p}`, `tower${p}`, `soldier${p}`, `soldier${p}-fire`, ...[0, 1, 2, 3].map(k => `soldier${p}-run${k}`)])]) new Image().src = `/game/${f}.webp`; }, []);
  const [tool, setTool] = useState<Tool>('dot');
  const [sel, setSel] = useState<number | null>(null);
  const [help, setHelp] = useState(false);
  const [sound, setSound] = useState(soundOn);
  const svgRef = useRef<SVGSVGElement>(null);
  const heading = useRef(new Map<number, number>());
  const hullDir = useRef(new Map<number, number>());
  const turretDir = useRef(new Map<number, number>());
  const boxRef = useRef<HTMLDivElement>(null);
  const myTurn = !!me && s.turn === me && !s.winner && joined;
  const unit = sel != null ? s.units.find(u => u.id === sel && u.p === me && (live || !u.acted)) : undefined;

  // ---- squads (as in real-time strategies): pick soldiers and tanks, show a point — they march there turn after turn,
  // shooting enemies on the way. Orders to units do not use the two actions of the turn.
  const [squadMode, setSquadMode] = useState(false);
  const [squad, setSquad] = useState<number[]>([]);
  const [orders, setOrders] = useState<Record<number, number>>({});
  // ---- the live game: the world goes on by itself. Every round: the commands that waited, what my units do
  // by themselves (orders, guarding, work), then the computers. «В атаку» sends every fighter on the nearest enemy.
  const [stance, setStance] = useState<'guard' | 'attack'>('guard');
  const [paused, setPaused] = useState(false);
  const queue = useRef<Action[]>([]);
  const [queued, setQueued] = useState(0);
  const liveRef = useRef({ s, orders, stance, paused });
  liveRef.current = { s, orders, stance, paused };
  useEffect(() => {
    if (!live || !onBatch) return;
    const t = setInterval(() => {
      const c = liveRef.current;
      if (c.s.winner || c.paused || document.hidden || c.s.turn !== me) return;
      const list = liveTick(c.s, me, c.orders, c.stance, queue.current, level);
      setQueued(queue.current.length);
      if (list.length) onBatch(list);
    }, LIVE_TICK);
    return () => clearInterval(t);
  }, [live, me, level]); // eslint-disable-line react-hooks/exhaustive-deps
  /** a command of the player: at once while he has actions left in this round, else it waits for the next round */
  const cmd = (a: Action) => {
    if (!live || s.actions > 0) { onAct(a); return; }
    if (queue.current.length < 9) { queue.current.push(a); setQueued(queue.current.length); }
  };
  const myUnits = s.units.filter(u => u.p === me);
  /** places around a point, nearest first: the point, then the ring around it, then the next ring */
  const formation = (c: number, n: number) => {
    const cx = c % s.w, cy = Math.floor(c / s.w); const out: number[] = [];
    for (let r = 0; out.length < n && r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= s.w || y >= s.h) continue;
      const j = y * s.w + x; if (!s.dot[j] && !buildingAt(s, j)) out.push(j);
    }
    return out;
  };
  // orders of units that are gone, or that have arrived, are dropped
  useEffect(() => {
    setOrders(prev => {
      const next: Record<number, number> = {};
      for (const [id, goal] of Object.entries(prev)) { const u = s.units.find(x => x.id === +id && x.p === me); if (u && dist(s, u.i, goal) > 0) next[+id] = goal; }
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
    setSquad(prev => prev.filter(id => s.units.some(u => u.id === id && u.p === me)));
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  // the orders are carried out by themselves, one unit after another
  const lastSent = useRef(-1);
  useEffect(() => {
    if (live || !myTurn || busy || lastSent.current === actions.length) return;
    for (const [id, goal] of Object.entries(orders)) {
      const u = s.units.find(x => x.id === +id && x.p === me);
      const a = u && march(s, u, goal);
      if (a) { lastSent.current = actions.length; onAct(a); return; }
    }
  }, [s, myTurn, busy, orders]); // eslint-disable-line react-hooks/exhaustive-deps
  const ordersPending = !live && myTurn && Object.entries(orders).some(([id, goal]) => { const u = s.units.find(x => x.id === +id && x.p === me); return !!(u && march(s, u, goal)); });

  // ---- the turn ends by itself when the two actions are used and no soldier or tank can do anything more
  const sentEnd = useRef(-1);
  const unitsCanAct = myUnits.some(u => canAct(s, u));
  useEffect(() => {
    if (!live && myTurn && s.actions <= 0 && !unitsCanAct && !ordersPending && sentEnd.current !== actions.length) { sentEnd.current = actions.length; onAct({ t: 'end' }); }
  }, [myTurn, s.actions, actions.length, unitsCanAct, ordersPending]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSel(null); }, [s.turn]);

  // ---- view: which part of the board is shown (zoom and move)
  const W = (s.w - 1) * STEP + PAD * 2, H = (s.h - 1) * STEP + PAD * 2;
  const pos = (i: number) => ({ x: PAD + (i % s.w) * STEP, y: PAD + Math.floor(i / s.w) * STEP });
  const startView = () => {
    const [hx, hy] = home(s, me || 1); const vw = Math.min(W, 13 * STEP), vh = vw * 1.25;
    return { x: Math.max(0, Math.min(W - vw, PAD + hx * STEP - vw / 2)), y: Math.max(0, Math.min(H - vh, PAD + hy * STEP - vh / 2)), w: vw };
  };
  const [view, setView] = useState(startView);
  const vh = view.w * 1.25;
  const clampView = (v: { x: number; y: number; w: number }) => {
    const w = Math.max(6 * STEP, Math.min(Math.max(W, H / 1.25), v.w)); const h = w * 1.25;
    return { w, x: Math.max(-STEP, Math.min(W - w + STEP, v.x)), y: Math.max(-STEP, Math.min(H - h + STEP, v.y)) };
  };
  const zoom = (k: number, cx?: number, cy?: number) => setView(v => {
    const w = v.w * k; const ax = cx ?? v.x + v.w / 2, ay = cy ?? v.y + (v.w * 1.25) / 2;
    return clampView({ w, x: ax - (ax - v.x) * k, y: ay - (ay - v.y) * k });
  });
  const toBoard = (clientX: number, clientY: number) => {
    const svg = svgRef.current!; const pt = svg.createSVGPoint(); pt.x = clientX; pt.y = clientY;
    return pt.matrixTransform(svg.getScreenCTM()!.inverse());
  };

  // ---- fingers: one moves the board (or taps a point), two zoom
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; startX: number; startY: number; view: typeof view; dist?: number; mid?: { x: number; y: number }; box?: boolean } | null>(null);
  // a frame drawn with a finger in the squad mode (as in real-time strategies): everybody inside joins the squad
  const [frame, setFrame] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    unlockSound();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const list = [...ptrs.current.values()];
    if (list.length === 1) gesture.current = { moved: false, startX: e.clientX, startY: e.clientY, view, box: squadMode && myTurn };
    if (list.length === 2) {
      const [a, b] = list;
      gesture.current = { moved: true, startX: 0, startY: 0, view, dist: Math.hypot(a.x - b.x, a.y - b.y), mid: toBoard((a.x + b.x) / 2, (a.y + b.y) / 2) };
    }
  };
  const onMove = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId) || !gesture.current) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current; const list = [...ptrs.current.values()];
    const box = boxRef.current!.getBoundingClientRect(); const perPx = g.view.w / box.width;
    if (list.length === 1 && g.dist == null) {
      const dx = e.clientX - g.startX, dy = e.clientY - g.startY;
      if (!g.moved && Math.hypot(dx, dy) > 7) g.moved = true;
      if (g.moved && g.box) { const a = toBoard(g.startX, g.startY), b = toBoard(e.clientX, e.clientY); setFrame({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }); return; }
      if (g.moved) setView(clampView({ ...g.view, x: g.view.x - dx * perPx, y: g.view.y - dy * perPx }));
    } else if (list.length === 2 && g.dist && g.mid) {
      const [a, b] = list; const d = Math.hypot(a.x - b.x, a.y - b.y);
      const k = g.dist / Math.max(d, 1); const w = g.view.w * k;
      setView(clampView({ w, x: g.mid.x - (g.mid.x - g.view.x) * k, y: g.mid.y - (g.mid.y - g.view.y) * k }));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const g = gesture.current; const wasSingle = ptrs.current.size === 1;
    ptrs.current.delete(e.pointerId);
    if (wasSingle && g && !g.moved && g.dist == null) tapAt(e.clientX, e.clientY);
    if (wasSingle && g?.box && g.moved && frame) {
      const [x1, x2] = [Math.min(frame.x1, frame.x2), Math.max(frame.x1, frame.x2)], [y1, y2] = [Math.min(frame.y1, frame.y2), Math.max(frame.y1, frame.y2)];
      const inside = s.units.filter(u => u.p === me && pos(u.i).x >= x1 && pos(u.i).x <= x2 && pos(u.i).y >= y1 && pos(u.i).y <= y2).map(u => u.id);
      setSquad(q => [...new Set([...q, ...inside])]);
    }
    if (frame) setFrame(null);
    if (!ptrs.current.size) gesture.current = null;
  };
  const onWheel = (e: React.WheelEvent) => { const q = toBoard(e.clientX, e.clientY); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, q.x, q.y); };

  // ---- animation: what just happened is played out (each new action after the ones still playing)
  const [tracks, setTracks] = useState<{ pts: { x: number; y: number }[]; unit: UnitKind; round: number }[]>([]);
  const seen = useRef<FState | null>(null);
  useEffect(() => {
    if (seen.current === s) return;
    seen.current = s;
    const ev = s.fresh || [];
    // tracks on the paper: tanks leave two caterpillar lines, soldiers and workers a line of steps
    const moves = ev.filter((e): e is Extract<typeof e, { k: 'move' }> => e.k === 'move');
    if (moves.length) setTracks(tr => [...tr, ...moves.map(m => ({ pts: m.path.map(pos), unit: m.unit, round: s.round }))].slice(-80));
    if (live) {
      // everything of the round at the same time; drives take the whole round
      if (calm || ev.length > 260) return;
      const t = performance.now();
      for (const g of s.freshGroups || []) { const list = buildFx(g, pos, PCOLORS, t, { moveMs: LIVE_TICK * 0.92 }); add(list); for (const f of list) if (f.sound && Math.random() < 0.6) play(f.sound, f.t0 - t); }
      return;
    }
    if (!ev.length || calm || ev.length > 80) return;
    // a squad marches together: moves do not wait for other moves
    const list = buildFx(ev, pos, PCOLORS, busyUntil(ev.every(e => e.k === 'move')));
    add(list);
    const t = performance.now();
    for (const f of list) if (f.sound) play(f.sound, f.t0 - t);
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  const shake = shakeOffset(fx, now);

  const reachSet = useMemo(() => new Set(unit ? reach(s, unit) : []), [s, unit]);
  const targetSet = useMemo(() => new Set(unit ? targets(s, unit) : []), [s, unit]);
  const hireSet = useMemo(() => new Set(myTurn && isUnit(tool) ? hireSpots(s, me, tool) : []), [s, tool, me, myTurn]);

  const tapAt = (clientX: number, clientY: number) => {
    if (!myTurn || busy) return;
    const q = toBoard(clientX, clientY);
    const x = Math.round((q.x - PAD) / STEP), y = Math.round((q.y - PAD) / STEP);
    if (x < 0 || y < 0 || x >= s.w || y >= s.h) return;
    const i = y * s.w + x;
    const own = unitAt(s, i);
    if (squadMode) {
      // a squad: own units are added or removed; any other point is the order for the whole squad
      if (own && own.p === me) { setSquad(q => (q.includes(own.id) ? q.filter(x => x !== own.id) : [...q, own.id])); return; }
      if (squad.length) {
        // the squad stands in a formation around the flag, everybody gets his own place
        const spots = formation(i, squad.length);
        const byDist = [...squad].sort((a, b) => { const ua = s.units.find(u => u.id === a), ub = s.units.find(u => u.id === b); return (ua ? dist(s, ua.i, i) : 0) - (ub ? dist(s, ub.i, i) : 0); });
        setOrders(o => { const n = { ...o }; byDist.forEach((id, k) => { n[id] = spots[k] ?? i; }); return n; });
        setSquad([]); setSquadMode(false);
      }
      return;
    }
    if (own && own.p === me && (live || !own.acted)) { setSel(own.id === sel ? null : own.id); return; }
    if (unit && live) { setOrders(o => ({ ...o, [unit.id]: i })); setSel(null); return; } // the unit goes there by itself
    if (unit) {
      setOrders(o => { const n = { ...o }; delete n[unit.id]; return n; });
      if (targetSet.has(i)) { onAct({ t: 'attack', u: unit.id, i }); setSel(null); return; }
      if (reachSet.has(i)) { onAct({ t: 'move', u: unit.id, i }); setSel(null); return; }
      // further than one turn: the unit marches there over the next turns
      setOrders(o => ({ ...o, [unit.id]: i })); setSel(null); return;
    }
    if (tool === 'dot' && canDot(s, me, i)) cmd({ t: 'dot', i });
    else if (isBuild(tool) && canBuild(s, me, tool, i)) { cmd({ t: 'build', k: tool, i }); setTool('dot'); }
    else if (isUnit(tool) && hireSet.has(i) && s.gold[me] >= COST[tool]) { cmd({ t: 'hire', k: tool, i }); setTool('dot'); }
  };

  // walls: every closed figure of points (even a small square) and the rings of the cities
  const segs = useMemo(() => wallEdges(s), [s]);
  const squares = useMemo(() => closedSquares(s), [s]);
  const buildSpots = useMemo(() => { if (!isBuild(tool) || !myTurn) return []; const out: number[] = []; for (let i = 0; i < s.dot.length; i++) if (canBuild(s, me, tool, i)) out.push(i); return out; }, [s, tool, me, myTurn]);
  const groundCells = useMemo(() => { const out: number[] = []; for (let i = 0; i < s.ground.length; i++) if (s.ground[i]) out.push(i); return out.sort((a, b) => a - b); }, [s.ground]);

  const status = s.winner
    ? (s.winner === 99 ? 'Нічия!' : s.winner === me ? 'Ви перемогли! 🎉' : `Перемогли ${PNAMES[s.winner].toLowerCase()}`)
    : !joined ? 'Чекаємо всіх гравців'
    : live ? (paused ? 'Пауза' : 'Жива гра')
    : myTurn ? `Ваш хід · дій: ${s.actions}`
    : vsBot ? `Ходять ${PNAMES[s.turn].toLowerCase()} (бот)…` : `Ходять ${PNAMES[s.turn].toLowerCase()}…`;
  const toolOk = (k: Tool) => k === 'dot' || (isUnit(k)
    ? s.buildings.some(b => b.p === me && b.k === HIRED_AT[k]) && s.gold[me] >= COST[k]
    : s.gold[me] >= COST[k]);
  const mine = me || 1;

  return (
    <div>
      {/* scores of all players; the one whose turn it is is outlined */}
      <div className="flex items-center gap-1.5 mb-1 flex-wrap">
        {players(s).map(p => (
          <span key={p} className={`px-2 py-0.5 rounded-lg text-sm font-black border ${s.turn === p && !s.winner ? 'border-[#FFC300]' : 'border-transparent'}`} style={{ color: PCOLORS[p] }}>
            ● {s.score[p]}{p === me ? ' (ви)' : ''}
          </span>
        ))}
        <span className="ml-auto text-zinc-500 text-[11px]">{live
          ? (() => { const left = Math.max(0, Math.round(((s.maxRounds - s.round) * LIVE_TICK) / 1000)); return `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · до ${s.winScore}`; })()
          : `Раунд ${Math.min(s.round, s.maxRounds)}/${s.maxRounds} · до ${s.winScore}`}</span>
      </div>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-[#FFC300] font-black text-sm">💰 {s.gold[mine]} <span className="text-zinc-500 font-bold text-xs">(+{income(s, mine)})</span></span>
        <span className={`text-sm font-bold ${myTurn ? 'text-[#FFC300]' : 'text-zinc-400'}`}>{status}</span>
        <span className="flex items-center gap-2">
          {live && <button onClick={() => setPaused(x => !x)} aria-label={paused ? 'Продовжити' : 'Пауза'} className="text-zinc-400">{paused ? <Play size={20} /> : <Pause size={20} />}</button>}
          <button onClick={() => { unlockSound(); setSoundOn(!sound); setSound(!sound); }} aria-label={sound ? 'Вимкнути звук' : 'Увімкнути звук'} className="text-zinc-400">{sound ? <Volume2 size={20} /> : <VolumeX size={20} />}</button>
          <button onClick={() => setHelp(true)} aria-label="Правила" className="text-zinc-400"><HelpCircle size={20} /></button>
        </span>
      </div>
      {s.log && <p className="text-center text-xs text-orange-300 mb-1">{s.log}</p>}

      <div ref={boxRef} className="relative rounded-2xl overflow-hidden shadow-xl bg-[#fdfdf8]" style={{ touchAction: 'none', aspectRatio: '4 / 5' }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}>
        <svg ref={svgRef} viewBox={`${view.x} ${view.y} ${view.w} ${vh}`} className="w-full h-full block select-none" role="img" aria-label="Поле гри">
          <defs>
            {/* a slight tremble of the hand */}
            <filter id="pen" x="-5%" y="-5%" width="110%" height="110%">
              <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves={2} seed={3} result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale={1.6} />
            </filter>
            {players(s).map(p => (
              <pattern key={p} id={`hatch${p}`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1={0} y1={0} x2={0} y2={5} stroke={PCOLORS[p]} strokeWidth={1.1} opacity={0.45} />
              </pattern>
            ))}
          </defs>
          <g transform={`translate(${shake.x},${shake.y})`}>
          <rect x={-STEP * 2} y={-STEP * 2} width={W + STEP * 4} height={H + STEP * 4} fill="#fdfdf8" />
          {Array.from({ length: s.w + 4 }, (_, x) => <line key={`v${x}`} x1={PAD + (x - 2) * STEP} y1={-STEP * 2} x2={PAD + (x - 2) * STEP} y2={H + STEP * 2} stroke="#a5c8ec" strokeWidth={0.7} />)}
          {Array.from({ length: s.h + 4 }, (_, y) => <line key={`h${y}`} x1={-STEP * 2} y1={PAD + (y - 2) * STEP} x2={W + STEP * 2} y2={PAD + (y - 2) * STEP} stroke="#a5c8ec" strokeWidth={0.7} />)}
          <line x1={-STEP * 0.6} y1={-STEP * 2} x2={-STEP * 0.6} y2={H + STEP * 2} stroke="#ef4444" strokeWidth={1} opacity={0.7} />
          {/* cities: hatched like in a notebook (darker where the wall is closed) */}
          {Array.from(s.terr).map((p, i) => (p ? <rect key={`a${i}`} x={pos(i).x - STEP / 2} y={pos(i).y - STEP / 2} width={STEP} height={STEP} fill={`url(#hatch${p})`} opacity={s.inside[i] === p ? 1 : 0.45} /> : null))}
          {/* tracks of the last rounds, fading like pencil on paper */}
          <g pointerEvents="none" fill="none" strokeLinecap="round">
            {tracks.map((t, k) => {
              const age = s.round - t.round; if (age > 2 || t.pts.length < 2) return null;
              const o = age === 0 ? 0.5 : age === 1 ? 0.3 : 0.15;
              const d = t.pts.map((q, j) => `${j ? 'L' : 'M'}${q.x},${q.y}`).join(' ');
              if (t.unit === 'soldier' || t.unit === 'worker') return <path key={k} d={d} stroke="#57534e" strokeWidth={0.9} strokeDasharray="0.8 2.4" opacity={o} />;
              const off = t.unit === 'heavy' ? 4.2 : 3.2;
              return (
                <g key={k} opacity={o}>
                  {[-off, off].map(sh => <path key={sh} d={d} stroke="#57534e" strokeWidth={1.3} strokeDasharray="1.4 1" transform={`translate(${sh * Math.abs(Math.sign(t.pts[1].y - t.pts[0].y))},${sh * Math.abs(Math.sign(t.pts[1].x - t.pts[0].x))})`} />)}
                </g>
              );
            })}
          </g>
          {/* the land: rocks and forest */}
          {groundCells.map(i => { if (s.ground[i] === GOLD) return buildingAt(s, i) ? null : <OreDeposit key={`g${i}`} x={pos(i).x} y={pos(i).y} />;
            const v = GROUND_PIC[s.ground[i]]; const g = v[(i * 7 + (i % 13)) % v.length]; const { x, y } = pos(i);
            return <image key={`g${i}`} href={g.src} x={x - g.w / 2} y={y + 5 - g.h} width={g.w} height={g.h} />; })}
          {squares.map(({ i, p }) => <rect key={`sq${i}`} x={pos(i).x} y={pos(i).y} width={STEP} height={STEP} fill={`url(#hatch${p})`} />)}
          {/* city walls: the owner's colour drawn in ink underneath, the stone wall on top */}
          <g filter="url(#pen)">
            {segs.map(({ a, b, p }) => { const A = pos(a), B = pos(b); return <line key={`c${a}-${b}`} x1={A.x} y1={A.y + 2} x2={B.x} y2={B.y + 2} stroke={PCOLORS[p]} strokeWidth={3.4} strokeLinecap="round" opacity={0.85} />; })}
          </g>
          {[...segs].sort((u, v) => Math.max(pos(u.a).y, pos(u.b).y) - Math.max(pos(v.a).y, pos(v.b).y)).map(({ a, b }) => {
            const A = pos(a), B = pos(b); const len = Math.hypot(B.x - A.x, B.y - A.y) + 2;
            const deg = (Math.atan2(B.y - A.y, B.x - A.x) * 180) / Math.PI;
            return (
              <g key={`w${a}-${b}`} transform={`translate(${(A.x + B.x) / 2},${(A.y + B.y) / 2}) rotate(${deg})`}>
                <image href="/game/wall.webp" x={-len / 2} y={-5} width={len} height={len * 0.325} preserveAspectRatio="none" />
              </g>
            );
          })}
          {/* every point is a stone pillar on a base of the player's colour */}
          {Array.from(s.dot).map((p, i) => (p ? (innerDot(s, i)
            // a point deep inside the city is just city land
            ? <rect key={`d${i}`} x={pos(i).x - STEP / 2} y={pos(i).y - STEP / 2} width={STEP} height={STEP} fill={`url(#hatch${p})`} />
            : <g key={`d${i}`}>
              <ellipse cx={pos(i).x} cy={pos(i).y + 2.2} rx={4.6} ry={2.4} fill={PCOLORS[p]} opacity={0.9} />
              <image href="/game/pillar.webp" x={pos(i).x - 3.4} y={pos(i).y - 8.6} width={6.8} height={11.2} />
            </g>
          ) : null))}
          {[...hireSet].map(i => <circle key={`hs${i}`} cx={pos(i).x} cy={pos(i).y} r={4.5} fill="#22c55e" opacity={0.55} />)}
          {isBuild(tool) && myTurn && buildSpots.map(i => <circle key={`bs${i}`} cx={pos(i).x} cy={pos(i).y} r={tool === 'mine' ? 6 : 3.5} fill="#22c55e" opacity={0.55} />)}
          {[...reachSet].map(i => <circle key={`r${i}`} cx={pos(i).x} cy={pos(i).y} r={3.5} fill="#eab308" opacity={0.75} />)}
          <FxLayer fx={fx} now={now} ground />
          {s.buildings.map(b => {
            const { x } = pos(b.i); const y = pos(b.i).y + dropOffset(fx, now, b.i);
            return (
              <g key={`b${b.id}`}>
                <Building x={x} y={y} color={PCOLORS[b.p]} k={b.k} p={b.p} left={b.left} />
                <HealthBar x={x} y={y - (b.k === 'mine' ? 30 : b.k === 'tower' ? 22 : 12)} hp={b.hp} max={HP[b.k] * (live ? 2 : 1)} w={14} />
              </g>
            );
          })}
          {s.units.map(u => {
            const pose = unitPose(fx, now, u.id);
            const { x, y } = pose.p || pos(u.i);
            const dir = pose.dir ?? heading.current.get(u.id) ?? (u.p === 1 || u.p === 4 ? -Math.PI / 2 : Math.PI / 2);
            const aim = pose.p ? null : aimAt(fx, now, pos(u.i));
            heading.current.set(u.id, aim && u.k !== 'heavy' ? aim.dir : dir); // after a shot the tank stays turned to the enemy
            // the heavy tank: the hull keeps the way it drove, the turret keeps looking where it shot
            if (u.k === 'heavy') { if (pose.dir != null) hullDir.current.set(u.id, pose.dir); if (aim) turretDir.current.set(u.id, aim.dir); }
            const sc = appearScale(fx, now, u.i);
            return (
              <g key={`u${u.id}`} opacity={!live && u.p === me && u.acted && myTurn && !pose.p ? 0.55 : 1}>
                {u.k === 'heavy'
                  ? <g transform={sc !== 1 ? `translate(${x},${y}) scale(${Math.max(0, sc)}) translate(${-x},${-y})` : undefined}><HeavyTank x={x} y={y} p={u.p} dir={pose.dir ?? hullDir.current.get(u.id) ?? dir} aim={aim?.dir ?? turretDir.current.get(u.id)} kick={aim?.kick} hop={pose.hop} /></g>
                  : u.k === 'tank'
                  ? <g transform={sc !== 1 ? `translate(${x},${y}) scale(${Math.max(0, sc)}) translate(${-x},${-y})` : undefined}><Tank x={x} y={y} p={u.p} dir={dir} aim={aim?.dir} kick={aim?.kick} hop={pose.hop} /></g>
                  : u.k === 'worker'
                  ? <g><Soldier x={x} y={y - pose.hop} p={u.p} dir={dir} run={pose.run} scale={Math.max(0, sc) * 0.8} /><text x={x + 5} y={y - 3 - pose.hop} fontSize={7} pointerEvents="none">⛏️</text></g>
                  : <Soldier x={x} y={y - pose.hop} p={u.p} dir={dir} run={pose.run} aim={aim?.dir} scale={Math.max(0, sc)} />}
                <HealthBar x={x} y={y - (u.k === 'soldier' ? 10 : 15)} hp={u.hp} max={HP[u.k]} w={u.k === 'soldier' ? 10 : 13} />
              </g>
            );
          })}
          <FxLayer fx={fx} now={now} drawGhost={(what, at, color) => what === 'heavy' ? <HeavyTank x={at.x} y={at.y} p={Math.max(1, PCOLORS.indexOf(color))} /> : what === 'tank' ? <Tank x={at.x} y={at.y} p={Math.max(1, PCOLORS.indexOf(color))} /> : what === 'soldier' || what === 'worker' ? <Soldier x={at.x} y={at.y} p={Math.max(1, PCOLORS.indexOf(color))} scale={what === 'worker' ? 0.8 : 1} /> : <Building x={at.x} y={at.y} color={color} k={what} p={Math.max(1, PCOLORS.indexOf(color))} />} />
          {[...targetSet].map(i => <circle key={`t${i}`} cx={pos(i).x} cy={pos(i).y} r={9} fill="none" stroke="#dc2626" strokeWidth={1.8} strokeDasharray="3 2" />)}
          {unit && <circle cx={pos(unit.i).x} cy={pos(unit.i).y} r={10} fill="none" stroke="#eab308" strokeWidth={2.2} />}
          {/* march orders: a dashed route and a flag where the squad goes */}
          {Object.entries(orders).map(([id, goal]) => { const u = s.units.find(x => x.id === +id); if (!u) return null; const A = pos(u.i), B = pos(goal);
            return <line key={`o${id}`} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={PCOLORS[me] || '#111'} strokeWidth={1.2} strokeDasharray="4 3" opacity={0.7} />; })}
          {[...new Set(Object.values(orders))].map(g => <text key={`f${g}`} x={pos(g).x + 1} y={pos(g).y - 2} fontSize={11} textAnchor="middle">🚩</text>)}
          {frame && <rect x={Math.min(frame.x1, frame.x2)} y={Math.min(frame.y1, frame.y2)} width={Math.abs(frame.x2 - frame.x1)} height={Math.abs(frame.y2 - frame.y1)} fill="#06b6d4" fillOpacity={0.12} stroke="#06b6d4" strokeWidth={1} strokeDasharray="3 2" />}
          {squad.map(id => { const u = s.units.find(x => x.id === id); return u ? <circle key={`q${id}`} cx={pos(u.i).x} cy={pos(u.i).y} r={10} fill="none" stroke="#06b6d4" strokeWidth={2.2} /> : null; })}
          {s.last.map(i => <circle key={`last${i}`} cx={pos(i).x} cy={pos(i).y} r={10.5} fill="none" stroke="#1e293b" strokeWidth={0.9} strokeDasharray="2 2" />)}
          </g>
        </svg>
        {/* the whole map in the corner: tap — the board moves there */}
        <div className="absolute left-2 top-2 rounded-lg overflow-hidden border border-zinc-400/60 bg-[#fdfdf8]/90 shadow" style={{ width: 64, height: 64 * (H / W) }}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => {
            const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
            const bx = ((e.clientX - r.left) / r.width) * W, by = ((e.clientY - r.top) / r.height) * H;
            setView(v => clampView({ ...v, x: bx - v.w / 2, y: by - (v.w * 1.25) / 2 }));
          }}>
          <svg viewBox={`0 0 ${s.w} ${s.h}`} width="100%" height="100%" preserveAspectRatio="none" aria-label="Мапа">
            {groundCells.map(i => <rect key={i} x={i % s.w} y={Math.floor(i / s.w)} width={1} height={1} fill={s.ground[i] === GOLD ? '#f59e0b' : s.ground[i] === 1 ? '#78716c' : '#4d7c0f'} />)}
            {Array.from(s.terr).map((p, i) => (p ? <rect key={`t${i}`} x={i % s.w} y={Math.floor(i / s.w)} width={1} height={1} fill={PCOLORS[p]} opacity={0.35} /> : null))}
            {Array.from(s.dot).map((p, i) => (p ? <rect key={`d${i}`} x={i % s.w + 0.15} y={Math.floor(i / s.w) + 0.15} width={0.7} height={0.7} fill={PCOLORS[p]} /> : null))}
            {s.units.map(u => <circle key={`u${u.id}`} cx={u.i % s.w + 0.5} cy={Math.floor(u.i / s.w) + 0.5} r={0.7} fill={PCOLORS[u.p]} stroke="#111" strokeWidth={0.25} />)}
            <rect x={(view.x - PAD) / STEP + 0.5} y={(view.y - PAD) / STEP + 0.5} width={view.w / STEP} height={vh / STEP} fill="none" stroke="#111" strokeWidth={0.35} />
          </svg>
        </div>
        <div className="absolute right-2 bottom-2 flex flex-col gap-1.5" onPointerDown={e => e.stopPropagation()}>
          <button onClick={() => zoom(1 / 1.3)} aria-label="Ближче" className="w-9 h-9 rounded-full bg-white/90 shadow text-zinc-700 flex items-center justify-center"><Plus size={18} /></button>
          <button onClick={() => zoom(1.3)} aria-label="Далі" className="w-9 h-9 rounded-full bg-white/90 shadow text-zinc-700 flex items-center justify-center"><Minus size={18} /></button>
          <button onClick={() => setView(clampView({ x: -STEP / 2, y: -STEP / 2, w: Math.max(W, H / 1.25) + STEP }))} aria-label="Усе поле" className="w-9 h-9 rounded-full bg-white/90 shadow text-zinc-700 flex items-center justify-center"><Maximize2 size={16} /></button>
          <button onClick={() => setView(startView())} aria-label="До мого міста" className="w-9 h-9 rounded-full bg-white/90 shadow text-zinc-700 flex items-center justify-center"><Crosshair size={16} /></button>
        </div>
      </div>

      {myTurn && myUnits.length > 0 && (
        <div className="flex gap-1.5 mt-2">
          <button onClick={() => { setSquadMode(m => !m); setSel(null); }}
            className={`flex-1 h-9 rounded-xl text-xs font-black border ${squadMode ? 'bg-cyan-500 text-black border-cyan-400' : 'bg-zinc-900 text-white border-zinc-700'}`}>⚔️ Загін{squad.length ? ` (${squad.length})` : ''}</button>
          <button onClick={() => { setSquad(myUnits.map(u => u.id)); setSquadMode(true); setSel(null); }}
            className="flex-1 h-9 rounded-xl text-xs font-black border bg-zinc-900 text-white border-zinc-700">Усі бійці ({myUnits.length})</button>
          {live && <button onClick={() => { setStance(x => (x === 'attack' ? 'guard' : 'attack')); setOrders({}); }}
            className={`flex-1 h-9 rounded-xl text-xs font-black border ${stance === 'attack' ? 'bg-red-600 text-white border-red-500' : 'bg-zinc-900 text-white border-zinc-700'}`}>{stance === 'attack' ? '🔥 Атакуємо!' : '🔥 В атаку'}</button>}
          {Object.keys(orders).length > 0 && <button onClick={() => setOrders({})} className="h-9 px-3 rounded-xl text-xs font-black border bg-zinc-900 text-red-400 border-zinc-700">Стоп</button>}
        </div>
      )}
      {/* buildings and units: the same pictures as on the map; the bar scrolls sideways */}
      <div className="flex gap-1 mt-2 overflow-x-auto pb-1 -mx-1 px-1" style={{ scrollbarWidth: 'none' }}>
        {TOOLS.map(t => (
          <button key={t.k} disabled={!myTurn || !toolOk(t.k)}
            onClick={() => {
              setSel(null);
              // the live game: a unit is hired with one tap, it comes out at its building on the side of the enemy
              if (live && isUnit(t.k)) { const hs = hireSpots(s, me, t.k); if (hs.length) cmd({ t: 'hire', k: t.k, i: hs[hs.length >> 1] }); return; }
              setTool(t.k);
            }}
            className={`shrink-0 w-[64px] rounded-xl pt-1 pb-1 flex flex-col items-center border text-[10px] font-bold leading-tight disabled:opacity-35 ${tool === t.k ? 'bg-[#FFC300] text-black border-[#FFC300]' : 'bg-[#fdfdf8] text-zinc-800 border-zinc-300'}`}>
            <span className="h-8 w-full flex items-center justify-center">
              {t.k === 'mine' ? <MineIcon /> : <img src={toolPic(t.k, mine)} alt="" className={`max-h-8 max-w-[52px] object-contain ${t.k === 'tank' ? 'rotate-90 max-h-[52px] max-w-8' : ''}`} />}
            </span>
            <span className="text-center px-0.5">{t.label}</span>
            {t.k !== 'dot' && <span className="opacity-70">{COST[t.k as keyof typeof COST]}💰</span>}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-zinc-500 text-center mt-1">
        {squadMode ? (squad.length ? 'Тепер торкніться точки на полі: загін піде туди строєм і битиметься по дорозі. Можна ще обвести бійців рамкою.' : 'Торкніться своїх бійців або обведіть їх рамкою пальцем, щоб зібрати загін')
          : live ? (unit ? 'Торкніться місця на полі — боєць піде туди сам і битиметься дорогою'
            : queued ? `У черзі команд: ${queued} — виконаються за мить (до ${s.apt} дій за раунд)`
            : tool === 'dot' ? 'Гра жива: бійці самі охороняють і стріляють, робітники самі працюють. Ставте точки, будуйте, наймайте — і командуйте: «Загін», «В атаку».'
            : tool === 'mine' ? 'Зелені кола — золото, яке ви тримаєте'
            : 'Зелені точки — де можна будувати (всередині вашого міста)')
          : myTurn && s.actions <= 0 && unitsCanAct ? 'Дії скінчилися. Можна ще походити бійцями або натиснути «Кінець ходу».'
          : unit ? `${NAMES_UA[unit.k]}: жовті точки — куди їхати, червоні кола — по кому бити. Далека точка — піде туди за кілька ходів.`
          : isUnit(tool) ? (tool === 'soldier' ? 'Зелені точки — де з’явиться біля казарми' : tool === 'worker' ? 'Зелені точки — де з’явиться біля житла' : 'Зелені точки — де з’явиться біля заводу')
          : tool === 'dot' ? 'Торкніться перехрестя — точка. Торкніться свого бійця — хід ним. Поле рухається пальцем, два пальці — масштаб.'
          : tool === 'mine' ? 'Зелені кола — золото, яке ви тримаєте: ваші точки чи бійці поруч (до 2 клітинок)'
          : 'Зелені точки — де можна будувати (всередині вашого міста)'}
      </p>
      <div className="flex justify-center gap-2 mt-2 flex-wrap">
        {myTurn && !live && <button onClick={() => onAct({ t: 'end' })} className={`h-10 px-3 rounded-xl font-bold text-sm flex items-center gap-1 whitespace-nowrap ${s.actions <= 0 ? 'bg-[#FFC300] text-black' : 'bg-zinc-800 text-white'}`}><Flag size={16} /> Кінець ходу</button>}
        {footer}
      </div>

      {help && (
        <div className="fixed inset-0 z-[300] bg-black/80 flex items-end sm:items-center justify-center p-3" onClick={() => setHelp(false)}>
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 max-w-md w-full max-h-[85vh] overflow-y-auto text-sm text-zinc-300 space-y-2" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center"><b className="text-white text-base">Правила «Фортеці»</b><button onClick={() => setHelp(false)} aria-label="Закрити"><X size={20} /></button></div>
            {live
              ? <p>• <b>Жива гра</b>: світ не чекає — щосекунди всі бійці, башти й робітники діють самі. Ваші бійці самі стріляють у ворога поруч і кидаються на тих, хто підійшов близько; робітники самі йдуть на будову, до шахти чи в ліс. Ви ставите точки, будуєте, наймаєте (до {s.apt} дій за раунд, зайві стають у чергу) і командуєте: торкніться бійця і місця на полі, зберіть «Загін», або натисніть <b>«В атаку»</b> — усі підуть на найближчого ворога. Кнопка ⏸ — пауза.</p>
              : <p>• Грають 2–4 гравці по черзі. За хід — <b>2 дії</b>: точка, будівля, найм, хід або постріл бійця.</p>}
            <p>• Замкнене коло з ваших точок — <b>місто</b> (заштриховане вашим кольором). Всередині можна будувати, місто щоходу дає <b>золото</b>.</p>
            <p>• <b>Будівлі</b> (тільки всередині свого замкненого міста): <b>башта</b> (5) стріляє наприкінці ходу; <b>цитадель</b> (10) — міцна, стріляє далі й сильніше, тримає оборону міста; <b>казарма</b> (4) — наймає воїнів; <b>завод</b> (6) — наймає танки; <b>ринок</b> (6) — +2 золота; <b>житло</b> (3) — +1 золото; <b>шпиталь</b> (4) — лікує бійців поруч.</p>
            <p>• <b>Бійці</b>: <b>воїн</b> (3) — ходить на 2, б'є поруч; <b>легкий танк</b> (6) — швидкий, стріляє на 2; <b>важкий танк</b> (10) — повільний, дуже міцний, стріляє на 3, башта повертається окремо від корпусу.</p>
            <p>• <b>Робітник</b> (2, наймається біля житла) не воює, але працює: поруч із будовою будує вдвічі швидше, поруч із шахтою копає ще +1 золото (до двох робітників на шахту), біля лісу рубає дрова (+1 золото). Кожен робітник за хід робить одну справу.</p>
            <p>• <b>Місцевість</b>: через <b>скелі</b> не пройти, на них не ставлять точки, і крізь них не стріляють. Через <b>ліс</b> проходять лише воїни — танкам треба об'їжджати.</p>
            <p>• <b>Золото</b>: на мапі є тріщини з самородками. <b>Шахту</b> (5) можна поставити на золото, якщо поруч (до 2 клітинок) ваші точки чи бійці — навіть поза містом. Шахта копає прямо в аркуші і дає <b>+3 золота</b> щоходу. Чужу шахту можна захопити, обвівши її кільцем.</p>
            <p>• <b>Будівництво триває</b>: башта, казарма, ринок, житло, шпиталь — 1 хід, завод і шахта — 2, цитадель — 3. Поки стоять риштування, будівля не працює.</p>
            <p>• Бійці проходять крізь свою стіну, а чужу — пробивають.</p>
            <p>• <b>Накази бійцям не забирають 2 дії ходу</b>: кожен танк і воїн за хід може раз походити або вистрілити. Кнопка <b>«Загін»</b> або <b>«Усі бійці»</b>, потім точка на полі — загін іде туди сам, хід за ходом, і стріляє по ворогах дорогою. Бійці без наказу наприкінці ходу самі стріляють у ворога поруч. У режимі «Загін» бійців можна обвести рамкою пальцем.</p>
            <p>• Поранені бійці всередині свого замкненого міста <b>лікуються</b>: +1 здоров'я за хід. Смужка над бійцем чи будівлею показує, скільки здоров'я залишилося.</p>
            <p>• <b>Пробите місто</b> на початку вашого ходу обороняється: якщо башти й ваші бійці поруч не слабші за ворога — стіна відновлюється; якщо ворог сильніший — місто <b>стискається</b>: крайній ряд стає новою стіною, будівлі там гинуть.</p>
            <p>• Обведіть кільцем чужі точки, будівлі, бійців чи місто — усе всередині ваше.</p>
            <p>• Поле рухається пальцем, два пальці — збільшити / зменшити. Кнопки праворуч: ближче, далі, усе поле, до мого міста.</p>
            <p>• <b>Земля дає очки</b>: щоходу +1 очко за кожні {LAND_PER_POINT} клітинок ваших замкнених міст. Чим більше місто — тим швидше ростуть очки.</p>
            <p>• Перемога — <b>{s.winScore} очок</b> або найбільше очок, коли вийде час{live ? '' : ` (${s.maxRounds} раундів)`}. Якщо очок порівну — перемагає той, у кого більше землі.{live ? ' У живій грі гравець без жодного міста й будівлі вибуває; хто лишився останнім — переміг.' : ''}</p>
          </div>
        </div>
      )}
    </div>
  );
};

export default FortressBoard;
