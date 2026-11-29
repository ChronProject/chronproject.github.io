(function () {
  // Same clock as MediaWiki:AutoDate.js and the RundeanCalendar gadget on the wiki.
  var SWITCH_REAL = 1794746640000;   // 15 Nov 2026 12:44:00 UTC
  var SWITCH_CHRON = 1025570280873;  // 2 Mithalbruni 2002 00:38:00.873 CUT
  var RATE = 365 / 1900;             // one Chron year takes 1900 real days

  var WIKI = 'https://weltenzyklopadie.miraheze.org/wiki/';
  var MONTHS = ['Mithalvan', 'Sithvan', 'Ungertre', 'Mithaltre', 'Sithtre', 'Ungerbruni',
    'Mithalbruni', 'Sithbruni', 'Ungergull', 'Mithalgull', 'Sithgull', 'Ungervan'];
  var REAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Protadag', 'Deftdag', 'Tritosdag', 'Tetardag', 'Pempdag', 'Ektosdag', 'Iliosdag'];
  var REAL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  var dateLine = document.getElementById('clock-date');
  var timeLine = document.getElementById('clock-time');
  var table = document.getElementById('month');
  var shown = null;
  var today = '';

  function chronNow() {
    return new Date(SWITCH_CHRON + (Date.now() - SWITCH_REAL) * RATE);
  }

  function weekday(d) {
    return (d.getUTCDay() + 6) % 7;
  }

  function pad(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function el(tag, attrs, kids) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (kid) {
      node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    });
    return node;
  }

  function wikiLink(title, label, hover) {
    var attrs = { href: WIKI + encodeURIComponent(title.replace(/ /g, '_')) };
    if (hover) attrs.title = hover;
    return el('a', attrs, [label]);
  }

  function step(year, month, by) {
    var d = new Date(Date.UTC(year, month + by, 1));
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
  }

  function drawMonth(year, month) {
    var now = chronNow();
    var first = new Date(Date.UTC(year, month, 1));
    var length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    var prev = step(year, month, -1);
    var next = step(year, month, 1);
    shown = { year: year, month: month };
    table.textContent = '';

    var back = el('a', { href: '#' }, ['« ' + MONTHS[prev.month]]);
    back.addEventListener('click', function (e) { e.preventDefault(); drawMonth(prev.year, prev.month); });
    var forward = el('a', { href: '#' }, [MONTHS[next.month] + ' »']);
    forward.addEventListener('click', function (e) { e.preventDefault(); drawMonth(next.year, next.month); });

    table.appendChild(el('tr', { class: 'nav' }, [
      el('th', { colspan: '2', class: 'prev' }, [back]),
      el('th', { colspan: '3' }, [
        wikiLink(MONTHS[month], MONTHS[month], REAL_MONTHS[month]), ' ',
        wikiLink(String(year), String(year))
      ]),
      el('th', { colspan: '2', class: 'next' }, [forward])
    ]));

    table.appendChild(el('tr', { class: 'days' }, DAYS.map(function (name, i) {
      return el('th', { title: REAL_DAYS[i] }, [name]);
    })));

    var row = el('tr');
    for (var i = 0; i < weekday(first); i++) row.appendChild(el('td', { class: 'blank' }));
    for (var day = 1; day <= length; day++) {
      var isToday = year === now.getUTCFullYear() && month === now.getUTCMonth() && day === now.getUTCDate();
      row.appendChild(el('td', isToday ? { class: 'today' } : {}, [wikiLink(day + ' ' + MONTHS[month], String(day))]));
      if (row.children.length === 7) {
        table.appendChild(row);
        row = el('tr');
      }
    }
    if (row.children.length) {
      while (row.children.length < 7) row.appendChild(el('td', { class: 'blank' }));
      table.appendChild(row);
    }
  }

  function tick() {
    var d = chronNow();
    var day = weekday(d);
    var date = d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
    if (date !== today) {
      today = date;
      dateLine.textContent = '';
      dateLine.appendChild(el('span', { title: REAL_DAYS[day] }, [DAYS[day]]));
      dateLine.appendChild(document.createTextNode(', '));
      dateLine.appendChild(wikiLink(d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()], d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]));
      dateLine.appendChild(document.createTextNode(' '));
      dateLine.appendChild(wikiLink(String(d.getUTCFullYear()), String(d.getUTCFullYear())));
      if (shown) drawMonth(shown.year, shown.month);
      else drawMonth(d.getUTCFullYear(), d.getUTCMonth());
    }
    timeLine.textContent = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + ' CUT';
  }

  document.getElementById('this-month').addEventListener('click', function (e) {
    var d = chronNow();
    e.preventDefault();
    drawMonth(d.getUTCFullYear(), d.getUTCMonth());
  });

  tick();
  setInterval(tick, 250);
})();
