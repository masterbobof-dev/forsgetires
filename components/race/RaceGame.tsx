import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Share2, Copy, Users, Bot, Volume2, VolumeX, X, Loader2 } from 'lucide-react';
import { buildTrack, N } from './track';
import { type Car, gridCar, stepCar, pushApart, catchUp, newStars, newBrain, botSteer, standings, prog, type BotBrain, type StarClock, MAX, RACE } from './sim';
import { createWorld, CAR_COLORS, type World } from './scene';
import { openRoom, newRoomCode, toSnap, type Member, type RosterItem, type Room, type Snap, type StartMsg } from './net';
import { unlockRaceSound, sfx, motorSound, stopRaceSound } from './raceSound';
import { soundOn, setSoundOn } from '../game/sound';
import { inTelegram, telegramApp } from '../game/telegram';

/**
 * «Гонки» — karts in a world of blocks, for the whole family. 3 laps; the gas is on by itself, a finger on the left or
 * the right half of the screen steers. Over the internet by a link (each on his own phone) or with computers.
 */

const ID_KEY = 'race_me';
const BOT_NAMES = ['Бібі', 'Жужа', 'Турбо', 'Кубик'];
const myId = () => {
  try { let v = localStorage.getItem(ID_KEY); if (!v) { v = Math.random().toString(36).slice(2, 10); localStorage.setItem(ID_KEY, v); } return v; }
  catch { return Math.random().toString(36).slice(2, 10); }
};
const savedName = () => {
  try { const n = localStorage.getItem('race_name'); if (n) return n; } catch { /* private mode */ }
  const tg = (window as any).Telegram?.WebApp?.initDataUnsafe?.user?.first_name;
  return (tg || 'Гравець').slice(0, 12);
};
const savedColor = () => { try { return Number(localStorage.getItem('race_color') || 0) % CAR_COLORS.length; } catch { return 0; } };

type Phase = 'menu' | 'lobby' | 'race';
type Hud = { lap: number; place: number; stars: number; count: string; mine?: { place: number }; results?: { id: string; name: string; color: number; bot: boolean; time: number; done: boolean }[]; dots: { x: number; z: number; c: string; me: boolean }[] };

const MEDAL = ['🥇', '🥈', '🥉'];

const RaceGame: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const tg = inTelegram();
  const [phase, setPhase] = useState<Phase>(() => (new URLSearchParams(window.location.search).get('race') ? 'lobby' : 'menu'));
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('race') || '');
  const [me, setMe] = useState<Member>(() => ({ id: myId(), name: savedName(), color: savedColor(), at: Date.now() }));
  const [members, setMembers] = useState<Member[]>([]);
  const [online, setOnline] = useState(false);
  const [addBots, setAddBots] = useState(true);
  const [laps, setLaps] = useState(() => { try { return Number(localStorage.getItem('race_laps')) || 3; } catch { return 3; } });
  /** the race now going on (repeats of the same start are ignored) */
  const ridRef = useRef('');
  /** when the last kart came over the internet (in the garage: «a race is on now») */
  const lastStateRef = useRef(0);
  const [busyRace, setBusyRace] = useState(false);
  const [roster, setRoster] = useState<RosterItem[] | null>(null);
  const [host, setHost] = useState('');
  const [hud, setHud] = useState<Hud>({ lap: 1, place: 1, stars: 0, count: '', dots: [] });
  const [sound, setSound] = useState(soundOn());
  const [copied, setCopied] = useState(false);
  const roomRef = useRef<Room | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const steerRef = useRef({ touches: new Map<number, number>(), keys: 0 });
  const remoteRef = useRef<(cars: Snap[]) => void>(() => {});
  const track = useMemo(() => buildTrack(), []);

  useEffect(() => {
    document.title = 'Гонки — гра для всієї родини';
    // in Telegram: a finger moving down must steer, not close the game
    if (tg) telegramApp().then(app => { try { app?.disableVerticalSwipes?.(); } catch { /* old Telegram */ } });
  }, [tg]);

  // --- the room (over the internet) ---
  useEffect(() => {
    if (!code) return;
    const room = openRoom(code, me, {
      members: setMembers,
      status: setOnline,
      start: m => {
        if (m.rid === ridRef.current) return;
        ridRef.current = m.rid;
        if (!m.roster.some(r => r.id === me.id)) return; // came after the start: waits in the garage for the next race
        setLaps(m.laps || 3); setHost(m.host); setRoster(m.roster); setPhase('race');
      },
      state: cars => { lastStateRef.current = Date.now(); remoteRef.current(cars); },
      again: () => { setRoster(null); setPhase('lobby'); },
    });
    roomRef.current = room;
    return () => { room.leave(); roomRef.current = null; };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  // the same colour as somebody who came earlier? take a free one
  useEffect(() => {
    if (phase !== 'lobby') return;
    const earlier = members.filter(m => m.id !== me.id && (m.at < me.at || (m.at === me.at && m.id < me.id)));
    if (!earlier.some(m => m.color === me.color)) return;
    const used = new Set(members.filter(m => m.id !== me.id).map(m => m.color));
    const free = [...Array(CAR_COLORS.length).keys()].find(c => !used.has(c));
    if (free !== undefined) setMe(m => ({ ...m, color: free }));
  }, [members, phase]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    roomRef.current?.update(me);
    try { localStorage.setItem('race_name', me.name); localStorage.setItem('race_color', String(me.color)); } catch { /* private mode */ }
  }, [me]);
  useEffect(() => { try { localStorage.setItem('race_laps', String(laps)); } catch { /* private mode */ } }, [laps]);
  // in the garage: is a race of the others going on right now?
  useEffect(() => {
    if (phase !== 'lobby') return;
    const iv = setInterval(() => setBusyRace(Date.now() - lastStateRef.current < 2500), 1000);
    return () => clearInterval(iv);
  }, [phase]);

  const link = code ? `${window.location.origin}/igra?race=${code}${tg ? '&tg=1' : ''}` : '';
  const share = async () => {
    unlockRaceSound();
    if (tg) {
      const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('Поїхали на гонки! 🏎️')}`;
      const app = await telegramApp();
      if (app?.openTelegramLink) app.openTelegramLink(url); else window.open(url, '_blank');
      return;
    }
    try { if (navigator.share) { await navigator.share({ title: 'Гонки', text: 'Поїхали на гонки! 🏎️', url: link }); return; } } catch { /* closed */ }
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* no clipboard */ }
  };

  const withFriends = () => {
    unlockRaceSound();
    const c = newRoomCode();
    window.history.pushState({}, '', `/igra?race=${c}${tg ? '&tg=1' : ''}`);
    setCode(c); setPhase('lobby');
  };
  const withBots = () => {
    unlockRaceSound();
    setCode('');
    const r: RosterItem[] = [{ id: me.id, name: me.name, color: me.color, bot: false }];
    fillBots(r, 3);
    setHost(me.id); setRoster(r); setPhase('race');
  };
  const fillBots = (r: RosterItem[], upTo: number) => {
    let k = 0;
    while (r.length < upTo) {
      const used = new Set(r.map(x => x.color));
      const color = [...Array(CAR_COLORS.length).keys()].find(c => !used.has(c)) ?? k;
      r.push({ id: `bot${k}`, name: BOT_NAMES[k % BOT_NAMES.length], color, bot: true }); k++;
    }
  };
  const startOnline = () => {
    unlockRaceSound();
    const r: RosterItem[] = members.slice(0, 6).map(m => ({ id: m.id, name: m.name, color: m.color, bot: false }));
    if (!r.find(x => x.id === me.id)) r.unshift({ id: me.id, name: me.name, color: me.color, bot: false });
    const used = new Set<number>();
    for (const x of r) { // no two karts of one colour
      if (used.has(x.color)) x.color = [...Array(CAR_COLORS.length).keys()].find(c => !used.has(c)) ?? x.color;
      used.add(x.color);
    }
    if (addBots) fillBots(r, 3);
    const msg: StartMsg = { roster: r, host: me.id, laps, rid: Math.random().toString(36).slice(2, 10) };
    ridRef.current = msg.rid;
    roomRef.current?.start(msg);
    // say it again a few times: a phone whose connection blinked still gets the start
    [700, 1500, 2300].forEach(ms => setTimeout(() => roomRef.current?.start(msg), ms));
    setHost(me.id); setRoster(r); setPhase('race');
  };
  const again = () => {
    if (code) { roomRef.current?.again(); setRoster(null); setPhase('lobby'); }
    else withBots();
  };
  const leave = () => {
    stopRaceSound();
    if (code) { window.history.replaceState({}, '', `/igra${tg ? '?tg=1' : ''}`); setCode(''); }
    setRoster(null); setPhase('menu');
  };

  // --- the race itself ---
  useEffect(() => {
    if (phase !== 'race' || !roster || !canvasRef.current) return;
    let world: World;
    try { world = createWorld(canvasRef.current, track); }
    catch { setHud(h => ({ ...h, count: 'Телефон не вміє показувати 3D 😔' })); return; }
    const isHost = host === me.id;
    RACE.laps = laps;
    const LAPS = laps;
    const cars = new Map<string, Car>();
    const shown = new Map<string, Car>();   // what is drawn (others: smoothed)
    const target = new Map<string, { s: Snap; at: number }>();
    const brains = new Map<string, BotBrain>();
    const starClocks = new Map<string, StarClock>();
    roster.forEach((r, k) => {
      const c = gridCar(track, r.id, k);
      shown.set(r.id, c);
      world.addCar(r.id, CAR_COLORS[r.color], r.name);
      if (r.id === me.id || (r.bot && isHost)) {
        cars.set(r.id, c); starClocks.set(r.id, newStars());
        if (r.bot) brains.set(r.id, newBrain([0.95, 0.975, 0.93, 0.96][k % 4]));
      }
    });
    const mine = cars.get(me.id)!;
    const myStars = starClocks.get(me.id)!;
    remoteRef.current = list => {
      const now = performance.now();
      for (const s of list) if (!cars.has(s[0])) target.set(s[0], { s, at: now });
    };
    const START_IN = 4.2; // seconds of the countdown
    const t0 = performance.now();
    let last = t0, acc = 0, raceT = 0, lastSend = 0, lastHud = 0, beeped = -1, raf = 0, finishedAt = 0, celebrated = false;
    const angLerp = (a: number, b: number, k: number) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const time = (now - t0) / 1000 - START_IN; // race clock: <0 during the countdown
      const go = time >= 0;
      // countdown
      const sec = Math.ceil(-time);
      if (!go && sec <= 3 && sec !== beeped) { beeped = sec; sfx.beep(false); }
      if (go && beeped !== 0) { beeped = 0; sfx.beep(true); }
      // steering of my finger / keys
      const st = steerRef.current;
      let steer = st.keys;
      if (st.touches.size) { let s = 0; st.touches.forEach(v => { s += v; }); steer = Math.max(-1, Math.min(1, s)); }
      // physics in small equal steps
      acc += dt;
      const all = [...shown.values()];
      const leader = Math.max(...all.map(prog));
      while (acc >= 1 / 60) {
        acc -= 1 / 60;
        if (go) raceT += 1 / 60; // the race clock counts the steps of the game (fair on a slow phone too)
        cars.forEach((c, id) => {
          const brain = brains.get(id);
          const s = brain ? botSteer(track, c, brain, 1 / 60) : steer;
          const bonus = catchUp(c, leader, !!brain) + (brain ? brain.skill - 1 : 0);
          stepCar(track, c, go ? s : 0, 1 / 60, bonus, starClocks.get(id)!, raceT, go);
          pushApart(c, all);
        });
      }
      // sounds and effects of my kart
      const e = mine.ev;
      if (e.star) { sfx.star(); world.spawn(mine.x, mine.y + 2, mine.z, '#fcd34d', 10, 7, 0.25, 0.5); }
      if (e.boost) sfx.boost();
      if (e.jump) sfx.jump();
      if (e.land) sfx.land();
      if (e.bump && Math.random() < 0.15) sfx.bump();
      if (e.lap && mine.lap > 0 && mine.lap < LAPS) sfx.lap();
      if (mine.finished && !finishedAt) finishedAt = now;
      cars.forEach(c => { c.ev = {}; });
      motorSound(go && !mine.finished, mine.speed / MAX);
      // the others: smoothly towards what came over the internet
      target.forEach(({ s, at }, id) => {
        const c = shown.get(id); if (!c) return;
        const age = Math.min(0.3, (now - at) / 1000);
        const tx = s[1] + Math.cos(s[4]) * s[5] * age, tz = s[2] + Math.sin(s[4]) * s[5] * age;
        const k = 1 - Math.exp(-dt * 10);
        if (Math.hypot(tx - c.x, tz - c.z) > 25) { c.x = tx; c.z = tz; } else { c.x += (tx - c.x) * k; c.z += (tz - c.z) * k; }
        c.y += (s[3] - c.y) * k; c.h = angLerp(c.h, s[4], k);
        c.speed = s[5]; c.i = s[6]; c.lap = s[7]; c.finished = s[8]; c.steerShown = s[9];
        c.boost = s[10] ? 1 : 0; c.air = !!s[11]; c.blink = s[12] ? 1 : 0; c.stars = s[13];
        c.wheel += c.speed * dt / 1.1;
      });
      // send mine (and the computers) 10 times a second
      if (roomRef.current && now - lastSend > 100) {
        lastSend = now;
        roomRef.current.state([...cars.values()].map(toSnap));
      }
      world.frame(all, mine, dt, myStars, go ? 0 : Math.max(0, Math.min(1, -time / START_IN)));
      // the finish: confetti for me, results when everybody (people) is in, or a while after
      const humans = roster.filter(r => !r.bot).map(r => shown.get(r.id)!);
      if (finishedAt && !celebrated) { celebrated = true; world.confetti(mine.x, mine.y, mine.z); const p = standings(all).indexOf(mine); (p === 0 ? sfx.win : sfx.finish)(); }
      const allIn = humans.every(c => c.finished);
      const waitedLong = finishedAt && now - finishedAt > 25000;
      // HUD a few times a second
      if (now - lastHud > 120) {
        lastHud = now;
        const order = standings(all);
        const showResults = !!finishedAt && (allIn || waitedLong);
        setHud({
          lap: Math.max(1, Math.min(LAPS, mine.lap + 1)),
          place: order.indexOf(mine) + 1,
          stars: mine.stars,
          count: go ? (time < 1.2 ? 'ГАЙДА!' : '') : sec <= 3 ? String(sec) : '',
          mine: finishedAt ? { place: order.indexOf(mine) + 1 } : undefined,
          results: showResults ? order.map(c => { const r = roster.find(x => x.id === c.id)!; return { id: c.id, name: r.name, color: r.color, bot: r.bot, time: c.finished, done: !!c.finished }; }) : undefined,
          dots: all.map(c => ({ x: c.x, z: c.z, c: CAR_COLORS[roster.find(r => r.id === c.id)?.color ?? 0], me: c === mine })),
        });
      }
    };
    raf = requestAnimationFrame(loop);
    const onResize = () => world.resize();
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      motorSound(false); stopRaceSound();
      remoteRef.current = () => {};
      world.dispose();
    };
  }, [phase, roster]); // eslint-disable-line react-hooks/exhaustive-deps

  // keys on a computer
  useEffect(() => {
    if (phase !== 'race') return;
    const down = new Set<string>();
    const upd = () => { steerRef.current.keys = (down.has('r') ? 1 : 0) - (down.has('l') ? 1 : 0); };
    const kd = (e: KeyboardEvent) => { const k = /Left|KeyA/.test(e.code) ? 'l' : /Right|KeyD/.test(e.code) ? 'r' : ''; if (k) { down.add(k); upd(); e.preventDefault(); } };
    const ku = (e: KeyboardEvent) => { const k = /Left|KeyA/.test(e.code) ? 'l' : /Right|KeyD/.test(e.code) ? 'r' : ''; if (k) { down.delete(k); upd(); } };
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }, [phase]);

  const touch = (e: React.PointerEvent, up = false) => {
    unlockRaceSound();
    const m = steerRef.current.touches;
    if (up) m.delete(e.pointerId);
    else if (e.type === 'pointerdown' || m.has(e.pointerId)) m.set(e.pointerId, e.clientX < window.innerWidth / 2 ? -1 : 1);
  };

  // --- the map in the corner ---
  const mapPath = useMemo(() => {
    let d = '';
    for (let i = 0; i <= N; i += 10) d += `${i ? 'L' : 'M'}${track.x[i % N].toFixed(0)},${track.z[i % N].toFixed(0)}`;
    return d + 'Z';
  }, [track]);

  // ====== screens ======
  if (phase === 'menu') {
    return (
      <div data-app-ready className="max-w-md mx-auto px-4 py-8 text-center">
        <div className="text-6xl mb-2">🏎️</div>
        <h1 className="text-3xl font-black text-white mb-2">Гонки</h1>
        <p className="text-zinc-400 mb-6">Карти у світі з кубиків. Газ — сам, кермо — пальчиком ліворуч чи праворуч. 3 кола, зірочки, трамплін!</p>
        <NameColor me={me} setMe={setMe} taken={[]} />
        <LapChooser laps={laps} setLaps={setLaps} />
        <div className="grid gap-3 mt-5">
          <button onClick={withFriends} className="flex items-center justify-center gap-2 bg-[#FFC300] text-black font-black py-4 rounded-2xl text-lg"><Users size={22} /> З друзями (за посиланням)</button>
          <button onClick={withBots} className="flex items-center justify-center gap-2 bg-zinc-800 text-white font-black py-4 rounded-2xl text-lg"><Bot size={22} /> З комп'ютерами</button>
        </div>
        <button onClick={onBack} className="block mx-auto mt-8 text-zinc-500 text-sm"><ArrowLeft size={14} className="inline" /> Інші ігри</button>
      </div>
    );
  }

  if (phase === 'lobby') {
    const others = members.filter(m => m.id !== me.id);
    const total = Math.max(members.length, 1);
    return (
      <div data-app-ready className="max-w-md mx-auto px-4 py-6 text-center">
        <h1 className="text-2xl font-black text-white mb-1">🏁 Гараж</h1>
        <p className="text-zinc-400 text-sm mb-4">Надішліть посилання рідним — коли всі тут, тисніть «Старт!»</p>
        <NameColor me={me} setMe={setMe} taken={others.map(o => o.color)} />
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 mt-4 text-left space-y-2">
          {members.length === 0 && <p className="text-zinc-500 text-sm flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Підключаємося…</p>}
          {members.map(m => (
            <div key={m.id} className="flex items-center gap-3 bg-black/40 rounded-xl px-3 py-2">
              <span className="w-8 h-8 rounded-lg flex items-center justify-center text-lg" style={{ background: CAR_COLORS[m.color] }}>🏎️</span>
              <span className="text-white font-bold flex-1 truncate">{m.name}{m.id === me.id ? ' (ви)' : ''}</span>
              <span className="text-emerald-400 text-xs font-bold">тут</span>
            </div>
          ))}
          {total < 3 && [...Array(3 - total)].map((_, k) => (
            <div key={k} className="flex items-center gap-3 rounded-xl px-3 py-2 border border-dashed border-zinc-700">
              <span className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center">{addBots ? '🤖' : '…'}</span>
              <span className="text-zinc-500 text-sm">{addBots ? "чекаємо… або поїде комп'ютер" : 'чекаємо…'}</span>
            </div>
          ))}
        </div>
        <LapChooser laps={laps} setLaps={setLaps} />
        {busyRace && <p className="text-amber-300 text-sm mt-3">🏁 Зараз інші ще їдуть — дочекайтеся кінця, і поїдете разом наступну гонку.</p>}
        <label className="flex items-center justify-center gap-2 text-zinc-300 text-sm mt-3">
          <input type="checkbox" checked={addBots} onChange={e => setAddBots(e.target.checked)} className="w-5 h-5 accent-[#FFC300]" />
          Додати комп'ютери, щоб було 3 машинки
        </label>
        <div className="grid grid-cols-2 gap-2 mt-4">
          <button onClick={share} className="flex items-center justify-center gap-2 bg-zinc-800 text-white font-black py-3 rounded-xl">{copied ? <><Copy size={18} /> Скопійовано</> : <><Share2 size={18} /> Посилання</>}</button>
          <button onClick={startOnline} disabled={!online} className="bg-[#FFC300] text-black font-black py-3 rounded-xl text-lg disabled:opacity-50">Старт!</button>
        </div>
        {!online && members.length > 0 && <p className="text-red-400 text-sm mt-2">Немає зв'язку, пробуємо ще…</p>}
        <button onClick={leave} className="block mx-auto mt-8 text-zinc-500 text-sm"><ArrowLeft size={14} className="inline" /> Вийти</button>
      </div>
    );
  }

  // --- the race ---
  const placeColor = hud.place === 1 ? '#facc15' : hud.place === 2 ? '#e5e7eb' : hud.place === 3 ? '#f59e0b' : '#ffffff';
  const xs = track.x, zs = track.z;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < N; i += 20) { minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]); minZ = Math.min(minZ, zs[i]); maxZ = Math.max(maxZ, zs[i]); }
  return (
    <div className="fixed inset-0 bg-sky-300 select-none touch-none overflow-hidden" style={{ WebkitUserSelect: 'none' }}>
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />
      {/* steering: the left and the right half of the screen */}
      <div className="absolute inset-0" onPointerDown={e => touch(e)} onPointerMove={e => touch(e)} onPointerUp={e => touch(e, true)} onPointerCancel={e => touch(e, true)} onPointerLeave={e => touch(e, true)} onContextMenu={e => e.preventDefault()} />
      {/* top: lap, place, stars */}
      <div className="absolute top-0 inset-x-0 p-3 flex items-start justify-between pointer-events-none" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
        <div className="flex flex-col gap-2">
          <div className="bg-black/55 rounded-2xl px-3 py-1.5 text-white font-black text-lg">Коло {hud.lap}/{laps}</div>
          <div className="bg-black/55 rounded-2xl px-3 py-1.5 text-white font-black text-lg">⭐ {hud.stars}</div>
        </div>
        <div className="bg-black/55 rounded-2xl px-4 py-1 text-center">
          <div className="font-black text-5xl leading-none" style={{ color: placeColor }}>{hud.place}</div>
          <div className="text-white/80 text-xs font-bold">місце</div>
        </div>
        <svg viewBox={`${minX - 12} ${minZ - 12} ${maxX - minX + 24} ${maxZ - minZ + 24}`} className="w-28 h-20 bg-black/45 rounded-2xl p-1">
          <path d={mapPath} fill="none" stroke="#9ca3af" strokeWidth={9} strokeLinejoin="round" />
          {hud.dots.map((d, k) => <circle key={k} cx={d.x} cy={d.z} r={d.me ? 11 : 8} fill={d.c} stroke="#fff" strokeWidth={d.me ? 4 : 2} />)}
        </svg>
      </div>
      {/* sound and exit */}
      <div className="absolute left-3 flex gap-2" style={{ bottom: 'max(12px, env(safe-area-inset-bottom))' }}>
        <button onPointerDown={e => e.stopPropagation()} onClick={() => { if (confirm('Вийти з гонки?')) leave(); }} className="w-10 h-10 rounded-full bg-black/50 text-white flex items-center justify-center relative z-10"><X size={18} /></button>
        <button onPointerDown={e => e.stopPropagation()} onClick={() => { setSoundOn(!sound); setSound(!sound); unlockRaceSound(); }} className="w-10 h-10 rounded-full bg-black/50 text-white flex items-center justify-center relative z-10">{sound ? <Volume2 size={18} /> : <VolumeX size={18} />}</button>
      </div>
      {/* the two big arrows (a hint for the child where to press) */}
      {!hud.results && (
        <div className="absolute inset-x-0 flex justify-between px-6 pointer-events-none" style={{ bottom: 'max(70px, calc(env(safe-area-inset-bottom) + 60px))' }}>
          <div className="w-20 h-20 rounded-full bg-white/25 border-4 border-white/60 flex items-center justify-center text-4xl text-white font-black">◀</div>
          <div className="w-20 h-20 rounded-full bg-white/25 border-4 border-white/60 flex items-center justify-center text-4xl text-white font-black">▶</div>
        </div>
      )}
      {/* countdown */}
      {hud.count && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div key={hud.count} className="text-8xl font-black text-white animate-in zoom-in-50 duration-300" style={{ textShadow: '0 6px 0 #111827, 0 0 30px rgba(0,0,0,.4)', color: hud.count === 'ГАЙДА!' ? '#facc15' : '#fff' }}>{hud.count}</div>
        </div>
      )}
      {/* my finish while waiting for the others */}
      {hud.mine && !hud.results && (
        <div className="absolute inset-x-0 top-1/3 flex justify-center pointer-events-none">
          <div className="bg-black/60 rounded-3xl px-6 py-4 text-center animate-in zoom-in-75 duration-300">
            <div className="text-6xl">{hud.mine.place <= 3 ? MEDAL[hud.mine.place - 1] : '🏁'}</div>
            <div className="text-white font-black text-2xl mt-1">Фініш! {hud.mine.place} місце</div>
            <div className="text-white/70 text-sm">Чекаємо на інших…</div>
          </div>
        </div>
      )}
      {/* the podium */}
      {hud.results && <Podium results={hud.results} meId={me.id} onAgain={again} onLeave={leave} online={!!code} />}
    </div>
  );
};

/** how many laps */
const LapChooser: React.FC<{ laps: number; setLaps: (n: number) => void }> = ({ laps, setLaps }) => (
  <div className="flex items-center justify-center gap-2 mt-3">
    <span className="text-zinc-400 text-sm font-bold">Кіл:</span>
    {[1, 3, 5].map(n => (
      <button key={n} onClick={() => setLaps(n)} className={`w-12 h-10 rounded-xl font-black ${laps === n ? 'bg-[#FFC300] text-black' : 'bg-zinc-800 text-white'}`}>{n}</button>
    ))}
  </div>
);

/** name and colour of my kart */
const NameColor: React.FC<{ me: Member; setMe: (m: Member) => void; taken: number[] }> = ({ me, setMe, taken }) => (
  <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 text-left">
    <label className="text-zinc-400 text-xs font-bold">Ім'я гонщика</label>
    <input value={me.name} maxLength={12} onChange={e => setMe({ ...me, name: e.target.value })} className="w-full bg-black text-white font-bold text-lg rounded-xl px-3 py-2 mt-1 mb-3 outline-none border border-zinc-700 focus:border-[#FFC300]" />
    <div className="text-zinc-400 text-xs font-bold mb-1.5">Колір машинки</div>
    <div className="flex gap-2 justify-between">
      {CAR_COLORS.map((c, k) => {
        const busy = taken.includes(k) && me.color !== k;
        return (
          <button key={c} disabled={busy} onClick={() => setMe({ ...me, color: k })} aria-label={`колір ${k + 1}`}
            className={`w-11 h-11 rounded-xl flex items-center justify-center text-xl transition-transform ${me.color === k ? 'ring-4 ring-white scale-110' : ''} ${busy ? 'opacity-25' : ''}`} style={{ background: c }}>
            {me.color === k ? '🏎️' : ''}
          </button>
        );
      })}
    </div>
  </div>
);

const Podium: React.FC<{ results: NonNullable<Hud['results']>; meId: string; onAgain: () => void; onLeave: () => void; online: boolean }> = ({ results, meId, onAgain, onLeave, online }) => {
  const top = results.slice(0, 3);
  const order = [1, 0, 2].filter(k => top[k]);
  const heights = ['h-32', 'h-24', 'h-16'];
  const winner = results[0];
  return (
    <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center p-4 animate-in fade-in duration-500" onPointerDown={e => e.stopPropagation()}>
      <div className="text-6xl mb-1 animate-bounce">🏆</div>
      <div className="text-white font-black text-2xl text-center">Переможець — <span style={{ color: CAR_COLORS[winner.color] }}>{winner.name}</span>!</div>
      <div className="flex items-end gap-3 mt-6">
        {order.map(k => {
          const r = top[k];
          return (
            <div key={r.id} className="flex flex-col items-center w-24">
              <div className="text-4xl">{MEDAL[k]}</div>
              <div className="text-white font-black text-sm truncate max-w-full">{r.name}{r.id === meId ? ' ⭐' : ''}</div>
              <div className="w-10 h-6 rounded-md my-1" style={{ background: CAR_COLORS[r.color] }} />
              <div className={`w-full ${heights[k]} rounded-t-xl flex items-start justify-center pt-2 font-black text-3xl text-black`} style={{ background: ['#facc15', '#e5e7eb', '#f59e0b'][k] }}>{k + 1}</div>
            </div>
          );
        })}
      </div>
      {results.length > 3 && (
        <div className="mt-3 text-white/80 text-sm">{results.slice(3).map((r, k) => `${k + 4}. ${r.name}`).join(' · ')}</div>
      )}
      <div className="mt-2 text-white/60 text-xs">{results.filter(r => r.done).map(r => `${r.name}: ${r.time.toFixed(1)} с`).join(' · ')}</div>
      <div className="grid grid-cols-2 gap-3 mt-6 w-full max-w-xs">
        <button onClick={onLeave} className="bg-zinc-800 text-white font-black py-3 rounded-2xl">Вийти</button>
        <button onClick={onAgain} className="bg-[#FFC300] text-black font-black py-3 rounded-2xl text-lg">{online ? 'Ще раз!' : 'Ще раз!'}</button>
      </div>
    </div>
  );
};

export default RaceGame;
