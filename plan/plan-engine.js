/* Plan my day: route planner for the Portes du Soleil app. No screen code, no network, no storage.
   var planner = PdsPlanEngine(planData);
   var plan = planner.plan({start, level, date, from, to, prefer, lunch, noDrags, progress, avoid});   see README.md
   Every time and queue is an estimate. */
(function (root) {
  'use strict';
  var RANK = { green: 0, blue: 1, red: 2, black: 3, freeride: 9 };
  var PISTE = 0, LINK = 1, LIFT = 2, JOIN = 3, WALK = 4;
  /* Speeds (m/s by grade), pace factors and lift faff are the ones used for the 20 itineraries. All guesses. */
  var LEVELS = {
    beginner:     { cap: 1, speed: [4, 3.5, 2.5, 2], pace: 2.6, faff: 240, like: [1, 1, 1, 1], val: [1, 1, 0, 0], tiny: 0.25, label: 'Beginner', limit: 'Green and blue pistes only' },
    intermediate: { cap: 2, speed: [5, 6, 5, 3], pace: 1.7, faff: 150, like: [1, 1, 1.1, 1], val: [0.6, 1, 1, 0], tiny: 0.7, label: 'Intermediate', limit: 'Up to red' },
    advanced:     { cap: 2, speed: [6, 8, 7, 4.5], pace: 1.5, faff: 120, like: [1.4, 1.15, 0.85, 1], val: [0.35, 0.65, 1.2, 0], tiny: 0.8, label: 'Advanced', limit: 'Up to red, favouring reds' },
    expert:       { cap: 3, speed: [6, 9, 8, 5], pace: 1.5, faff: 120, like: [1.6, 1.3, 0.95, 0.75], val: [0.25, 0.45, 0.95, 1.6], tiny: 0.8, label: 'Expert', limit: 'Includes black' }
  };
  /* Guessed wait in minutes for busyness 1 to 5. 4 minutes where there is no estimate, as in the itineraries. */
  var WAIT = [4, 2, 4, 7, 13, 20];
  /* How fast the group moves, separate from ability. ski: share of normal skiing time. stop: minutes per lift for
     regrouping, photos and rests. Guesses. It never changes which grades are allowed or the time kept before last lifts. */
  var SPEEDS = {
    chill:  { ski: 1.4, stop: 4, label: 'Chill', hint: 'Plenty of stops and time to regroup' },
    normal: { ski: 1, stop: 1, label: 'Normal', hint: 'Steady, with short stops' },
    fast:   { ski: 0.8, stop: 0, label: 'Fast', hint: 'Few stops, straight back to the lift' }
  };
  var PREFER = {
    new:   { fresh: 1, busy: 0.12, views: 0.08 },
    quiet: { fresh: 0.75, busy: 0.6, views: 0.08 },
    views: { fresh: 0.75, busy: 0.12, views: 0.5 }
  };
  var MARGIN = 25;              /* the plan reaches every lift at least this many minutes before its last ride */
  var DEADLINE = 15;            /* and "be at X by" is this many minutes before it, so there is always some slack */
  var DONE = 0.7;               /* share of a piste that counts as skied, same rule as the tracker */

  function Heap() { this.k = []; this.v = []; }
  Heap.prototype.push = function (k, v) {
    var K = this.k, V = this.v, i = K.length; K.push(k); V.push(v);
    while (i) { var p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; }
    K[i] = k; V[i] = v;
  };
  Heap.prototype.pop = function () {
    var K = this.k, V = this.v, top = V[0]; this.top = K[0];
    var k = K.pop(), v = V.pop(), n = K.length;
    if (n) {
      var i = 0;
      for (;;) { var c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; }
      K[i] = k; V[i] = v;
    }
    return top;
  };

  function Engine(D) {
    var N = D.nodes.length, E = [], out = [], inn = [], i;
    for (i = 0; i < N; i++) { out.push([]); inn.push([]); }
    function add(e) { e.x = E.length; E.push(e); out[e.a].push(e); inn[e.b].push(e); }
    D.edges.forEach(function (e) {
      add({ a: e[0], b: e[1], k: e[2], r: e[3], m: e[4], g: e[5] || [], s: e[2] === WALK ? e[6] : 0, back: 0 });
      if (e[2] < 2 && e[6]) add({ a: e[1], b: e[0], k: e[2], r: e[3], m: e[4], g: e[5] || [], s: 0, back: 1 });
    });
    D.lifts.forEach(function (l, n) {
      add({ a: l.a, b: l.b, k: LIFT, r: n, m: l.m, g: [], back: 0 });
      if (l.down) add({ a: l.b, b: l.a, k: LIFT, r: n, m: l.m, g: [], back: 1 });
    });
    var segPistes = D.segments.map(function (s) { return s[3].filter(function (p) { return D.pistes[p]; }); });
    var pisteIds = Object.keys(D.pistes);

    function xy(n) { var p = D.nodes[n]; return [p[0] * 0.77, p[1] * 1.111]; }
    function dist(a, b) { a = xy(a); b = xy(b); return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])); }
    /* the chosen village lift, plus any other lift base next to it */
    function startNodes(s) {
      var o = {}; o[s.node] = 0;
      D.lifts.forEach(function (l) {
        var d = dist(l.a, s.node), h = Math.abs(D.nodes[l.a][2] - D.nodes[s.node][2]);
        if (d < 250 && h < 25 && l.a !== s.node) o[l.a] = Math.round(d / 60 * 10) / 10;
      });
      return o;
    }
    function dayType(date) {
      var d = new Date(date + 'T12:00:00'), w = d.getDay(), c = D.calendar.filter(function (x) { return date >= x.start && date <= x.end; })[0];
      return { key: (c ? c.season : 'quiet') + (w === 6 ? '_saturday' : w === 0 ? '_sunday' : '_weekday'), known: !!c, why: c ? c.why : null };
    }

    /* one plan, start to finish. Yields its progress (0 to 1) so a page can stay responsive. */
    function* search(o) {
      var start = D.starts.filter(function (s) { return s.id === o.start; })[0], lv = LEVELS[o.level], w = PREFER[o.prefer || 'new'], sp = SPEEDS[o.speed || 'normal'];
      if (!start || !lv || !w || !sp) throw new Error('Unknown start, level, preference or speed');
      var prog = o.progress || {}, avoid = o.avoid || {}, day = dayType(o.date), dt = D.day_types.indexOf(day.key);
      var T0 = o.from, T1 = o.to, lunch = o.lunch == null ? 45 : o.lunch;
      if (lunch && !(T0 < 720 && T1 - T0 > 240 && T1 >= 840)) lunch = 0;
      var home = startNodes(start);
      /* places to eat within 200 m of a point the route can pass, so they are reachable on skis and you can ski on */
      var eatAt = {};
      if (lunch) (o.places || []).forEach(function (p) {
        if (p.lat == null) return;
        for (var n = 0; n < N; n++) { var c = D.nodes[n], d = Math.sqrt(Math.pow((c[0] - p.lon * 1e5) * 0.77, 2) + Math.pow((c[1] - p.lat * 1e5) * 1.111, 2)); if (d < 200) (eatAt[n] = eatAt[n] || []).push({ p: p, d: d }); }
      });
      function tables(from, path) {
        var best = {}, look = function (n) { (eatAt[n] || []).forEach(function (x) { if (!best[x.p.name] || x.d < best[x.p.name].d) best[x.p.name] = x; }); };
        look(from); path.forEach(function (x) { look(E[x].b); });
        return Object.keys(best).map(function (k) { return best[k]; }).sort(function (a, b) { return (b.p.recommended ? 1 : 0) - (a.p.recommended ? 1 : 0) || a.d - b.d; }).slice(0, 3).map(function (x) { return x.p; });
      }

      function liftLevel(n, t) { var l = D.lifts[n]; if (!l.q) return 0; var c = l.q[dt].charAt(Math.max(0, Math.min(8, Math.floor(t / 60) - 8))); return c === '-' ? 0 : +c; }
      function usable(e) {
        if (e.k === PISTE) {
          var s = D.segments[e.r], c = s[2];
          if (c == null) { if (lv.cap < 2) return false; } else if (RANK[c] > lv.cap) return false;
          if (lv.cap < 2 && s[7]) return false;                      /* sources disagree on the grade */
          if (s[6] && lv.cap < 2) return false;                      /* mapped as ending higher than it starts */
        }
        if (e.k === LIFT) {
          var l = D.lifts[e.r];
          if (o.noDrags && /drag|T-bar|rope/.test(l.t)) return false;
        }
        return true;
      }
      var ok = new Uint8Array(E.length), mins = new Float64Array(E.length);
      E.forEach(function (e) {
        if (!usable(e)) return; ok[e.x] = 1;
        var sec;
        if (e.k === PISTE) { var c = D.segments[e.r][2]; sec = e.m / (e.back ? 1 : lv.speed[c == null ? 2 : RANK[c]]) * lv.pace * sp.ski; }
        else if (e.k === LINK) sec = e.m / 1.5 * lv.pace * sp.ski;
        else if (e.k === JOIN) sec = e.m;
        else if (e.k === WALK) sec = e.s + 300;
        else sec = D.lifts[e.r].sec + lv.faff + sp.stop * 60;        /* the queue is added by hour */
        mins[e.x] = sec / 60;
      });

      /* latest time you can be at each node and still get home, with a queue and a margin at every lift */
      var latest = new Float64Array(N).fill(-1), q = new Heap(), n;
      for (n in home) { latest[n] = T1 - home[n]; q.push(-latest[n], +n); }
      while (q.k.length) {
        var v = q.pop(); if (-q.top < latest[v]) continue;
        inn[v].forEach(function (e) {
          if (!ok[e.x]) return;
          var t = latest[v] - mins[e.x];
          if (e.k === LIFT) t = Math.min(t - Math.max(4, WAIT[liftLevel(e.r, t)]), D.lifts[e.r].c - MARGIN);
          if (t > latest[e.a]) { latest[e.a] = t; q.push(-t, e.a); }
        });
      }

      /* a real run is worth most; name stubs and nursery strips are worth very little */
      function size(m) { return m < 250 ? 0.08 : Math.min(1.2, 0.15 + m / 1200); }
      /* how much each piste segment is still worth */
      var worth = D.segments.map(function (s, n) {
        var best = 0, ps = segPistes[n];
        ps.forEach(function (p) { var x = D.pistes[p], c = x[1] == null ? 2 : Math.min(3, RANK[x[1]]);
          best = Math.max(best, (prog[p] === 'skied' ? 0 : avoid[p] ? 0.1 : prog[p] === 'partly' ? 0.8 : 1) * Math.min(1, size(x[3]) * 1.3) * Math.min(1, lv.val[c])); });
        return best;
      });
      var need = {}, value = {};
      pisteIds.forEach(function (p) {
        var x = D.pistes[p]; need[p] = Math.max(1, x[3] * DONE);
        var c = x[1] == null ? 2 : RANK[x[1]];
        value[p] = prog[p] === 'skied' ? 0 : (avoid[p] ? 0.12 : 1) * w.fresh * size(x[3]) * lv.val[Math.min(c, 3)];
      });
      function rating(p) { var x = D.pistes[p]; return x[4] == null ? 0 : (x[4] - 2.5) / 2.5; }

      /* ski and walk, no lifts, from one place: the way to every lift base that picks up the most new piste */
      var cost = new Float64Array(N), time = new Float64Array(N), via = new Int32Array(N), stamp = new Int32Array(N), round = 0;
      function ski(srcs, covered, t0) {
        round++; var h = new Heap(), ends = [];
        srcs.forEach(function (s) { cost[s[0]] = s[1]; time[s[0]] = t0 + s[1]; via[s[0]] = -1; stamp[s[0]] = round; h.push(s[1], s[0]); });
        while (h.k.length) {
          var u = h.pop(); if (h.top > cost[u]) continue;
          ends.push(u);
          var es = out[u];
          for (var j = 0; j < es.length; j++) {
            var e = es[j]; if (!ok[e.x] || e.k === LIFT) continue;
            var t = mins[e.x], c = t, nt = time[u] + t;
            if (nt > latest[e.b]) continue;
            if (e.k === PISTE) {
              var s = D.segments[e.r], r = s[2] == null ? 2 : RANK[s[2]], f = covered[e.r + ':' + e.x] ? 1.3 : 1 - 0.8 * worth[e.r];
              c = t * f * lv.like[r] * (s[1] ? 1 : 1.2) * (e.back ? 5 : 1);
            } else if (e.k === JOIN) c = t * 2.5 + 0.1;
            else if (e.k === WALK) c = t * 1.5;
            c += cost[u];
            if (stamp[e.b] !== round || c < cost[e.b]) { stamp[e.b] = round; cost[e.b] = c; time[e.b] = nt; via[e.b] = e.x; h.push(c, e.b); }
          }
        }
        return ends;
      }
      function trace(u) { var p = []; while (via[u] >= 0) { p.push(via[u]); u = E[via[u]].a; } return p.reverse(); }

      /* add a stretch of edges to a state and score it */
      function apply(st, path) {
        var cov = Object.create(st.cov), met = st.met, sc = st.score, copied = false, km = 0;
        for (var j = 0; j < path.length; j++) {
          var e = E[path[j]];
          if (e.k === WALK) sc -= 0.35;
          if (e.k !== PISTE) continue;
          var id = e.r + ':' + e.x; if (cov[id]) { sc -= e.m / 1000 * 0.05; continue; }
          cov[id] = 1; km += e.m;
          var ps = segPistes[e.r];
          for (var z = 0; z < ps.length; z++) {
            var p = ps[z], a = met[p] || 0, b = a + e.m;
            if (!copied) { met = Object.assign({}, met); copied = true; }
            met[p] = b;
            /* half the value comes with the distance, half when the piste is finished */
            sc += value[p] * 0.5 * (Math.min(b, need[p]) - Math.min(a, need[p])) / need[p];
            if (a < need[p] && b >= need[p]) sc += value[p] * 0.5 + w.views * rating(p);
          }
        }
        return { cov: cov, met: met, score: sc + km / 1000 * 0.03 };
      }

      /* search forward in time, keeping the best few part-days for every lift in each ten minutes */
      var STEP = 10, buckets = [], best = null, tried = 0;
      function put(s) {
        var b = Math.max(0, Math.floor((s.t - T0) / STEP)), B = buckets[b] || (buckets[b] = {}), L = B[s.at] || (B[s.at] = []);
        L.push(s); L.sort(function (x, y) { return y.score - x.score; }); if (L.length > 2) L.length = 2;
      }
      function finish(s) { if (!best || s.score > best.score) best = s; }
      function grow(st, srcs) {
        tried++;
        var ends = ski(srcs, st.cov, st.t), rides = [], fin = null, u, j;
        for (j = 0; j < ends.length; j++) {
          u = ends[j];
          if (home[u] != null && st.prev && time[u] + home[u] <= T1 && (!fin || cost[u] < fin.c)) fin = { u: u, c: cost[u], t: time[u] + home[u], path: trace(u) };
          for (var z = 0; z < out[u].length; z++) { var e = out[u][z]; if (e.k === LIFT && ok[e.x]) rides.push({ e: e, t: time[u], c: cost[u], path: trace(u) }); }
        }
        if (fin) { var f = apply(st, fin.path); finish({ score: f.score, met: f.met, cov: f.cov, t: fin.t, prev: st, path: fin.path, end: true }); }
        rides.forEach(function (r) {
          var l = D.lifts[r.e.r], t = Math.max(r.t, l.o), eat = 0;
          if (lunch && !st.ate && t >= 705) { eat = lunch; t += lunch; }
          var lev = liftLevel(r.e.r, t), wait = WAIT[lev], end = t + wait + mins[r.e.x];
          if (t > l.c - MARGIN || end > latest[r.e.b]) return;
          var a = apply(st, r.path), key = r.e.r + (r.e.back ? 'd' : ''), rode = st.rode[key] || 0;
          var s = a.score - (lev > 2 ? w.busy * (lev - 2) : 0) - rode * 0.25 - (r.e.back && !l.skiback ? 0.6 : 0) - (l.r < 60 && !r.e.back ? lv.tiny : 0) - Math.max(0, l.o - r.t) * 0.02;
          if (eat && o.places && tables(r.e.a, r.path).length) s += 0.6;
          var ro = Object.assign({}, st.rode); ro[key] = rode + 1;
          put({ t: end, at: r.e.x, node: r.e.b, score: s, met: a.met, cov: a.cov, rode: ro, ate: st.ate || !!eat, prev: st, path: r.path, lift: r.e, board: t, wait: wait, lev: lev, eat: eat, reach: r.t });
        });
      }
      var root = { t: T0, score: 0, met: {}, cov: Object.create(null), rode: {}, ate: false, prev: null };
      grow(root, Object.keys(home).map(function (k) { return [+k, home[k]]; }));
      for (var b = 0; b < (T1 - T0) / STEP + 2; b++) {
        var B = buckets[b]; if (!B) continue;
        var list = []; for (var k in B) list = list.concat(B[k]);
        list.sort(function (x, y) { return y.score - x.score; });
        /* the leaders overall, plus the leader at every other lift so far-off areas stay in play */
        var seen = {}; list = list.filter(function (s, n) { var first = !seen[s.at]; seen[s.at] = 1; return n < 45 || first && n < 110; });
        for (var g = 0; g < list.length; g++) { grow(list[g], [[list[g].node, 0]]); if (g % 8 === 7) yield b * STEP / (T1 - T0); }
        buckets[b] = null;
      }
      var r = best && describe(best);
      if (!r || r.km < 2) return { ok: false, reason: 'few', start: start, day: day, near: near(o.start) };
      return r;

      function describe(s) {
        var chain = []; for (var x = s; x.prev; x = x.prev) chain.unshift(x);
        var raw = [];
        function co(e) {
          var a = D.nodes[e.back && e.k < 2 ? e.b : e.a], b = D.nodes[e.back && e.k < 2 ? e.a : e.b], p = a, r = [a];
          for (var j = 0; j < e.g.length; j += 3) { p = [p[0] + e.g[j], p[1] + e.g[j + 1], p[2] + e.g[j + 2]]; r.push(p); }
          r.push(b); if (e.back && e.k < 2) r.reverse(); return r;
        }
        function push(st) { raw.push(st); }
        chain.forEach(function (c) {
          c.path.forEach(function (x) {
            var e = E[x], last = raw[raw.length - 1], kind = ['piste', 'link', '', 'join', 'walk'][e.k], sg = e.k === PISTE ? D.segments[e.r] : null, key = sg ? (sg[1] || '?') + sg[2] : kind;
            if (e.k === JOIN && last && last.kind !== 'lift' && last.kind !== 'break') { last.c = last.c.concat(co(e)); last.min += mins[x]; if (last.kind === 'join') last.m += e.m; return; }
            if (last && last.key === key && last.kind !== 'lift') { last.c = last.c.concat(co(e)); last.min += mins[x]; last.m += e.m; if (sg && last.sg.indexOf(e.r) < 0) last.sg.push(e.r); last.back = last.back || e.back; return; }
            push({ key: key, kind: kind, c: co(e), min: mins[x], m: e.m, sg: sg ? [e.r] : [], seg: sg, back: e.back, walk: e.k === WALK ? D.walks[e.r] : null });
          });
          if (c.lift) {
            if (c.eat) push({ places: o.places ? tables(c.lift.a, c.path) : [], kind: 'break', key: 'break', c: [D.nodes[c.lift.a]], min: c.eat, m: 0, sg: [] });
            var wait = c.board - c.eat - c.reach; 
            push({ kind: 'lift', key: 'lift' + c.lift.x, c: co(c.lift), min: c.wait + mins[c.lift.x], m: c.lift.m, sg: [], lift: c.lift, st: c, hold: wait > 0.5 ? wait : 0 });
          }
        });
        /* fold crumbs under 70 m into their neighbour so the list reads like the signs */
        var steps = [];
        raw.forEach(function (r) {
          var p = steps[steps.length - 1], soft = function (z) { return z && (z.kind === 'piste' || z.kind === 'link' || z.kind === 'join'); };
          if (soft(r) && r.m < 70 || r.kind === 'join') {
            if (soft(p)) { p.c = p.c.concat(r.c); p.min += r.min; if (p.kind === 'join') p.m += r.m; return; }
          }
          if (soft(p) && soft(r) && (p.m < 70 || p.kind === 'join')) { r.c = p.c.concat(r.c); r.min += p.min; steps.pop(); p = steps[steps.length - 1]; }
          if (p && p.key === r.key && r.kind === 'piste') { p.c = p.c.concat(r.c); p.min += r.min; p.m += r.m; r.sg.forEach(function (g) { if (p.sg.indexOf(g) < 0) p.sg.push(g); }); return; }
          steps.push(r);
        });
        steps = steps.filter(function (r) { return r.kind !== 'join' || r.m >= 40; });
        var t = T0, km = 0, down = 0, byGrade = {}, busy = [], drags = 0, rides = 0, first = {}, res = [], ungraded = 0;
        steps.forEach(function (r) {
          if (r.kind === 'lift') t = r.st.board;
          if (r.kind === 'break') { t = Math.max(t, raw.filter(function (z) { return z.st && z.st.eat; })[0].st.reach); }
          var cs = []; r.c.forEach(function (p) { var q = [p[0] / 1e5, p[1] / 1e5, p[2]], l = cs[cs.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) cs.push(q); });
          var x = { kind: r.kind === 'join' ? 'walk' : r.kind, name: null, at: Math.round(t), arrive: clock(t), minutes: Math.max(1, Math.round(r.min)), length_m: Math.round(r.m), coordinates: r.kind === 'break' ? undefined : cs };
          if (r.kind === 'lift') {
            var l = D.lifts[r.lift.r]; rides++;
            Object.assign(x, { name: l.n, lift_id: l.id, lift_type: l.t, resort: l.s, direction: r.lift.back && !l.skiback ? 'down' : 'up', rise_m: r.lift.back && !l.skiback ? -l.r : l.r, busy: r.st.lev || null, wait: r.st.wait, last_ride: l.c, last_ride_seen: !!l.cs });
            if (/drag|T-bar|rope/.test(l.t)) drags++;
            if (r.st.lev >= 4) busy.push({ name: l.n, at: clock(t), level: r.st.lev });
          } else if (r.kind === 'piste') {
            var ps = []; r.sg.forEach(function (g) { segPistes[g].forEach(function (p) { if (ps.indexOf(p) < 0) ps.push(p); }); });
            km += r.m; var g = r.seg[2] || 'ungraded'; byGrade[g] = (byGrade[g] || 0) + r.m; if (g === 'ungraded') ungraded++;
            var fresh = ps.filter(function (p) { return prog[p] !== 'skied' && !first[p] && (s.met[p] || 0) >= need[p]; }); fresh.forEach(function (p) { first[p] = 1; });
            var note = null; ps.forEach(function (p) { note = note || D.pistes[p][6]; });
            var d = Math.max(0, cs[0][2] - cs[cs.length - 1][2]); down += d;
            Object.assign(x, { name: r.seg[1], colour: g, segment_ids: r.sg.map(function (q) { return D.segments[q][0]; }), piste_ids: ps, resort: r.seg[5], descent_m: d, new_piste_ids: fresh, grade_note: note });
          } else if (r.kind === 'walk') x.name = 'On foot: ' + r.walk.replace(/^Walk /, ''); else if (r.kind === 'break') { x.name = 'Lunch'; x.places = r.places; x.near = [r.c[0][0] / 1e5, r.c[0][1] / 1e5]; } else x.name = r.kind === 'join' ? 'Short walk to the lift' : 'Connecting track';
          res.push(x); t += r.min;
        });
        /* the last lift on the route whose base has no way home on skis: miss it and you are stuck */
        var turn = null;
        res.forEach(function (y, j) {
          if (y.kind !== 'lift' || skiHome(steps[j].lift.a)) return;
          turn = { lift: y.name, lift_id: y.lift_id, planned: y.arrive, latest: clock(Math.floor((y.last_ride - DEADLINE) / 5) * 5), last_ride_seen: y.last_ride_seen };
        });
        var fresh = Object.keys(first), part = Object.keys(s.met).filter(function (p) { return !first[p] && prog[p] !== 'skied' && s.met[p] >= 0.15 * D.pistes[p][3]; });
        return { ok: true, id: 'plan', title: 'Your day from ' + start.label, start_resort: start.label, level: o.level, speed: o.speed || 'normal', basis: 'estimated', date: o.date, day: day,
          start_time: clock(T0), finish_time: clock(s.t), total_minutes: Math.round(s.t - T0), km: Math.round(km / 100) / 10, km_by_colour: byGrade, descent_m: Math.round(down / 10) * 10,
          lift_rides: rides, drag_lifts: drags, ungraded: ungraded, lunch_included: res.some(function (r) { return r.kind === 'break'; }), new_piste_ids: fresh, partly_piste_ids: part, busy_lifts: busy, turn_back: turn,
          far: Math.max.apply(null, res.filter(function (r) { return r.coordinates; }).map(function (r) { var c = r.coordinates[0], h = D.nodes[start.node]; return Math.round(Math.sqrt(Math.pow((c[0] * 1e5 - h[0]) * 0.77, 2) + Math.pow((c[1] * 1e5 - h[1]) * 1.111, 2)) / 100) / 10; })),
          steps: res, tried: tried, score: s.score };
      }
      function skiHome(a) {
        if (home[a] != null) return true;
        var seen = {}, st = [a]; seen[a] = 1;
        while (st.length) { var u = st.pop(); for (var j = 0; j < out[u].length; j++) { var e = out[u][j]; if (!ok[e.x] || e.k === LIFT || seen[e.b]) continue; if (home[e.b] != null) return true; seen[e.b] = 1; st.push(e.b); } }
        return false;
      }
    }
    function plan(o) { var g = search(o), x; do x = g.next(); while (!x.done); return x.value; }
    /* same answer, worked out in short bursts. Calls done(plan) once; call the returned function to cancel. */
    function planAsync(o, progress, done) {
      var g = search(o), stop = false;
      (function burst() {
        if (stop) return; var t = Date.now(), x;
        do x = g.next(); while (!x.done && Date.now() - t < 24);
        if (x.done) done(x.value); else { if (progress) progress(Math.min(1, x.value)); setTimeout(burst, 0); }
      })();
      return function () { stop = true; };
    }
    /* starts near this one, closest first */
    function near(id) {
      var a = D.starts.filter(function (s) { return s.id === id; })[0];
      return D.starts.filter(function (s) { return s.id !== id; }).map(function (s) { return { id: s.id, label: s.label, d: dist(s.node, a.node) }; }).sort(function (x, y) { return x.d - y.d; });
    }
    return { plan: plan, planAsync: planAsync, near: near, starts: D.starts, levels: LEVELS, speeds: SPEEDS, pistes: D.pistes, dayType: dayType, attribution: D.attribution, busyLevels: D.levels };
  }
  function clock(t) { t = Math.round(t / 5) * 5; return Math.floor(t / 60) + ':' + ('0' + t % 60).slice(-2); }
  Engine.clock = clock;
  root.PdsPlanEngine = Engine;
  if (typeof module === 'object' && module.exports) module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
