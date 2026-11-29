(function () {
  var API = 'https://weltenzyklopadie.miraheze.org/w/api.php';
  var WIKI = 'https://weltenzyklopadie.miraheze.org/wiki/';
  var DICT_API = 'https://weltworterbuch.miraheze.org/w/api.php';
  var DICT_WIKI = 'https://weltworterbuch.miraheze.org/wiki/';
  var PER_PAGE = 20;
  var DICT_LIMIT = 10;
  var PARTS_OF_SPEECH = ['Noun', 'Proper noun', 'Verb', 'Adjective', 'Adverb', 'Pronoun', 'Preposition',
    'Postposition', 'Conjunction', 'Interjection', 'Numeral', 'Determiner', 'Article', 'Particle', 'Prefix',
    'Suffix', 'Affix', 'Phrase', 'Proverb', 'Idiom', 'Symbol', 'Letter', 'Abbreviation', 'Initialism',
    'Acronym', 'Contraction'];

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

  function pageUrl(title, base) {
    return (base || WIKI) + encodeURIComponent(title.replace(/ /g, '_')).replace(/%3A/g, ':').replace(/%2F/g, '/');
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

  function api(params, endpoint) {
    params.format = 'json';
    params.formatversion = '2';
    params.origin = '*';
    return fetch((endpoint || API) + '?' + new URLSearchParams(params)).then(function (r) {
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

  // Wikitext of a dictionary sense to plain text: keep the visible words of links and
  // link-like templates ({{wz|Sakan}}, {{wt|empire}}, {{lg|rare}}), drop every other template.
  function plain(text) {
    var before;
    do {
      before = text;
      text = text.replace(/\{\{([^{}]*)\}\}/g, function (all, inner) {
        var parts = inner.split('|').map(function (p) { return p.trim(); });
        var name = parts[0].toLowerCase();
        var args = parts.slice(1).filter(function (p) { return p.indexOf('=') === -1; });
        if (/^(wz|wt|wp|w|wikipedia)$/.test(name)) return (args[1] || args[0] || '').replace(/#.*$/, '');
        if (/^(l|m|link|mention)$/.test(name)) return args[2] || args[1] || '';
        if (/^(lg|lb|label|q|qualifier|i|gloss)$/.test(name)) return args.length ? args[args.length - 1] : '';
        return '';
      });
    } while (text !== before);
    return text
      .replace(/\[\[([^|\]]*)(?:\|([^\]]*))?\]\]/g, function (all, target, label) {
        return label || target.replace(/^.*:/, '').replace(/#.*$/, '');
      })
      .replace(/'{2,}/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function firstSense(wikitext) {
    var language = '';
    var pos = '';
    var lines = wikitext.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var h = lines[i].match(/^(=+)\s*([^=]+?)\s*\1\s*$/);
      if (h) {
        if (h[1].length === 2) language = h[2];
        else if (PARTS_OF_SPEECH.indexOf(h[2]) !== -1) pos = h[2].toLowerCase();
        continue;
      }
      if (pos && /^#(?![:*#])/.test(lines[i])) {
        var sense = plain(lines[i].replace(/^#\s*/, ''));
        if (sense) return { language: language, pos: pos, sense: sense };
      }
    }
    return { language: language, pos: pos, sense: '' };
  }

  function showDictionary(q, words, box, mine) {
    api({
      action: 'query',
      list: 'search', srsearch: q, srwhat: 'text', srnamespace: '0', srlimit: DICT_LIMIT, srinfo: 'totalhits', srprop: '',
      generator: 'search', gsrsearch: q, gsrwhat: 'text', gsrnamespace: '0', gsrlimit: DICT_LIMIT,
      redirects: '1',
      prop: 'revisions', rvprop: 'content', rvslots: 'main'
    }, DICT_API).then(function (data) {
      if (mine !== run || !data.query || !data.query.pages) return;
      var pages = data.query.pages.sort(byIndex);
      var total = data.query.searchinfo.totalhits;
      var head = heading('Weltwörterbuch Entries');
      head.querySelector('.count').textContent = range(0, data.query.search.length, total);
      box.appendChild(head);
      var list = el('ol');
      pages.forEach(function (p) {
        var text = p.revisions ? p.revisions[0].slots.main.content : '';
        var entry = firstSense(text);
        var url = pageUrl(p.title, DICT_WIKI);
        var li = el('li', {}, [el('a', { href: url }, bolded(p.title, words))]);
        var kind = [entry.language, entry.pos].filter(Boolean).join(' ');
        if (kind) li.appendChild(el('i', {}, [' (' + kind + ')']));
        if (entry.sense) {
          var sense = entry.sense.length > 220 ? entry.sense.slice(0, 217).replace(/\s+\S*$/, '') + '...' : entry.sense;
          li.appendChild(document.createTextNode(' - '));
          bolded(sense, words).forEach(function (part) {
            li.appendChild(typeof part === 'string' ? document.createTextNode(part) : part);
          });
        }
        li.appendChild(el('br'));
        li.appendChild(el('small', {}, [el('i', {}, ['-- ' + url])]));
        list.appendChild(li);
      });
      box.appendChild(list);
      if (total > data.query.search.length) {
        box.appendChild(el('blockquote', {}, ['[ ', el('a', { href: DICT_WIKI + 'Special:Search?fulltext=1&search=' + encodeURIComponent(q) }, ['more...']), ' ]']));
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
      list: 'search', srsearch: q, srwhat: 'text', srnamespace: '0', srlimit: PER_PAGE, sroffset: start,
      srinfo: 'totalhits|suggestion', srprop: '',
      generator: 'search', gsrsearch: q, gsrwhat: 'text', gsrnamespace: '0', gsrlimit: PER_PAGE, gsroffset: start,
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
      var dictBox = el('div');
      results.appendChild(dictBox);
      showDictionary(q, words, dictBox, mine);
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
      ' - ',
      el('a', { href: DICT_WIKI + 'Special:Search?fulltext=1&search=' + encodeURIComponent(q) }, ['Weltwörterbuch']),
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
