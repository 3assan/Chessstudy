// Stockfish (GPL-3.0) running in a Web Worker over the UCI protocol.
// One search at a time; a new request stops the running one first.

export function parseInfo(line, fen) {
  if (!line.startsWith('info ') || line.includes(' currmove ') || !line.includes(' pv ')) return null;
  if (line.includes(' lowerbound') || line.includes(' upperbound')) return null;
  const t = line.split(' ');
  const info = { depth: 0, multipv: 1, pv: [] };
  for (let i = 1; i < t.length; i++) {
    const k = t[i];
    if (k === 'depth') info.depth = +t[++i];
    else if (k === 'multipv') info.multipv = +t[++i];
    else if (k === 'nodes') info.nodes = +t[++i];
    else if (k === 'nps') info.nps = +t[++i];
    else if (k === 'score') { const kind = t[++i]; const v = +t[++i]; if (kind === 'cp') info.cp = v; else info.mate = v; }
    else if (k === 'pv') { info.pv = t.slice(i + 1); break; }
  }
  // UCI scores are from the side to move; store them from White's point of view.
  if (/ b /.test(fen)) { if (info.cp !== undefined) info.cp = -info.cp; if (info.mate !== undefined) info.mate = -info.mate; }
  return info;
}

export class Engine {
  constructor(url) {
    this.url = url;
    this.worker = null;
    this.cur = null;
    this.pending = null;
    this.busy = false;
    this.readyPromise = null;
    this.name = 'Stockfish';
  }
  init() {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = new Promise((resolve, reject) => {
      try { this.worker = new Worker(this.url); } catch (e) { reject(e); return; }
      const timer = setTimeout(() => reject(new Error('Engine did not start')), 30000);
      this.worker.onerror = (e) => { clearTimeout(timer); reject(e.message ? new Error(e.message) : new Error('Engine failed to load')); };
      this.worker.onmessage = (e) => {
        const line = String(e.data);
        if (line.startsWith('id name ')) this.name = line.slice(8);
        if (line === 'uciok') { this.send('setoption name UCI_ShowWDL value false'); this.send('isready'); }
        else if (line === 'readyok' && !this.started) { this.started = true; clearTimeout(timer); resolve(); }
        else this.onLine(line);
      };
      this.send('uci');
    });
    return this.readyPromise;
  }
  send(cmd) { this.worker && this.worker.postMessage(cmd); }
  onLine(line) {
    const job = this.cur;
    if (!job) return;
    if (line.startsWith('info ')) {
      const info = parseInfo(line, job.fen);
      if (info && !job.cancelled) { job.last[info.multipv] = info; job.onInfo && job.onInfo(info); }
    } else if (line.startsWith('bestmove')) {
      this.cur = null;
      this.busy = false;
      job.resolve({ best: line.split(' ')[1], lines: job.last, cancelled: job.cancelled });
      this.kick();
    }
  }
  /** Start a search. opts: { multipv, depth, movetime, infinite }. Returns a promise of the final result. */
  search(fen, opts = {}, onInfo) {
    if (this.pending) this.pending.resolve({ cancelled: true, lines: {} });
    const job = { fen, opts, onInfo, last: {}, cancelled: false };
    const p = new Promise((r) => (job.resolve = r));
    this.pending = job;
    this.kick();
    return p;
  }
  kick() {
    if (this.busy) { if (this.cur && this.pending && !this.cur.cancelled) { this.cur.cancelled = true; this.send('stop'); } return; }
    const job = this.pending;
    if (!job) return;
    this.pending = null;
    this.cur = job;
    this.busy = true;
    const o = job.opts;
    this.send(`setoption name MultiPV value ${o.multipv || 1}`);
    this.send('position fen ' + job.fen);
    this.send(o.infinite ? 'go infinite' : o.movetime ? `go movetime ${o.movetime}` : `go depth ${o.depth || 14}`);
  }
  stop() {
    if (this.pending) { this.pending.resolve({ cancelled: true, lines: {} }); this.pending = null; }
    if (this.cur) { this.cur.cancelled = true; this.send('stop'); }
  }
}
