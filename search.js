(function () {
  var API = 'https://weltenzyklopadie.miraheze.org/w/api.php';
  var WIKI = 'https://weltenzyklopadie.miraheze.org/wiki/';
  var PER_PAGE = 20;

  var form = document.getElementById('search');
  var input = form.elements.search;
  var main = document.getElementById('main');
  var results = document.getElementById('results');
  var run = 0;

  function el(tag, attrs, kids) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (kid) {
      node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    });
    return node;
  }

  function pageUrl(title) {
    return WIKI + encodeURIComponent(title.replace(/ /g, '_')).replace(/%3A/g, ':').replace(/%2F/g, '/');
  }

  function fold(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function bolded(text, words) {
    if (!words.length) return [text];
    var re = new RegExp('(' + words.map(function (w) {
      return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('|') + ')', 'gi');
    return text.split(re).map(function (part, i) {
      return i % 2 ? el('b', {}, [part]) : part;
    });
  }

  function range(start, count, total) {
    return '(' + (start + 1) + '-' + (start + count) + ' of ' + total + ')';
  }

  function heading(title) {
    return el('p', { class: 'rhead' }, [el('b', {}, [title]), ' ', el('span', { class: 'count' })]);
  }

  function note(text) {
    return el('p', { class: 'note' }, [el('small', {}, [el('i', {}, [text])])]);
  }

  function searchLink(q, start, label) {
    var a = el('a', { href: '?q=' + encodeURIComponent(q) + (start ? '&start=' + start : '') }, [label]);
    a.addEventListener('click', function (e) {
      e.preventDefault();
      go(q, start);
    });
    return a;
  }

  function api(params) {
    params.format = 'json';
    params.formatversion = '2';
    params.origin = '*';
    return fetch(API + '?' + new URLSearchParams(params)).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function byIndex(a, b) {
    return a.index - b.index;
  }

  function siteMatches(q) {
    var words = fold(q).split(/\s+/).filter(Boolean);
    var seen = {};
    var found = [];
    document.querySelectorAll('#directory .category').forEach(function (cat) {
      var head = cat.querySelector('.head');
      var section = head ? head.textContent.trim() : '';
      cat.querySelectorAll('a').forEach(function (a) {
        var title = a.textContent.trim();
        var label = title === section ? title : section + ': ' + title;
        var text = fold(label);
        if (seen[a.href] || !words.every(function (w) { return text.indexOf(w) !== -1; })) return;
        seen[a.href] = true;
        found.push({ label: label, href: a.href });
      });
    });
    return found;
  }

  function showSite(q, words) {
    var found = siteMatches(q);
    var head = heading('Chron Directory');
    results.appendChild(head);
    if (!found.length) {
      results.appendChild(note('No matches in the Chron directory.'));
      return;
    }
    head.querySelector('.count').textContent = range(0, found.length, found.length);
    var list = el('ol', { class: 'tight' });
    found.forEach(function (m) {
      list.appendChild(el('li', {}, [el('b', {}, [el('a', { href: m.href }, bolded(m.label, words))])]));
    });
    results.appendChild(list);
  }

  function showCategories(q, words, box, mine) {
    api({
      action: 'query',
      list: 'search', srsearch: q, srnamespace: '14', srlimit: '5', srinfo: 'totalhits', srprop: '',
      generator: 'search', gsrsearch: q, gsrnamespace: '14', gsrlimit: '5',
      prop: 'categoryinfo'
    }).then(function (data) {
      if (mine !== run || !data.query || !data.query.pages) return;
      var pages = data.query.pages.sort(byIndex);
      var total = data.query.searchinfo.totalhits;
      var head = heading('Weltenzyklopädie Categories');
      head.querySelector('.count').textContent = range(0, pages.length, total);
      box.appendChild(head);
      var list = el('ol', { class: 'tight' });
      pages.forEach(function (p) {
        var li = el('li', {}, [el('b', {}, [el('a', { href: pageUrl(p.title) }, bolded(p.title.replace(/^Category:/, ''), words))])]);
        var size = p.categoryinfo ? p.categoryinfo.size : 0;
        if (size) li.appendChild(el('i', {}, ['  (' + size + (size === 1 ? ' entry)' : ' entries)')]));
        list.appendChild(li);
      });
      box.appendChild(list);
      if (total > pages.length) {
        box.appendChild(el('blockquote', {}, ['[ ', el('a', { href: WIKI + 'Special:Search?fulltext=1&ns14=1&search=' + encodeURIComponent(q) }, ['more...']), ' ]']));
      }
    }).catch(function () {});
  }

  function showArticles(q, words, start, mine) {
    var head = heading('Weltenzyklopädie Articles');
    var count = head.querySelector('.count');
    var body = el('div');
    count.textContent = '(searching...)';
    results.appendChild(head);
    results.appendChild(body);

    api({
      action: 'query',
      list: 'search', srsearch: q, srnamespace: '0', srlimit: PER_PAGE, sroffset: start,
      srinfo: 'totalhits|suggestion', srprop: '',
      generator: 'search', gsrsearch: q, gsrnamespace: '0', gsrlimit: PER_PAGE, gsroffset: start,
      redirects: '1',
      prop: 'pageprops|extracts|categories', ppprop: 'shortdesc',
      exintro: '1', explaintext: '1', exsentences: '1', exlimit: PER_PAGE,
      clshow: '!hidden', cllimit: 'max'
    }).then(function (data) {
      if (mine !== run) return;
      var info = data.query ? data.query.searchinfo : { totalhits: 0 };
      var pages = data.query && data.query.pages ? data.query.pages.sort(byIndex) : [];
      var hits = data.query && data.query.search ? data.query.search.length : 0;
      count.textContent = pages.length ? range(start, hits, info.totalhits) : '';

      if (info.suggestion) {
        body.appendChild(el('p', {}, ['Did you mean: ', el('b', {}, [el('i', {}, [searchLink(info.suggestion, 0, info.suggestion)])]), '?']));
      }
      if (!pages.length) {
        body.appendChild(note('No matching articles.'));
        return;
      }

      var list = el('ol', { start: String(start + 1) });
      pages.forEach(function (p) {
        var url = pageUrl(p.title);
        var desc = p.extract || (p.pageprops && p.pageprops.shortdesc) || '';
        if (desc.length > 220) desc = desc.slice(0, 217).replace(/\s+\S*$/, '') + '...';
        var cats = (p.categories || []).map(function (c) {
          return c.title.replace(/^Category:/, '');
        }).filter(function (c) {
          return !/^(Pages|Articles) /.test(c);
        }).slice(0, 2);

        var li = el('li', {}, [el('a', { href: url }, bolded(p.title, words))]);
        if (desc) {
          li.appendChild(document.createTextNode(' - '));
          bolded(desc, words).forEach(function (part) {
            li.appendChild(typeof part === 'string' ? document.createTextNode(part) : part);
          });
        }
        var where = el('i', {}, ['-- ' + url]);
        cats.forEach(function (c, i) {
          where.appendChild(document.createTextNode(i ? ', ' : '  '));
          where.appendChild(el('a', { href: pageUrl('Category:' + c) }, [c]));
        });
        li.appendChild(el('br'));
        li.appendChild(el('small', {}, [where]));
        list.appendChild(li);
      });
      body.appendChild(list);

      var nav = el('p', { class: 'pages' });
      if (start > 0) nav.appendChild(searchLink(q, Math.max(0, start - PER_PAGE), 'Previous'));
      if (start + hits < info.totalhits) {
        if (start > 0) nav.appendChild(document.createTextNode('   '));
        nav.appendChild(searchLink(q, start + PER_PAGE, 'Next'));
      }
      if (nav.childNodes.length) body.appendChild(nav);
    }).catch(function () {
      if (mine !== run) return;
      count.textContent = '';
      body.appendChild(note('The Weltenzyklopädie could not be reached.'));
    });
  }

  function show(q, start) {
    var mine = ++run;
    var words = q.toLowerCase().split(/\s+/).filter(Boolean);
    input.value = q;
    main.hidden = true;
    results.hidden = false;
    results.textContent = '';
    results.appendChild(el('p', { class: 'for' }, ['Search results for: ', el('b', {}, [q])]));

    if (!start) {
      showSite(q, words);
      var box = el('div');
      results.appendChild(box);
      showCategories(q, words, box, mine);
    }
    showArticles(q, words, start, mine);

    var back = el('a', { href: location.pathname }, ['Chron directory']);
    back.addEventListener('click', function (e) {
      e.preventDefault();
      history.pushState(null, '', location.pathname);
      clear();
    });
    results.appendChild(el('p', { class: 'elsewhere' }, [
      '"', el('b', {}, [q]), '" search on: ',
      el('a', { href: WIKI + 'Special:Search?fulltext=1&search=' + encodeURIComponent(q) }, ['Weltenzyklopädie']),
      ' - ', back
    ]));
  }

  function clear() {
    run++;
    results.hidden = true;
    results.textContent = '';
    main.hidden = false;
    input.value = '';
  }

  function go(q, start) {
    history.pushState(null, '', '?q=' + encodeURIComponent(q) + (start ? '&start=' + start : ''));
    show(q, start);
    window.scrollTo(0, 0);
  }

  function route() {
    var params = new URLSearchParams(location.search);
    var q = (params.get('q') || '').trim();
    if (q) show(q, Math.max(0, parseInt(params.get('start'), 10) || 0));
    else clear();
  }

  form.addEventListener('submit', function (e) {
    var q = input.value.trim();
    e.preventDefault();
    if (q) go(q, 0);
  });
  window.addEventListener('popstate', route);
  route();
})();
