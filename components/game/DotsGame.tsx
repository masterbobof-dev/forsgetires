import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Copy, Share2, Loader2, Flag, Plus, Bot, Users } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { computeDots, canPut, botMove, type Move } from './dots';
import { inTelegram, telegramApp } from './telegram';
import FortressBoard, { PCOLORS, PNAMES } from './FortressBoard';
import { botAction, makeReplayer, boardSize, type Action, type BotLevel } from './fortress';

/**
 * «Точки» for two players by a link (/igra?g=<id>): one starts a game and sends the link, the other opens it.
 * Moves are kept on the server; both screens ask for news every 1.5 s.
 * With no partner, the game is played against the computer on this phone (blue).
 */
type Mode = 'dots' | 'fort';
/** the race is big (3D) — it is loaded only when somebody opens it */
const RaceGame = lazy(() => import('../race/RaceGame'));
type Game = { id: string; w: number; h: number; moves: any[]; joined: boolean; finished: boolean; mode?: Mode; players?: number; seated?: number; no?: number };
type Seat = { token?: string; player: number };

const COLORS = ['', '#ef4444', '#3b82f6'];
const NAMES = ['', 'Червоні', 'Сині'];
const STEP = 24, PAD = 14;
const seatKey = (id: string) => `dots_${id}`;
const readSeat = (id: string): Seat | null => { try { return JSON.parse(localStorage.getItem(seatKey(id)) || 'null'); } catch { return null; } };
const saveSeat = (id: string, s: Seat) => { try { localStorage.setItem(seatKey(id), JSON.stringify(s)); } catch { /* private mode */ } };

const DotsGame: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [id, setId] = useState(() => new URLSearchParams(window.location.search).get('g') || '');
  const [game, setGame] = useState<Game | null>(null);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  /** a game against the computer, kept only on this phone */
  const [vsBot, setVsBot] = useState(false);
  /** how many players in «Фортеці» (you + bots, or friends) */
  const [fortN, setFortN] = useState(2);
  /** how strong the computers are in the live game */
  const [level, setLevel] = useState<BotLevel>('normal');
  const svgRef = useRef<SVGSVGElement>(null);
  /** «Гонки» are open (by the button, or by a link /igra?race=…) */
  const [race, setRace] = useState(() => new URLSearchParams(window.location.search).has('race'));

  const tg = inTelegram();
  useEffect(() => { document.title = 'Точки — гра для двох'; if (tg) telegramApp(); }, [tg]);

  const load = useCallback(async (gid: string) => {
    const { data, error } = await supabase.rpc('dots_get', { p_id: gid });
    if (error || !data) { setErr('Гру не знайдено'); return; }
    setGame(data as Game);
  }, []);

  /** take a place again (the link was opened in another window or browser first, and the place was given there) */
  const takeSeat = async (gid: string, n: number) => {
    const { data, error } = await supabase.rpc('dots_seat', { p_id: gid, p_seat: n });
    if (error || !data?.token) { setErr('Не вдалося зайняти місце'); return null; }
    const s: Seat = { token: data.token, player: data.player };
    saveSeat(gid, s); setSeat(s); setErr('');
    return s;
  };
  // open a game by the link: take the next free place; if all are taken — in a game for two the guest plays
  // the second player anyway, in a bigger game he chooses his colour (see the buttons above the board)
  useEffect(() => {
    if (!id) return;
    (async () => {
      let s = readSeat(id);
      if (!s) {
        const { data, error } = await supabase.rpc('dots_join', { p_id: id });
        if (error) { setErr(error.message.includes('не знайдено') ? 'Гру не знайдено' : 'Не вдалося підключитися'); return; }
        s = { token: data.token, player: data.player };
        if (s.player) saveSeat(id, s);
        else {
          const { data: g } = await supabase.rpc('dots_get', { p_id: id });
          if (g && (g.players || 2) <= 2) s = (await takeSeat(id, 2)) || s;
        }
      }
      setSeat(s);
      load(id);
    })();
  }, [id, load]);

  // news from the other player
  useEffect(() => {
    if (!id) return;
    // not while our own orders are on the way (the answer would hide them for a moment)
    const t = setInterval(() => { if (!document.hidden && !actPending.current) load(id); }, 1500);
    return () => clearInterval(t);
  }, [id, load]);

  const startBot = (mode: Mode = game?.mode || 'dots', n = game?.players || fortN) => {
    setErr(''); setId(''); setVsBot(true); setSeat({ player: 1 });
    const [w, h] = mode === 'fort' ? boardSize(n) : [15, 20];
    setGame({ id: 'bot', w, h, moves: [], joined: true, finished: false, mode, players: mode === 'fort' ? n : 2, seated: n, no: Date.now() });
    window.history.replaceState({}, '', '/igra');
  };

  const newGame = async (mode: Mode = game?.mode || 'dots', n = game?.players || fortN) => {
    setBusy(true); setErr(''); setVsBot(false);
    const [w, h] = boardSize(n);
    const { data, error } = mode === 'fort'
      ? await supabase.rpc('fort_new', { p_players: n, p_w: w, p_h: h })
      : await supabase.rpc('dots_new_mode', { p_mode: mode, p_w: 15, p_h: 20 });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    saveSeat(data.id, { token: data.token, player: 1 });
    window.history.pushState({}, '', `/igra?g=${data.id}`);
    setGame(null); setSeat(null); setId(data.id);
  };

  const fort = game?.mode === 'fort';
  const botReplay = useRef(makeReplayer());
  const state = useMemo(() => (game && !fort ? computeDots(game.w, game.h, game.moves) : null), [game, fort]);

  // «Фортеці»: one action of this player (against the computer — on the phone; with a friend — through the server)
  const actChain = useRef<Promise<void>>(Promise.resolve());
  const actPending = useRef(0);
  const act = async (a: Action) => {
    if (!game || !seat) return;
    if (!vsBot) return actOnline(a);
    if (vsBot) { setGame(g => g && { ...g, moves: [...g.moves, { ...a, p: 1 }] }); return; }
  };
  // the live game against computers: a whole round of the world at once (every action knows whose it is)
  const actBatch = (list: Action[]) => {
    setGame(g => g && { ...g, moves: [...g.moves, ...list] });
  };
  const actOnline = async (a: Action) => {
    if (!game || !seat) return;
    if (!seat.token) return;
    setGame(g => g && { ...g, moves: [...g.moves, { ...a, p: seat.player }] });
    // one after another: a squad sends several orders in a row, the server must get them in this order
    const id = game.id, token = seat.token;
    actPending.current++;
    actChain.current = actChain.current.then(async () => {
      const { data, error } = await supabase.rpc('fort_act', { p_id: id, p_token: token, p_action: a });
      actPending.current--;
      if (error) { setErr(error.message); load(id); return; }
      // the answer to an older order would hide the newer ones shown already: take only the last answer
      setErr(''); if (!actPending.current) setGame(data as Game);
    });
    await actChain.current;
  };
  // the computer plays its whole turn, one action at a time, slow enough to watch the tanks drive and shoot
  useEffect(() => {
    if (!vsBot || !fort || !game || fort) return; // «Фортеці» against computers is the live game now: FortressBoard drives it
    const st = botReplay.current(game.moves as Action[], game.players || 2, [game.w, game.h]);
    if (st.winner || st.turn === 1) return;
    const t = setTimeout(() => {
      const a = botAction(st);
      setGame(g => g && { ...g, moves: [...g.moves, { ...a, p: st.turn }] });
    // the army marches almost together; shots and the rest slower, so they can be watched
    }, (st.fresh || []).every(e => e.k === 'move') && (st.fresh || []).length ? 300 : (st.fresh || []).some(e => e.k === 'shot') ? 900 : 650);
    return () => clearTimeout(t);
  }, [vsBot, fort, game]);
  const turn = game ? (game.moves.length % 2 === 0 ? 1 : 2) : 0;
  const myTurn = !!seat?.player && seat.player === turn && !!game?.joined && !game?.finished;
  // a friend invited from Telegram also gets the game without the shop around it
  const link = id ? `${window.location.origin}/igra?g=${id}${tg ? '&tg=1' : ''}` : '';

  const put = async (e: React.MouseEvent<SVGSVGElement>) => {
    if (!game || !state || !seat || !myTurn || busy || (!vsBot && !seat.token)) return;
    const svg = svgRef.current!; const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    const x = Math.round((p.x - PAD) / STEP), y = Math.round((p.y - PAD) / STEP);
    if (!canPut(state, x, y)) return;
    if (vsBot) {
      // the computer answers after a short pause, so its move is easy to see
      const after: Move[] = [...game.moves, [x, y, 1]];
      setGame({ ...game, moves: after });
      setBusy(true);
      setTimeout(() => {
        const m = botMove(game.w, game.h, after, 2);
        setGame(g => g && (m ? { ...g, moves: [...after, [m[0], m[1], 2]] } : { ...g, moves: after, finished: true }));
        setBusy(false);
      }, 450);
      return;
    }
    setBusy(true); setErr('');
    // shown at once, confirmed by the server
    setGame({ ...game, moves: [...game.moves, [x, y, seat.player]] });
    const { data, error } = await supabase.rpc('dots_move', { p_id: game.id, p_token: seat.token, p_x: x, p_y: y });
    setBusy(false);
    if (error) { setErr(error.message); load(game.id); return; }
    setGame(data as Game);
  };

  const finish = async () => {
    if (!game || !confirm('Завершити гру і порахувати очки?')) return;
    if (vsBot) { setGame({ ...game, finished: true }); return; }
    if (!seat?.token) return;
    const { data } = await supabase.rpc('dots_finish', { p_id: game.id, p_token: seat.token });
    if (data) setGame(data as Game);
  };

  const share = async () => {
    if (tg) {
      // Telegram's own «send to a chat» list
      const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('Зіграймо в «Точки»! Натисни посилання 👇')}`;
      const app = await telegramApp();
      if (app?.openTelegramLink) app.openTelegramLink(url); else window.open(url, '_blank');
      return;
    }
    try {
      if (navigator.share) { await navigator.share({ title: 'Гра «Точки»', text: 'Зіграймо в «Точки»!', url: link }); return; }
    } catch { /* closed */ }
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* no clipboard */ }
  };

  if (race) {
    return (
      <Suspense fallback={<div className="py-24 flex justify-center"><Loader2 className="animate-spin text-[#FFC300]" size={36} /></div>}>
        <RaceGame onBack={() => { setRace(false); window.history.replaceState({}, '', `/igra${tg ? '?tg=1' : ''}`); }} />
      </Suspense>
    );
  }

  // --- the start screen ---
  if (!id && !vsBot) {
    return (
      <div data-app-ready className="max-w-md mx-auto px-4 py-10 text-center">
        <h1 className="text-3xl font-black text-white mb-6">Ігри</h1>
        <button onClick={() => setRace(true)} className="w-full bg-gradient-to-br from-sky-500 to-emerald-500 rounded-2xl p-4 mb-4 text-left shadow-lg active:scale-[0.98] transition-transform">
          <h2 className="text-2xl font-black text-white">🏎️ Гонки <span className="text-xs bg-[#FFC300] text-black rounded-full px-2 py-0.5 align-middle">нове</span></h2>
          <p className="text-white/90 text-sm mt-1">Карти у світі з кубиків для всієї родини: 3 кола, зірочки, трамплін. По мережі з рідними або з комп'ютерами.</p>
        </button>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 mb-4 text-left">
          <h2 className="text-xl font-black text-white">🏰 Фортеці</h2>
          <p className="text-zinc-400 text-sm mb-3">Стратегія на аркуші в клітинку: замкніть коло — це ваша фортеця. Будуйте, копайте золото, збирайте армію і зруйнуйте чужі фортеці. <b className="text-white">З ботами — жива гра в реальному часі</b>, з друзями — покрокова.</p>
          <div className="flex items-center gap-2 mb-3">
            <span className="text-zinc-400 text-sm">Гравців:</span>
            {[2, 3, 4].map(k => (
              <button key={k} onClick={() => setFortN(k)} className={`w-10 h-9 rounded-lg font-black text-sm ${fortN === k ? 'bg-[#FFC300] text-black' : 'bg-zinc-800 text-white'}`}>{k}</button>
            ))}
          </div>
          <div className="flex items-center gap-2 mb-3">
            <span className="text-zinc-400 text-sm">Боти:</span>
            {([['easy', 'Легкі'], ['normal', 'Середні'], ['hard', 'Сильні']] as const).map(([k, label]) => (
              <button key={k} onClick={() => setLevel(k)} className={`px-3 h-9 rounded-lg font-black text-sm ${level === k ? 'bg-[#FFC300] text-black' : 'bg-zinc-800 text-white'}`}>{label}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => newGame('fort', fortN)} disabled={busy} className="flex items-center justify-center gap-1.5 bg-[#FFC300] text-black font-black py-3 rounded-xl text-sm disabled:opacity-50"><Users size={16} /> {fortN > 2 ? 'З друзями' : 'З другом'}</button>
            <button onClick={() => startBot('fort', fortN)} className="flex items-center justify-center gap-1.5 bg-zinc-800 text-white font-black py-3 rounded-xl text-sm"><Bot size={16} /> {fortN > 2 ? 'З ботами' : 'З ботом'}</button>
          </div>
        </div>
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 text-left">
          <h2 className="text-xl font-black text-white">• Точки</h2>
          <p className="text-zinc-400 text-sm mb-3">Класика на листочку в клітинку: ставте точки по черзі й обводьте точки суперника.</p>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => newGame('dots')} disabled={busy} className="flex items-center justify-center gap-1.5 bg-[#FFC300] text-black font-black py-3 rounded-xl text-sm disabled:opacity-50"><Users size={16} /> З другом</button>
            <button onClick={() => startBot('dots')} className="flex items-center justify-center gap-1.5 bg-zinc-800 text-white font-black py-3 rounded-xl text-sm"><Bot size={16} /> З ботом</button>
          </div>
        </div>
        {err && <p className="text-red-400 text-sm mt-4">{err}</p>}
        {!tg && <button onClick={onBack} className="block mx-auto mt-10 text-zinc-500 text-sm"><ArrowLeft size={14} className="inline" /> На сайт</button>}
      </div>
    );
  }

  // --- «Фортеці» ---
  if (game && fort) {
    return (
      <div data-app-ready className="w-full max-w-lg mx-auto px-3 py-3 overflow-hidden">
        {!tg && <button onClick={onBack} className="text-zinc-500 text-sm flex items-center gap-1 mb-1"><ArrowLeft size={14} /> На сайт</button>}
        {!game.joined && (
          <div className="mb-2">
            <button onClick={share} className="w-full h-11 rounded-xl bg-[#FFC300] text-black font-black text-sm flex items-center justify-center gap-2">
              <Share2 size={16} /> {copied ? 'Посилання скопійовано' : tg ? 'Запросити друга в Telegram' : 'Надіслати посилання другу'}
            </button>
            <p className="text-center text-xs text-zinc-400 mt-1">Підключилося гравців: {game.seated || 1} з {game.players || 2}</p>
            <button onClick={() => startBot('fort')} className="w-full h-10 mt-2 rounded-xl bg-zinc-800 text-white font-bold text-sm flex items-center justify-center gap-2"><Bot size={16} /> Поки нікого — грати з ботами</button>
          </div>
        )}
        {err && <p className="text-red-400 text-xs text-center mb-1">{err}</p>}
        {!vsBot && seat?.player === 0 && (
          <div className="mb-2 p-2 rounded-xl bg-zinc-900 border border-zinc-700 text-center">
            <p className="text-zinc-300 text-xs mb-1.5">Усі місця зайняті, ви дивитеся гру. Якщо ви гравець — оберіть свій колір:</p>
            <div className="flex justify-center gap-2">
              {Array.from({ length: (game.players || 2) - 1 }, (_, k) => k + 2).map(k => (
                <button key={k} onClick={() => takeSeat(game.id, k)} className="h-9 px-3 rounded-lg text-white text-xs font-black" style={{ background: PCOLORS[k] }}>{PNAMES[k]}</button>
              ))}
            </div>
          </div>
        )}
        <FortressBoard key={`${game.id}-${game.players}-${game.no || 0}`} live={vsBot} level={level} onBatch={actBatch} actions={game.moves as Action[]} n={game.players || 2} size={[game.w, game.h]} me={seat?.player || 0} vsBot={vsBot} joined={game.joined} busy={busy} onAct={act}
          footer={<>
            <button onClick={() => (vsBot ? startBot('fort') : newGame('fort'))} className="h-10 px-3 rounded-xl bg-zinc-800 text-white font-bold text-sm flex items-center gap-1 whitespace-nowrap"><Plus size={16} /> Нова гра</button>
            <button onClick={() => { setVsBot(false); setGame(null); setId(''); window.history.replaceState({}, '', '/igra'); }} className="h-10 px-3 rounded-xl bg-zinc-800 text-white font-bold text-sm whitespace-nowrap">Інші ігри</button>
          </>} />
      </div>
    );
  }

  if (!game || !state) {
    return <div data-app-ready className="py-20 text-center text-zinc-400">{err || <Loader2 className="animate-spin mx-auto text-[#FFC300]" size={36} />}</div>;
  }

  const W = (game.w - 1) * STEP + PAD * 2, H = (game.h - 1) * STEP + PAD * 2;
  const pos = (i: number) => ({ x: PAD + (i % game.w) * STEP, y: PAD + Math.floor(i / game.w) * STEP });
  // lines of a closed ring: neighbouring live dots of a player that both touch his captured area
  const touchesArea = (i: number, p: number) => {
    const x = i % game.w, y = Math.floor(i / game.w);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < game.w && ny < game.h && state.area[ny * game.w + nx] === p) return true;
    }
    return false;
  };
  const lines: React.ReactNode[] = [];
  for (let i = 0; i < state.dot.length; i++) {
    const p = state.dot[i];
    if (!p || state.dead[i] || !touchesArea(i, p)) continue;
    const x = i % game.w;
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
      const nx = x + dx, ny = Math.floor(i / game.w) + dy;
      if (nx < 0 || nx >= game.w || ny >= game.h) continue;
      const j = ny * game.w + nx;
      if (state.dot[j] === p && !state.dead[j] && touchesArea(j, p)) {
        const a = pos(i), b = pos(j);
        lines.push(<line key={`${i}-${j}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={COLORS[p]} strokeWidth={2.5} strokeLinecap="round" />);
      }
    }
  }

  const me = seat?.player || 0;
  const status = game.finished
    ? (state.score[1] === state.score[2] ? 'Гру завершено: нічия'
      : vsBot ? (state.score[1] > state.score[2] ? 'Ви перемогли! 🎉' : 'Переміг бот. Ще раз?')
      : `Гру завершено: перемогли ${NAMES[state.score[1] > state.score[2] ? 1 : 2]}`)
    : vsBot ? (myTurn ? 'Ваш хід' : 'Бот думає…')
    : !game.joined ? 'Чекаємо другого гравця — надішліть йому посилання'
    : !me ? `Ви дивитеся гру. Хід: ${NAMES[turn]}`
    : myTurn ? 'Ваш хід' : 'Хід суперника…';

  return (
    <div data-app-ready className="w-full max-w-lg mx-auto px-3 py-4 overflow-hidden">
      <div className="flex items-center justify-between gap-2 mb-2">
        {tg ? <span className="text-sm font-black text-white">Точки</span> : <button onClick={onBack} className="text-zinc-500 text-sm flex items-center gap-1"><ArrowLeft size={14} /> На сайт</button>}
        <div className="flex items-center gap-3 text-lg font-black">
          <span style={{ color: COLORS[1] }}>● {state.score[1]}</span>
          <span className="text-zinc-600">:</span>
          <span style={{ color: COLORS[2] }}>{state.score[2]} ●</span>
        </div>
      </div>
      <p className={`text-center text-sm font-bold mb-2 ${myTurn ? 'text-[#FFC300]' : 'text-zinc-400'}`}>
        {me ? <>Ви граєте <span style={{ color: COLORS[me] }}>{NAMES[me].toLowerCase()}</span>{vsBot ? ' проти бота' : ''} · </> : null}{status}
      </p>
      {!game.joined && (
        <div className="mb-3">
          <button onClick={share} className="w-full h-11 rounded-xl bg-[#FFC300] text-black font-black text-sm flex items-center justify-center gap-2">
            {tg || typeof navigator.share === 'function' ? <Share2 size={16} /> : <Copy size={16} />} {copied ? 'Посилання скопійовано' : tg ? 'Запросити друга в Telegram' : 'Надіслати посилання другу'}
          </button>
          <p className="text-[11px] text-zinc-500 mt-1 truncate text-center">{link}</p>
          <button onClick={() => startBot('dots')} className="w-full h-10 mt-2 rounded-xl bg-zinc-800 text-white font-bold text-sm flex items-center justify-center gap-2"><Bot size={16} /> Поки нікого — грати з ботом</button>
        </div>
      )}
      <div className="bg-white rounded-2xl overflow-hidden shadow-xl touch-manipulation">
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block select-none" onClick={put} role="img" aria-label="Поле гри">
          {Array.from({ length: game.w }, (_, x) => <line key={`v${x}`} x1={PAD + x * STEP} y1={0} x2={PAD + x * STEP} y2={H} stroke="#bfdbfe" strokeWidth={1} />)}
          {Array.from({ length: game.h }, (_, y) => <line key={`h${y}`} x1={0} y1={PAD + y * STEP} x2={W} y2={PAD + y * STEP} stroke="#bfdbfe" strokeWidth={1} />)}
          {Array.from(state.area).map((p, i) => p ? <rect key={`a${i}`} x={pos(i).x - STEP / 2} y={pos(i).y - STEP / 2} width={STEP} height={STEP} fill={COLORS[p]} opacity={0.18} /> : null)}
          {lines}
          {Array.from(state.dot).map((p, i) => p ? (
            <circle key={`d${i}`} cx={pos(i).x} cy={pos(i).y} r={state.dead[i] ? 3.5 : 6} fill={COLORS[p]} opacity={state.dead[i] ? 0.45 : 1} />
          ) : null)}
          {game.moves.length > 0 && (() => { const [x, y] = game.moves[game.moves.length - 1]; return <circle cx={PAD + x * STEP} cy={PAD + y * STEP} r={9} fill="none" stroke="#111" strokeWidth={1.5} />; })()}
        </svg>
      </div>
      {err && <p className="text-red-400 text-sm text-center mt-2">{err}</p>}
      <div className="flex justify-center gap-2 mt-3">
        <button onClick={() => (vsBot ? startBot('dots') : newGame('dots'))} disabled={busy && !vsBot} className="h-10 px-3 rounded-xl bg-zinc-800 text-white font-bold text-sm flex items-center gap-1 whitespace-nowrap"><Plus size={16} /> Нова гра</button>
        {vsBot && <button onClick={() => newGame('dots')} className="h-10 px-3 rounded-xl bg-zinc-800 text-white font-bold text-sm flex items-center gap-1 whitespace-nowrap"><Users size={16} /> З другом</button>}
        {me > 0 && game.joined && !game.finished && <button onClick={finish} className="h-10 px-3 rounded-xl bg-zinc-800 text-white font-bold text-sm flex items-center gap-1 whitespace-nowrap"><Flag size={16} /> Завершити</button>}
      </div>
      {me > 0 && <p className="text-[11px] text-zinc-500 text-center mt-3">Обведіть точки суперника своїми точками (можна по діагоналі) — вони стають вашими. Всередину захопленої області ставити не можна.</p>}
    </div>
  );
};

export default DotsGame;
