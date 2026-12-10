// Maakt dienstregeling.json uit de officiële landelijke OV-dienstregeling (GTFS, open data via gtfs.ovapi.nl).
// Gebruik: node tools/bouw-dienstregeling.mjs <pad-naar-gtfs-nl.zip> [aantal-dagen]
// Leest alleen wat nodig is (lijnen hieronder, haltes Vredesplein en Willemspoort).
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import fs from 'node:fs';

const ZIP = process.argv[2];
const DAGEN = Number(process.argv[3] || 60);
const LIJNEN = ['300', '301', '330', '532'];          // 300/301 tot 12-12-2026, daarna 532 (snel) en 330
const VERVOERDER = 'BRAVO:ARR';
const HALTES = {                                      // haltecodes (stop_ifopt) uit de landelijke haltedatabase
  vredesplein: ['NL:Q:63300250', 'NL:Q:63300270', 'NL:Q:63309250'],
  willemspoort: ['NL:Q:63000310', 'NL:Q:63000320']
};

function regels(bestand, perRegel) {
  return new Promise((ok, fout) => {
    const p = spawn('unzip', ['-p', ZIP, bestand]);
    const rl = readline.createInterface({ input: p.stdout, crlfDelay: Infinity });
    let kop = null;
    rl.on('line', l => {
      const v = splits(l);
      if (!kop) { kop = Object.fromEntries(v.map((k, i) => [k, i])); return; }
      perRegel(v, kop);
    });
    rl.on('close', ok);
    p.on('error', fout);
  });
}
// CSV met mogelijke aanhalingstekens
function splits(l) {
  if (!l.includes('"')) return l.split(',');
  const uit = []; let cur = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) { if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { uit.push(cur); cur = ''; } else cur += c;
  }
  uit.push(cur); return uit;
}

const routes = {};
await regels('routes.txt', (v, k) => {
  if (v[k.agency_id] === VERVOERDER && LIJNEN.includes(v[k.route_short_name])) routes[v[k.route_id]] = v[k.route_short_name];
});
const stops = {};
await regels('stops.txt', (v, k) => {
  const code = v[k.stop_ifopt];
  for (const [naam, codes] of Object.entries(HALTES)) if (codes.includes(code)) stops[v[k.stop_id]] = naam;
});
const trips = {};
await regels('trips.txt', (v, k) => {
  const lijn = routes[v[k.route_id]];
  if (lijn) trips[v[k.trip_id]] = { lijn, dienst: v[k.service_id], rit: v[k.realtime_trip_id] || '' };
});
const halteTijden = {};
await regels('stop_times.txt', (v, k) => {
  const t = trips[v[k.trip_id]]; if (!t) return;
  const h = stops[v[k.stop_id]]; if (!h) return;
  (halteTijden[v[k.trip_id]] ||= []).push({
    h, seq: +v[k.stop_sequence], aan: v[k.arrival_time].slice(0, 5), af: v[k.departure_time].slice(0, 5),
    instap: v[k.pickup_type] !== '1', uitstap: v[k.drop_off_type] !== '1'
  });
});

// Dagen: vandaag t/m vandaag + DAGEN (Nederlandse datum)
const fmt = d => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' }).replaceAll('-', '');
const vanaf = fmt(new Date()), tot = fmt(new Date(Date.now() + DAGEN * 864e5));
const dienstDagen = {};
const nodigeDiensten = new Set(Object.values(trips).map(t => t.dienst));
await regels('calendar_dates.txt', (v, k) => {
  const d = v[k.date];
  if (v[k.exception_type] === '1' && nodigeDiensten.has(v[k.service_id]) && d >= vanaf && d <= tot) (dienstDagen[v[k.service_id]] ||= []).push(d);
});

const ritten = [];
for (const [id, lijst] of Object.entries(halteTijden)) {
  const t = trips[id]; if (!dienstDagen[t.dienst]) continue;
  lijst.sort((a, b) => a.seq - b.seq);
  const vr = lijst.find(x => x.h === 'vredesplein'), wp = lijst.find(x => x.h === 'willemspoort');
  if (!vr || !wp) continue;
  if (vr.seq < wp.seq && vr.instap && wp.uitstap) ritten.push(['heen', t.lijn, t.dienst, vr.af, wp.aan, t.rit]);
  if (wp.seq < vr.seq && wp.instap && vr.uitstap) ritten.push(['terug', t.lijn, t.dienst, wp.af, vr.aan, t.rit]);
}
// Dubbele ritten (zelfde lijn, tijd en dienst) één keer
const gezien = new Set();
const uniek = ritten.filter(r => { const s = r.slice(0, 5).join('|'); if (gezien.has(s)) return false; gezien.add(s); return true; })
  .sort((a, b) => (a[0] + a[3]).localeCompare(b[0] + b[3]));

const uit = {
  gemaakt: new Date().toISOString(),
  bron: 'Landelijke OV-dienstregeling (GTFS, gtfs.ovapi.nl)',
  van: vanaf, tot,
  diensten: dienstDagen,
  velden: ['richting', 'lijn', 'dienst', 'vertrek', 'aankomst', 'rit'],
  ritten: uniek
};
fs.writeFileSync('dienstregeling.json', JSON.stringify(uit));
console.log(`dienstregeling.json: ${uniek.length} ritten, ${Object.keys(dienstDagen).length} diensten, ${vanaf}–${tot}`);
