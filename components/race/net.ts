import { supabase } from '../../supabaseClient';

/**
 * Playing over the internet: everybody with the same link is in one «room» (a live channel, nothing is saved).
 * Who is in the garage — «presence»; the start, the cars 10 times a second and «once more» — short messages.
 * Each phone drives its own kart and shows the others; the phone that pressed «Старт» also drives the computers.
 */

export type Member = { id: string; name: string; color: number; at: number };
export type RosterItem = { id: string; name: string; color: number; bot: boolean };
/** a car in a message: id, x, z, y, heading, speed, piece, lap, finish time, steering, boost, in the air, blink, stars */
export type Snap = [string, number, number, number, number, number, number, number, number, number, number, number, number, number];

/** the start: who drives which kart, who drives the computers, how many laps; `rid` tells repeats apart */
export type StartMsg = { roster: RosterItem[]; host: string; laps: number; rid: string };

export type RoomHandlers = {
  members: (list: Member[]) => void;
  start: (m: StartMsg) => void;
  state: (cars: Snap[]) => void;
  again: () => void;
  status: (ok: boolean) => void;
};

export const newRoomCode = () => {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let k = 0; k < 7; k++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
};

export const openRoom = (code: string, me: Member, on: RoomHandlers) => {
  const ch = supabase.channel(`race:${code}`, { config: { broadcast: { self: false, ack: false }, presence: { key: me.id } } });
  let current = me;
  ch.on('presence', { event: 'sync' }, () => {
    const st = ch.presenceState() as Record<string, Member[]>;
    const list = Object.values(st).map(a => a[a.length - 1]).filter(Boolean).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    on.members(list);
  });
  ch.on('broadcast', { event: 'start' }, ({ payload }) => on.start(payload));
  ch.on('broadcast', { event: 'st' }, ({ payload }) => on.state(payload.c));
  ch.on('broadcast', { event: 'again' }, () => on.again());
  ch.subscribe(s => {
    if (s === 'SUBSCRIBED') { ch.track(current); on.status(true); }
    else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') on.status(false);
  });
  const send = (event: string, payload: any) => ch.send({ type: 'broadcast', event, payload });
  return {
    update: (m: Member) => { current = m; ch.track(m); },
    start: (m: StartMsg) => send('start', m),
    state: (c: Snap[]) => send('st', { c }),
    again: () => send('again', {}),
    leave: () => { ch.untrack(); supabase.removeChannel(ch); },
  };
};
export type Room = ReturnType<typeof openRoom>;

const r1 = (v: number) => Math.round(v * 10) / 10, r2 = (v: number) => Math.round(v * 100) / 100;
export const toSnap = (c: { id: string; x: number; z: number; y: number; h: number; speed: number; i: number; lap: number; finished: number; steerShown: number; boost: number; starBoost: number; air: boolean; blink: number; stars: number }): Snap =>
  [c.id, r1(c.x), r1(c.z), r1(c.y), r2(c.h), r1(c.speed), c.i, c.lap, r2(c.finished), r1(c.steerShown), c.boost > 0 || c.starBoost > 0 ? 1 : 0, c.air ? 1 : 0, c.blink > 0 ? 1 : 0, c.stars];
