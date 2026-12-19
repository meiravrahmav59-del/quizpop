import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
const require = createRequire(import.meta.url);
const { io } = require('../client/node_modules/socket.io-client');
const PORT = 3198;
const SERVER = `http://localhost:${PORT}`;
const ROOMS = 6;
const PLAYERS_PER_ROOM = 8;
const QUESTIONS = 4;

function makeClient(name) {
  const socket = io(SERVER, { transports: ['websocket'], forceNew: true });
  const buf = [];
  socket.onAny((ev, data) => buf.push({ ev, data }));
  const waitFor = async (ev, ms = 10000) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      const i = buf.findIndex(e => e.ev === ev && !e._used);
      if (i !== -1) { buf[i]._used = true; return buf[i].data; }
      await wait(20);
    }
    throw new Error(`${name} timeout waiting ${ev} (have: ${buf.map(e=>e.ev).slice(-12).join(',')})`);
  };
  const waitConnect = async () => { if (socket.connected) return; const start=Date.now(); while(!socket.connected && Date.now()-start<5000) await wait(20); if(!socket.connected) throw new Error(name+' not connected'); };
  return { socket, buf, waitFor, waitConnect, name };
}

async function runRoom(roomIndex) {
  const host = makeClient(`h${roomIndex}`);
  await host.waitConnect();
  const quiz = Array.from({length: QUESTIONS}).map((_,i)=>({
    text:`Q${i+1}`, timeLimit: 8, points:1000,
    options:[{text:'A',correct:i%4===0},{text:'B',correct:i%4===1},{text:'C',correct:i%4===2},{text:'D',correct:i%4===3}]
  }));
  host.socket.emit('host_create', { quiz, title:`Load ${roomIndex}`, options: { randomize:false, lateJoin:true, mode:'classic' } });
  const created = await host.waitFor('host_created');
  const pin = created.pin;

  const players = [];
  for (let i=0;i<PLAYERS_PER_ROOM;i++) {
    const p = makeClient(`p${roomIndex}-${i}`);
    await p.waitConnect();
    p.socket.emit('player_join', { pin, name: `P${roomIndex}-${i}` });
    await p.waitFor('player_joined');
    players.push(p);
  }

  const t0 = Date.now();
  host.socket.emit('host_start');
  await host.waitFor('question_show');
  for (let qi=0; qi<QUESTIONS; qi++) {
    await Promise.all(players.map(p => p.waitFor('question_show_player')));
    await Promise.all(players.map((p, idx) => new Promise((resolve) => {
      setTimeout(() => { p.socket.emit('player_answer', { choice: (idx + qi) % 4 }); resolve(); }, Math.floor(Math.random()*100));
    })));
    const reveal = await host.waitFor('question_reveal');
    const qn = qi + 1;
    const ack = await new Promise(resolve => host.socket.emit('host_next', { phaseId: reveal.phaseId, actionId: `load-${roomIndex}-q${qn}` }, resolve));
    if (!ack?.ok) throw new Error(`host_next failed at Q${qn}: ${JSON.stringify(ack)}`);
    const isLast = qi >= QUESTIONS-1;
    const showBoard = qn % 3 === 0 || isLast;
    if (showBoard) {
      const board = await host.waitFor('leaderboard_show');
      const boardAck = await new Promise(resolve => host.socket.emit('host_next', { phaseId: board.phaseId, actionId: `load-${roomIndex}-board${qn}` }, resolve));
      if (!boardAck?.ok) throw new Error(`board advance failed at Q${qn}: ${JSON.stringify(boardAck)}`);
    }
    if (isLast) await host.waitFor('podium_show');
    else await host.waitFor('question_show');
  }
  const dt = Date.now() - t0;
  players.forEach(p=>p.socket.close());
  host.socket.close();
  return { pin, dt, players: players.length };
}

async function main() {
  const server = spawn(process.execPath, ['server/index.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore','pipe','pipe'] });
  let out=''; server.stdout.on('data',d=>out+=d.toString()); server.stderr.on('data',d=>out+=d.toString());
  try {
    for (let i=0;i<30;i++){ try{const r=await fetch(SERVER); if(r.ok) break;}catch{} await wait(200); }
    const t0 = Date.now();
    const results = [];
    const batchSize = 3;
    for (let i=0;i<ROOMS;i+=batchSize) {
      const batch = [];
      for (let j=i; j<Math.min(ROOMS, i+batchSize); j++) batch.push(runRoom(j));
      results.push(...await Promise.all(batch));
    }
    const totalMs = Date.now() - t0;
    const totalPlayers = results.reduce((s,r)=>s+r.players,0);
    const avgRoom = Math.round(results.reduce((s,r)=>s+r.dt,0)/results.length);
    console.log('LOAD PASS', JSON.stringify({ rooms: results.length, playersPerRoom: PLAYERS_PER_ROOM, totalPlayers, totalMs, avgRoomMs: avgRoom }));
    server.kill(); process.exit(0);
  } catch (err) {
    console.error('LOAD FAIL', err.message);
    console.error(out.slice(-1000));
    try{server.kill();}catch{} process.exit(1);
  }
}
main();
