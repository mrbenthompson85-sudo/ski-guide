/* Plan my day: the screen. PdsPlan.mount(element, options) returns {render, destroy, plan}. See README.md. Needs plan-engine.js. */
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var SHAPE = { green: '<circle cx="8" cy="8" r="7"/>', blue: '<rect x="1.500" y="1.500" width="13" height="13"/>', red: '<path d="M8 1 15.500 14.500H.5z"/>', black: '<path d="M8 .5 15.500 8 8 15.500.5 8z"/>', ungraded: '<circle cx="8" cy="8" r="6"/>' };
  function grade(c) { c = SHAPE[c] ? c : 'ungraded'; return '<svg class="pp-g" viewBox="0 0 16 16" aria-hidden="true" style="fill:var(--' + (c === 'ungraded' ? 'none' : c) + ')">' + SHAPE[c] + '</svg>'; }
  function pad(n) { return ('0' + n).slice(-2); }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function hm(t) { return Math.floor(t / 60) + ':' + pad(t % 60); }
  function longDay(s) { return new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); }
  function count(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  function mount(el, o) {
    var eng = o.engine || PdsPlanEngine(o.data), now = o.now || function () { return new Date(); };
    var lastPlan = null, stop = null, avoid = {}, gone = false, view = 'form', openMore = false;
    var cal = o.data ? o.data.calendar : [], first = cal.length ? cal[0].start : '', final = cal.length ? cal[cal.length - 1].end : '';
    function today() { return iso(now()); }
    function tomorrow() { var d = now(); d.setDate(d.getDate() + 1); return iso(d); }
    function mins() { var d = now(); return d.getHours() * 60 + d.getMinutes(); }
    var late = mins() > 810;                                /* after 13:30 there is little of today left to plan */
    var set = Object.assign({ start: 'avoriaz', level: 'intermediate', speed: 'normal', from: 555, to: 975, prefer: 'new', lunch: 45, noDrags: false }, o.settings || {});
    var day = late ? 'tomorrow' : 'today', date = null;
    function theDate() { return day === 'today' ? today() : day === 'tomorrow' ? tomorrow() : date || tomorrow(); }
    function progress() { return (o.getProgress && o.getProgress()) || {}; }
    function tracked() { return Object.keys(progress()).length > 0; }

    function radios(name, list, val, n) {
      return '<div class="pp-opts" style="--n:' + n + '">' + list.map(function (x) { return '<label><input type="radio" name="pp-' + name + '" value="' + x[0] + '"' + (String(x[0]) === String(val) ? ' checked' : '') + '>' + esc(x[1]) + '</label>'; }).join('') + '</div>';
    }
    function times(from, to, val) { var h = ''; for (var t = from; t <= to; t += 15) h += '<option value="' + t + '"' + (t === val ? ' selected' : '') + '>' + hm(t) + '</option>'; return h; }
    function earliest() { return day === 'today' ? Math.max(525, Math.ceil(mins() / 15) * 15) : 525; }
    function dayHint() {
      var d = theDate(), t = eng.dayType(d), s = t.key.split('_')[0];
      return longDay(d) + '. ' + (!t.known ? 'Outside the 2026/27 season dates, so queues are guessed as a quiet week.' : s === 'peak' ? 'Peak week, so expect queues.' : s === 'holiday' ? 'School holidays, so expect some queues.' : 'Usually a quieter week.');
    }
    function form(focus) {
      view = 'form'; fixTimes();
      el.innerHTML = '<h2 tabindex="-1">Plan my day</h2><p class="pp-s">One route there and back, ' + (tracked() ? 'favouring pistes you haven’t skied' : 'with as much variety as your day allows') + ' and avoiding the lifts most likely to be busy.</p>' +
        '<form novalidate><fieldset><label class="pp-l" for="pp-start">Start and finish</label><select id="pp-start" name="start">' + eng.starts.slice().sort(function (a, b) { return a.label.localeCompare(b.label, 'fr'); }).map(function (s) { return '<option value="' + s.id + '"' + (s.id === set.start ? ' selected' : '') + '>' + esc(s.label) + '</option>'; }).join('') + '</select></fieldset>' +
        '<fieldset><legend>Level</legend>' + radios('level', Object.keys(eng.levels).map(function (k) { return [k, eng.levels[k].label]; }), set.level, 2) + '<p class="pp-hint" id="pp-lh">' + esc(eng.levels[set.level].limit) + '. Go by the least confident skier in your group.</p></fieldset>' +
        '<fieldset><legend>Group speed</legend>' + radios('speed', Object.keys(eng.speeds).map(function (k) { return [k, eng.speeds[k].label]; }), set.speed, 3) + '<p class="pp-hint" id="pp-sh">' + esc(eng.speeds[set.speed].hint) + '</p></fieldset>' +
        '<fieldset><legend>Day</legend>' + radios('day', [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['date', 'Other']], day, 3) + '<div id="pp-dw"' + (day === 'date' ? '' : ' hidden') + ' style="margin-top:8px"><input type="date" id="pp-date" aria-label="Date" min="' + today() + '" max="' + final + '" value="' + theDate() + '"></div><p class="pp-hint" id="pp-dh">' + esc(dayHint()) + '</p></fieldset>' +
        '<fieldset><div class="pp-two"><div><label class="pp-l" for="pp-from">Start at</label><select id="pp-from">' + times(Math.min(earliest(), 900), 900, set.from) + '</select></div><div><label class="pp-l" for="pp-to">Back by</label><select id="pp-to">' + times(Math.min(set.from + 90, 1005), 1005, set.to) + '</select></div></div></fieldset>' +
        '<fieldset><legend>What matters most</legend>' + radios('prefer', [['new', tracked() ? 'New pistes' : 'Variety'], ['quiet', 'Quiet lifts'], ['views', 'Views']], set.prefer, 3) + '</fieldset>' +
        '<details' + (openMore ? ' open' : '') + '><summary>Lunch and lifts</summary><fieldset style="margin-top:4px"><legend>Lunch stop</legend>' + radios('lunch', [[0, 'None'], [45, '45 min'], [60, '1 hour']], set.lunch, 3) + '</fieldset><label class="pp-check"><input type="checkbox" id="pp-drags"' + (set.noDrags ? ' checked' : '') + '>Avoid drag lifts and T-bars</label></details>' +
        '<div class="pp-foot"><button class="pp-go" type="submit">Plan my day</button><p class="pp-s">Times and queues are estimates</p></div></form>';
      if (focus) el.querySelector('h2').focus();
    }
    function fixTimes() {
      if (day === 'today' && mins() > 900) day = 'tomorrow';
      set.from = Math.min(900, Math.max(set.from, earliest())); if (set.to < set.from + 90) set.to = Math.min(1005, Math.max(set.to, set.from + 90));
    }
    function read(e) {
      if (view !== 'form') return;
      var t = e.target, v = t.value, k = (t.name || '').replace('pp-', '');
      if (t.id === 'pp-start') set.start = v; else if (t.id === 'pp-from') set.from = +v; else if (t.id === 'pp-to') set.to = +v;
      else if (t.id === 'pp-drags') set.noDrags = t.checked; else if (t.id === 'pp-date') date = v || null;
      else if (k === 'day') { day = v; if (v === 'date' && !date) date = tomorrow(); } else if (k === 'lunch') set.lunch = +v; else if (k === 'level' || k === 'speed' || k === 'prefer') set[k] = v; else return;
      avoid = {}; if (o.onSettings) o.onSettings(Object.assign({}, set));
      if (k === 'speed') el.querySelector('#pp-sh').textContent = eng.speeds[v].hint;
      if (k === 'level') el.querySelector('#pp-lh').textContent = eng.levels[v].limit + '. Go by the least confident skier in your group.';
      if (k === 'day' || t.id === 'pp-date' || t.id === 'pp-from') {
        fixTimes();
        el.querySelector('#pp-dw').hidden = day !== 'date'; el.querySelector('#pp-date').value = theDate(); el.querySelector('#pp-dh').textContent = dayHint();
        var a = el.querySelector('#pp-from'), b = el.querySelector('#pp-to'); a.innerHTML = times(Math.min(earliest(), 900), 900, set.from); b.innerHTML = times(Math.min(set.from + 90, 1005), 1005, set.to);
      }
    }
    function ask(extra) { return Object.assign({}, set, { date: theDate(), progress: progress(), avoid: avoid, places: o.places }, extra); }
    function work() {
      if (stop) stop(); view = 'work';
      el.innerHTML = '<h2 tabindex="-1">Planning your day</h2><p role="status">Checking lifts, queues and the way home.</p><div class="pp-bar"><i></i></div><button type="button" data-do="form">Cancel</button>';
      el.querySelector('h2').focus(); var bar = el.querySelector('.pp-bar i');
      stop = eng.planAsync(ask(), function (p) { bar.style.width = Math.round(p * 100) + '%'; }, function (r) { stop = null; if (gone) return; if (r.ok) show(r); else none(r); });
    }
    function name(s) { return s.name ? esc(s.name) : 'Unnamed ' + (s.colour === 'ungraded' ? 'run' : s.colour + ' run'); }
    function chip(n) { var l = n && eng.busyLevels[n - 1]; return l ? '<span class="pp-lv" style="background:' + l.colour + ';color:' + l.text_colour + '">' + n + ' ' + l.label + '</span>' : '<span class="pp-lv none">No queue data</span>'; }
    function show(r) {
      lastPlan = r; view = 'plan'; var has = tracked(), n = r.new_piste_ids.length, tb = r.turn_back, li = '', open = false, small = 0, listed = 0, areas = {};
      function shut() { if (open) { if (small && listed) li += '<li><small>and ' + count(small, 'short link', 'short links') + '</small></li>'; li += '</ul></li>'; open = false; small = listed = 0; } }
      r.steps.forEach(function (s, i) {
        if (s.kind === 'lift' && s.resort) areas[s.resort] = 1;
        if (s.kind === 'lift') { shut(); li += '<li><button type="button" class="pp-lift" data-step="' + i + '"><span class="pp-t">' + s.arrive + '</span><span><b>' + esc(s.name || 'Unnamed ' + s.lift_type) + '</b><small>' + esc(s.lift_type[0].toUpperCase() + s.lift_type.slice(1)) + (s.direction === 'down' ? ', ride down' : '') + '</small></span>' + chip(s.busy) + '</button><ul>'; open = true; return; }
        if (s.kind === 'break') { shut(); var e = s.places || []; li += '<li class="pp-lunch"><b>' + s.arrive + ' Lunch, ' + s.minutes + ' min</b><br><small>' + (e.length ? 'On or near your route: ' + e.map(function (x) { return esc(x.name) + (x.opening ? ' (' + esc(x.opening) + ')' : ''); }).join('; ') + '. Check it is open.' : 'Stop where you like around here.') + '</small></li>'; return; }
        if (!open) { li += '<li><ul>'; open = true; }
        if (s.kind === 'piste') { var fresh = s.new_piste_ids.length > 0; if (s.length_m < 200 && !fresh && !s.grade_note) { small++; return; } listed++; li += '<li>' + grade(s.colour) + '<span>' + name(s) + '<span class="pp-sr">, ' + s.colour + '</span> <small>' + (s.length_m / 1000).toFixed(1) + ' km</small>' + (s.grade_note ? '<br><small>' + esc(s.grade_note) + '</small>' : '') + '</span>' + (fresh && has ? '<span class="pp-new">New</span>' : '') + '</li>'; }
        else if (s.kind === 'walk') li += '<li><span>' + esc(s.name) + ' <small>' + s.minutes + ' min</small></span></li>'; else small++;
      });
      shut();
      var warn = []; if (r.busy_lifts.length) warn.push('Likely queues on this route: ' + r.busy_lifts.slice(0, 3).map(function (b) { return esc(b.name) + ' at ' + b.at; }).join(', ') + '.');
      if (r.drag_lifts) warn.push(count(r.drag_lifts, 'ride is', 'rides are') + ' on drag lifts or T-bars.'); if (r.ungraded) warn.push('Part of this route has no grade in the map data.');
      if (Object.keys(areas).length > 1) warn.push('It crosses into other resorts, so check that your lift pass covers them.');
      if (r.level === 'expert') warn.push('Marked pistes only. No off piste is included.'); if (r.level === 'beginner') warn.push('Pistes whose grade is disputed are left out.');
      el.innerHTML = '<button type="button" class="pp-back" data-do="form">Change plan</button><h2 tabindex="-1">' + esc(r.start_resort) + '</h2><p class="pp-s">' + esc(longDay(r.date)) + ', ' + esc(eng.levels[r.level].label.toLowerCase()) + ', ' + esc(eng.speeds[r.speed].label.toLowerCase()) + ' speed, starting ' + r.start_time + '</p>' +
        '<dl><div><dt>' + (has ? (n === 1 ? 'new piste' : 'new pistes') : (n === 1 ? 'piste' : 'pistes')) + '</dt><dd>' + n + '</dd></div><div><dt>km of skiing</dt><dd>' + r.km + '</dd></div><div><dt>back, estimated</dt><dd>' + r.finish_time + '</dd></div></dl>' +
        (tb ? '<div class="pp-turn"><b>Be at ' + esc(tb.lift || 'the last lift') + ' by ' + tb.latest + '</b><span>You need this lift to get home. The plan has you there at ' + tb.planned + '. ' + (tb.last_ride_seen ? 'This keeps 15 minutes before the last ride listed by the resort.' : 'Its closing time is a guess, so check it on the day.') + '</span></div>' : '<div class="pp-turn"><b>You can ski home from every lift on this route</b><span>No last lift to catch, but leave before the pistes close.</span></div>') +
        '<div class="pp-note"><p><b>Check what’s open first.</b> This plan can’t see closed lifts or pistes. Times and queues are estimates.</p>' + (warn.length ? '<p>' + warn.join(' ') + '</p>' : '') + '</div>' +
        '<div class="pp-acts">' + (o.onFly ? '<button type="button" class="pp-go" data-do="fly">Fly my day</button>' : '') + '<button type="button" data-do="again">Try another route</button><button type="button" data-do="whole">Whole route on map</button></div>' +
        '<h3>Your route</h3><p class="pp-s">' + count(r.lift_rides, 'lift ride', 'lift rides') + ', ' + r.descent_m.toLocaleString('en-GB') + ' m of descent. The number by each lift is its estimated queue, 1 to 5.</p><ol>' + li + '</ol><p class="pp-s">' + r.finish_time + ' Back at ' + esc(r.start_resort) + '</p>';
      el.querySelector('h2').focus(); if (el.scrollIntoView && el.parentNode) el.parentNode.scrollTop = 0; if (o.onShow) o.onShow(r);
    }
    function none(r) {
      view = 'none'; var label = eng.levels[set.level].label.toLowerCase();
      el.innerHTML = '<button type="button" class="pp-back" data-do="form">Change plan</button><h2 tabindex="-1">No good ' + label + ' route from ' + esc(r.start.label) + '</h2><p>The map shows no worthwhile way out and back at this level in the time you have' + (set.noDrags ? ' without drag lifts' : '') + '.</p><p id="pp-look" role="status">Looking for a better start nearby.</p><div id="pp-alts"></div>';
      el.querySelector('h2').focus(); var list = r.near.slice(0, 6), found = 0;
      (function next() {
        if (gone || view !== 'none') return; var c = list.shift(), look = el.querySelector('#pp-look');
        if (!c || found >= 2) { look.textContent = found ? 'These nearby starts work:' : 'Nothing close by works either. Try more time' + (set.noDrags ? ', allowing drag lifts' : '') + ' or another level.'; return; }
        stop = eng.planAsync(ask({ start: c.id }), null, function (x) { stop = null; if (view !== 'none') return; if (x.ok && x.km > 6) { found++; el.querySelector('#pp-alts').insertAdjacentHTML('beforeend', '<button type="button" class="pp-alt" data-start="' + c.id + '"><span><b>' + esc(c.label) + '</b>' + x.km + ' km, ' + count(x.lift_rides, 'lift ride', 'lift rides') + '</span><span>Plan this</span></button>'); } next(); });
      })();
    }
    function click(e) {
      var b = e.target.closest('button'); if (!b) return; var d = b.dataset;
      if (d.do === 'form') { if (stop) { stop(); stop = null; } form(true); if (o.onHide) o.onHide(); }
      else if (d.do === 'again') { lastPlan.new_piste_ids.forEach(function (p) { avoid[p] = 1; }); work(); }
      else if (d.do === 'fly' && o.onFly) o.onFly(lastPlan);
      else if (d.do === 'whole' && o.onShow) o.onShow(lastPlan);
      else if (d.start) { set.start = d.start; if (o.onSettings) o.onSettings(Object.assign({}, set)); work(); }
      else if (d.step && o.onStep) o.onStep(lastPlan.steps[+d.step], +d.step, lastPlan);
    }
    function submit(e) { e.preventDefault(); openMore = !!(el.querySelector('details') || {}).open; if (day === 'date') { var v = el.querySelector('#pp-date').value; if (v) date = v < today() ? today() : v; } work(); }
    el.classList.add('pds-plan'); el.addEventListener('change', read); el.addEventListener('click', click); el.addEventListener('submit', submit);
    if (o.route) show(o.route); else form();
    return { render: function () { if (lastPlan && view === 'plan') show(lastPlan); else form(); }, plan: function () { return lastPlan; }, settings: function () { return Object.assign({}, set); },
      destroy: function () { gone = true; if (stop) stop(); el.removeEventListener('change', read); el.removeEventListener('click', click); el.removeEventListener('submit', submit); el.innerHTML = ''; el.classList.remove('pds-plan'); } };
  }
  window.PdsPlan = { mount: mount };
})();
