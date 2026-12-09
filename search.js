(function () {
  var API = 'https://weltenzyklopadie.miraheze.org/w/api.php';
  var WIKI = 'https://weltenzyklopadie.miraheze.org/wiki/';
  var DICT_API = 'https://weltworterbuch.miraheze.org/w/api.php';
  var DICT_WIKI = 'https://weltworterbuch.miraheze.org/wiki/';
  var PER_PAGE = 20;
  var DICT_LIMIT = 10;
  var CAT_LIMIT = 5;
  var MAX_HITS = 500;        // the most titles one API search returns
  var MAX_COMBINATIONS = 8;  // cap on the searches an OR query fans out into
  var PARTS_OF_SPEECH = ['Noun', 'Proper noun', 'Verb', 'Adjective', 'Adverb', 'Pronoun', 'Preposition',
    'Postposition', 'Conjunction', 'Interjection', 'Numeral', 'Determiner', 'Article', 'Particle', 'Prefix',
    'Suffix', 'Affix', 'Phrase', 'Proverb', 'Idiom', 'Symbol', 'Letter', 'Abbreviation', 'Initialism',
    'Acronym', 'Contraction'];

  var form = document.getElementById('search');
  var input = form.elements.search;
  var main = document.getElementById('main');
  var results = document.getElementById('results');
  var run = 0;
  var cache = {};

  function el(tag, attrs, kids) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (kid) {
      node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    });
    return node;
  }

  function append(node, parts) {
    parts.forEach(function (part) {
      node.appendChild(typeof part === 'string' ? document.createTextNode(part) : part);
    });
  }

  function pageUrl(title, base) {
    return (base || WIKI) + encodeURIComponent(title.replace(/ /g, '_')).replace(/%3A/g, ':').replace(/%2F/g, '/');
  }

  function fold(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // ---------------------------------------------------------------- reading the query
  //
  //   word  "exact phrase"  word*  -word  -"phrase"  A OR B  intitle:word  site:weltenzyklopadie

  function siteKey(value) {
    var v = fold(value);
    if (/^(chron|directory)/.test(v)) return 'chron';
    if (/^(weltenz|wiki|encyc)/.test(v)) return 'weltenzyklopadie';
    if (/^(weltw|dict|wort)/.test(v)) return 'weltworterbuch';
    return null;
  }

  function parse(q) {
    var query = { clauses: [], exclude: [], sites: null };
    var tokens = q.match(/[-+]?(?:\w+:)?"[^"]*"?|\S+/g) || [];
    var or = false;
    tokens.forEach(function (tok) {
      if (tok === 'OR' || tok === '|') {
        or = query.clauses.length > 0;
        return;
      }
      var site = tok.match(/^site:(.+)$/i);
      if (site) {
        var key = siteKey(site[1]);
        if (key) (query.sites = query.sites || {})[key] = true;
        return;
      }
      if (tok.charAt(0) === '-' && tok.length > 1) {
        query.exclude.push(tok.slice(1).replace(/^intitle:/i, ''));
        or = false;
        return;
      }
      if (tok.charAt(0) === '+') tok = tok.slice(1);
      var title = /^intitle:/i.test(tok);
      if (title) tok = tok.replace(/^intitle:/i, '');
      if (!tok || tok === '"' || tok === '""') return;
      var term = { text: tok, title: title };
      if (or) query.clauses[query.clauses.length - 1].push(term);
      else query.clauses.push([term]);
      or = false;
    });
    return query;
  }

  function unquote(term) {
    return term.replace(/^"|"$/g, '');
  }

  // A regular expression for a term, used to bold it in results and to match the directory.
  function termPattern(term) {
    var t = term.trim();
    if (/^".*"?$/.test(t)) return escapeRe(unquote(t)).replace(/\s+/g, '\\s+');
    if (/\*$/.test(t)) return escapeRe(t.replace(/\*+$/, '')) + '[\\w\\u00c0-\\u024f]*';
    return escapeRe(t);
  }

  function highlightWords(query) {
    var out = [];
    query.clauses.forEach(function (clause) {
      clause.forEach(function (term) { out.push(termPattern(term.text)); });
    });
    return out;
  }

  function bolded(text, patterns) {
    if (!patterns.length) return [text];
    var re = new RegExp('(' + patterns.join('|') + ')', 'gi');
    return text.split(re).map(function (part, i) {
      return i % 2 ? el('b', {}, [part]) : part;
    });
  }

  function combinations(clauses) {
    var out = [[]];
    clauses.forEach(function (clause) {
      var next = [];
      out.forEach(function (combo) {
        clause.forEach(function (term) {
          if (next.length < MAX_COMBINATIONS) next.push(combo.concat([term]));
        });
      });
      out = next;
    });
    return out;
  }

  // ---------------------------------------------------------------- talking to the wikis

  function api(params, endpoint) {
    params.format = 'json';
    params.formatversion = '2';
    params.origin = '*';
    return fetch((endpoint || API) + '?' + new URLSearchParams(params)).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  // All titles (up to MAX_HITS) one search returns, in the wiki's order.
  function titlesFor(endpoint, ns, what, text) {
    var key = [endpoint, ns, what, text].join('|');
    if (!cache[key]) {
      cache[key] = api({
        action: 'query', list: 'search', srsearch: text, srwhat: what, srnamespace: ns,
        srlimit: MAX_HITS, srinfo: 'totalhits|suggestion', srprop: ''
      }, endpoint).then(function (data) {
        var q = data.query || {};
        return {
          titles: (q.search || []).map(function (s) { return s.title; }),
          more: q.searchinfo ? q.searchinfo.totalhits > MAX_HITS : false,
          suggestion: q.searchinfo ? q.searchinfo.suggestion : null
        };
      });
    }
    return cache[key];
  }

  // Runs a parsed query on one wiki: OR alternatives become separate searches whose titles are
  // combined, intitle: terms are searched in titles only, and excluded terms are taken out here
  // because the wikis' own minus sign does not work.
  function find(endpoint, ns, query, titleOnly) {
    var key = ['find', endpoint, ns, titleOnly, JSON.stringify(query)].join('|');
    if (cache[key]) return cache[key];
    var combos = combinations(query.clauses);
    var searches = combos.map(function (combo) {
      var textTerms = combo.filter(function (t) { return !t.title && !titleOnly; }).map(function (t) { return t.text; });
      var titleTerms = combo.filter(function (t) { return t.title || titleOnly; }).map(function (t) { return t.text; });
      var parts = [];
      if (textTerms.length) parts.push(titlesFor(endpoint, ns, 'text', textTerms.join(' ')));
      if (titleTerms.length) parts.push(titlesFor(endpoint, ns, 'title', titleTerms.join(' ')));
      return Promise.all(parts).then(function (sets) {
        var titles = sets[0].titles;
        for (var i = 1; i < sets.length; i++) {
          var keep = new Set(sets[i].titles);
          titles = titles.filter(function (t) { return keep.has(t); });
        }
        return { titles: titles, more: sets.some(function (s) { return s.more; }), suggestion: sets[0].suggestion };
      });
    });
    var exclusions = query.exclude.map(function (term) {
      return Promise.all([
        titleOnly ? Promise.resolve({ titles: [] }) : titlesFor(endpoint, ns, 'text', term),
        titlesFor(endpoint, ns, 'title', term)
      ]);
    });
    cache[key] = Promise.all([Promise.all(searches), Promise.all(exclusions)]).then(function (both) {
      var drop = new Set();
      both[1].forEach(function (pair) {
        pair.forEach(function (set) { set.titles.forEach(function (t) { drop.add(t); }); });
      });
      var seen = new Set();
      var titles = [];
      both[0].forEach(function (set) {
        set.titles.forEach(function (t) {
          if (!seen.has(t) && !drop.has(t)) {
            seen.add(t);
            titles.push(t);
          }
        });
      });
      return {
        titles: titles,
        more: both[0].some(function (s) { return s.more; }),
        suggestion: combos.length === 1 && !query.exclude.length && both[0][0] ? both[0][0].suggestion : null
      };
    });
    return cache[key];
  }

  // The page each title leads to, with redirects followed: { title: page }.
  function pagesFor(endpoint, titles, props) {
    if (!titles.length) return Promise.resolve({});
    var params = Object.assign({ action: 'query', titles: titles.join('|'), redirects: '1' }, props);
    return api(params, endpoint).then(function (data) {
      var q = data.query || {};
      var to = {};
      (q.normalized || []).forEach(function (n) { to[n.from] = n.to; });
      (q.redirects || []).forEach(function (r) { to[r.from] = r.to; });
      var pages = {};
      (q.pages || []).forEach(function (p) { pages[p.title] = p; });
      var out = {};
      titles.forEach(function (t) {
        var target = t;
        for (var i = 0; i < 3 && to[target]; i++) target = to[target];
        if (pages[target] && !pages[target].missing) out[t] = pages[target];
      });
      return out;
    });
  }

  // Details for a window of titles, in the same order, with redirects merged.
  function details(endpoint, titles, props) {
    return pagesFor(endpoint, titles, props).then(function (byTitle) {
      var seen = new Set();
      var out = [];
      titles.forEach(function (t) {
        var p = byTitle[t];
        if (p && !seen.has(p.title)) {
          seen.add(p.title);
          out.push(p);
        }
      });
      return out;
    });
  }

  var REFINE_LIMIT = MAX_HITS;   // how many article hits are checked against what the reader actually sees

  // The wikis search page source, so a word that a template adds (the day pages say "Rundean
  // calendar" only through {{Dayintro}}) slips past an exclusion. Check the opening text of the
  // first REFINE_LIMIT hits and drop those that show an excluded word.
  function refine(found, query) {
    if (!query.exclude.length || !found.titles.length) return Promise.resolve(found);
    var key = 'refine|' + JSON.stringify(query);
    if (cache[key]) return cache[key];
    var head = found.titles.slice(0, REFINE_LIMIT);
    var batches = [];
    for (var i = 0; i < head.length; i += 20) batches.push(head.slice(i, i + 20));
    var drop = new Set();
    var chain = Promise.resolve();
    for (var g = 0; g < batches.length; g += 4) {
      chain = chain.then(function (group) {
        return Promise.all(group.map(function (batch) {
          return pagesFor(API, batch, {
            prop: 'extracts|pageprops', ppprop: 'shortdesc', exintro: '1', explaintext: '1', exlimit: '20'
          }).then(function (byTitle) {
            batch.forEach(function (t) {
              var p = byTitle[t];
              var seen = t + ' ' + (p ? (p.title + ' ' + (p.extract || '') + ' ' + ((p.pageprops && p.pageprops.shortdesc) || '')) : '');
              if (query.exclude.some(function (term) { return textMatches(seen, term); })) drop.add(t);
            });
          });
        }));
      }.bind(null, batches.slice(g, g + 4)));
    }
    cache[key] = chain.then(function () {
      return {
        titles: found.titles.filter(function (t) { return !drop.has(t); }),
        more: found.more,
        suggestion: found.suggestion
      };
    });
    return cache[key];
  }

  function countText(start, shown, found) {
    var total = found.titles.length + (found.more ? '+' : '');
    return '(' + (start + 1) + '-' + (start + shown) + ' of ' + total + ')';
  }

  // ---------------------------------------------------------------- the page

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

  // ---------------------------------------------------------------- this site

  var SITE_PAGES = ['about.html', 'help.html', 'calendar.html', 'whatsnew.html', 'tarte2000.html'];
  var sitePageText = null;

  function textMatches(text, term) {
    return new RegExp(termPattern(term), 'i').test(text) ||
      new RegExp(termPattern(fold(term)), 'i').test(fold(text));
  }

  // Does a piece of text satisfy the query? intitle: terms are checked against the title alone.
  function queryMatches(query, title, text) {
    return query.clauses.length > 0 && query.clauses.every(function (clause) {
      return clause.some(function (term) { return textMatches(term.title ? title : title + ' ' + text, term.text); });
    }) && !query.exclude.some(function (term) { return textMatches(title + ' ' + text, term); });
  }

  // The site's own pages, fetched once: their titles and the text of their main section.
  function loadSitePages() {
    if (!sitePageText) {
      sitePageText = Promise.all(SITE_PAGES.map(function (url) {
        return fetch(url).then(function (r) { return r.ok ? r.text() : ''; }).then(function (source) {
          var doc = new DOMParser().parseFromString(source, 'text/html');
          var body = doc.querySelector('#help') || doc.querySelector('#clock') || doc.body;
          var text = body ? body.textContent.replace(/\s+/g, ' ').trim() : '';
          if (url === 'calendar.html') {
            var clock = doc.querySelector('#clock');
            text = clock ? clock.textContent.replace(/\s+/g, ' ').trim() : text;
          }
          return { url: url, title: doc.title || url, text: text };
        }).catch(function () { return null; });
      })).then(function (pages) { return pages.filter(Boolean); });
    }
    return sitePageText;
  }

  // A stretch of text around the first match, for the result line.
  function excerpt(text, query) {
    var at = -1;
    query.clauses.forEach(function (clause) {
      clause.forEach(function (term) {
        var m = new RegExp(termPattern(term.text), 'i').exec(text);
        if (m && (at === -1 || m.index < at)) at = m.index;
      });
    });
    if (at === -1) return shorten(text);
    var from = Math.max(0, text.lastIndexOf(' ', Math.max(0, at - 80)));
    var cut = text.slice(from, from + 220);
    if (from + 220 < text.length) cut = cut.replace(/\s+\S*$/, '') + '...';
    return (from > 0 ? '...' : '') + cut.trim();
  }

  function directoryMatches(query) {
    var seen = {};
    var found = [];
    document.querySelectorAll('#directory .category').forEach(function (cat) {
      var head = cat.querySelector('.head');
      var section = head ? head.textContent.trim() : '';
      var small = cat.querySelector('small');
      var description = small && !small.querySelector('a') ? small.textContent.trim() : '';
      cat.querySelectorAll('a').forEach(function (a) {
        var title = a.textContent.trim();
        var label = title === section ? title : section + ': ' + title;
        if (seen[a.href]) return;
        if (!queryMatches(query, label, a === head ? description : '')) return;
        seen[a.href] = true;
        found.push({ label: label, href: a.href });
      });
    });
    return found;
  }

  function showSite(query, words, mine) {
    var head = heading('Chron Directory');
    var count = head.querySelector('.count');
    var body = el('div');
    count.textContent = '(searching...)';
    results.appendChild(head);
    results.appendChild(body);
    var links = directoryMatches(query);
    loadSitePages().then(function (pages) {
      if (mine !== run) return;
      var hits = pages.filter(function (p) { return queryMatches(query, p.title, p.text); });
      var total = links.length + hits.length;
      count.textContent = total ? '(1-' + total + ' of ' + total + ')' : '';
      if (!total) {
        body.appendChild(note('No matches in the Chron directory.'));
        return;
      }
      var list = el('ol', { class: 'tight' });
      links.forEach(function (m) {
        list.appendChild(el('li', {}, [el('b', {}, [el('a', { href: m.href }, bolded(m.label, words))])]));
      });
      hits.forEach(function (p) {
        var li = el('li', {}, [el('a', { href: p.url }, bolded(p.title, words))]);
        append(li, [' - '].concat(bolded(excerpt(p.text, query), words)));
        list.appendChild(li);
      });
      body.appendChild(list);
    });
  }

  // ---------------------------------------------------------------- the Swanish Dictionary

  var SWANISH = 'https://chronproject.github.io/Swanish_dictionary/';
  var swanishWords = null;

  // The Swanish Dictionary's words and affixes, fetched once.
  function loadSwanish() {
    if (!swanishWords) {
      swanishWords = fetch(SWANISH + 'dictionary.json').then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (d) {
        return (d.entries || []).map(function (e) { return { word: e.swanish, entry: e }; })
          .concat((d.affixes || []).map(function (a) { return { word: a.affix, entry: a }; }));
      });
      swanishWords.catch(function () { swanishWords = null; });
    }
    return swanishWords;
  }

  // ƿ and þ typed as w and th: worth finds ƿorþ
  function latin(s) {
    return s.replace(/\u01bf/g, 'w').replace(/\u01f7/g, 'W').replace(/\u00fe/g, 'th').replace(/\u00de/g, 'Th');
  }

  // The dictionary page with a word looked up in one direction
  function swanishLink(term, field) {
    return SWANISH + '?q=' + encodeURIComponent(term) + (field === 'swanish' ? '&in=swanish' : '') + '#dictionary';
  }

  function showSwanish(query, words, box, mine) {
    loadSwanish().then(function (all) {
      if (mine !== run) return;
      var hits = all.filter(function (x) {
        var forms = (x.entry.forms || '').replace(/\([^)]*\)/g, '');
        return queryMatches(query, x.word + ' ' + latin(x.word), [x.entry.kanish || '', forms, latin(forms)].join(' '));
      });
      if (!hits.length) return;
      // the word or meaning itself first, then whole words, then words that start with the term, then the rest
      var exact = new RegExp('^(' + words.join('|') + ')$', 'i');
      var whole = new RegExp('(^|[^\\w\\u00c0-\\u024f])(' + words.join('|') + ')(?![\\w\\u00c0-\\u024f])', 'i');
      var starts = new RegExp('(^|[^\\w\\u00c0-\\u024f])(' + words.join('|') + ')', 'i');
      var rank = function (x) {
        var names = [x.word, latin(x.word)].concat((x.entry.kanish || '').split(/\s*[,;]\s*/).map(function (k) {
          return k.replace(/\s*\([^)]*\)/g, '');
        }));
        if (names.some(function (n) { return exact.test(n); })) return 0;
        var all = names.join(' ; ');
        return whole.test(all) ? 1 : starts.test(all) ? 2 : 3;
      };
      hits = hits.map(function (x, i) { return { x: x, r: rank(x), i: i }; })
        .sort(function (a, b) { return a.r - b.r || a.i - b.i; })
        .map(function (h) { return h.x; });
      var shown = hits.slice(0, DICT_LIMIT);
      var head = heading('Swanish Dictionary');
      head.querySelector('.count').textContent = countText(0, shown.length, { titles: hits, more: false });
      box.appendChild(head);
      var list = el('ol');
      shown.forEach(function (x) {
        var li = el('li', {}, [el('a', { href: swanishLink(x.word, 'swanish') }, bolded(x.word, words))]);
        li.appendChild(el('i', {}, [' (' + ['Swanish', x.entry.type].filter(Boolean).join(' ') + ')']));
        if (x.entry.kanish) append(li, [' - '].concat(bolded(x.entry.kanish, words)));
        list.appendChild(li);
      });
      box.appendChild(list);
      if (hits.length > shown.length) {
        // the dictionary page looks up one word in one column: the first term, where it matched more often
        var term = unquote(query.clauses[0][0].text).replace(/\*+$/, '');
        var inWord = hits.filter(function (x) { return textMatches(x.word, term); }).length;   // that page does not read th as þ
        var field = inWord > hits.length - inWord ? 'swanish' : 'kanish';
        box.appendChild(el('blockquote', {}, ['[ ', el('a', { href: swanishLink(term, field) }, ['more...']), ' ]']));
      }
    }).catch(function () {});
  }

  function showCategories(q, query, words, box, mine) {
    find(API, '14', query, true).then(function (found) {
      var shown = found.titles.slice(0, CAT_LIMIT);
      return details(API, shown, { prop: 'categoryinfo' }).then(function (pages) {
        if (mine !== run || !pages.length) return;
        var head = heading('Weltenzyklopädie Categories');
        head.querySelector('.count').textContent = countText(0, shown.length, found);
        box.appendChild(head);
        var list = el('ol', { class: 'tight' });
        pages.forEach(function (p) {
          var li = el('li', {}, [el('b', {}, [el('a', { href: pageUrl(p.title) }, bolded(p.title.replace(/^Category:/, ''), words))])]);
          var size = p.categoryinfo ? p.categoryinfo.size : 0;
          if (size) li.appendChild(el('i', {}, ['  (' + size + (size === 1 ? ' entry)' : ' entries)')]));
          list.appendChild(li);
        });
        box.appendChild(list);
        if (found.titles.length > shown.length) {
          box.appendChild(el('blockquote', {}, ['[ ', el('a', { href: WIKI + 'Special:Search?fulltext=1&ns14=1&search=' + encodeURIComponent(q) }, ['more...']), ' ]']));
        }
      });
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
        if (/^(lb|label)$/.test(name)) {
          var labels = args.slice(1).map(function (l) { return l === 'notcomp' ? 'not comparable' : l; });
          return labels.length ? '(' + labels.join(', ') + ')' : '';
        }
        if (/^(lg|q|qualifier|i|gloss)$/.test(name)) return args.length ? args[args.length - 1] : '';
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

  function shorten(text) {
    return text.length > 220 ? text.slice(0, 217).replace(/\s+\S*$/, '') + '...' : text;
  }

  function showDictionary(q, query, words, box, mine) {
    find(DICT_API, '0', query, false).then(function (found) {
      var shown = found.titles.slice(0, DICT_LIMIT);
      return details(DICT_API, shown, { prop: 'revisions', rvprop: 'content', rvslots: 'main' }).then(function (pages) {
        pages = pages.filter(function (p) {
          var seen = p.title + ' ' + firstSense(p.revisions ? p.revisions[0].slots.main.content : '').sense;
          return !query.exclude.some(function (term) { return textMatches(seen, term); });
        });
        if (mine !== run || !pages.length) return;
        var head = heading('Weltwörterbuch Entries');
        head.querySelector('.count').textContent = countText(0, shown.length, found);
        box.appendChild(head);
        var list = el('ol');
        pages.forEach(function (p) {
          var entry = firstSense(p.revisions ? p.revisions[0].slots.main.content : '');
          var url = pageUrl(p.title, DICT_WIKI);
          var li = el('li', {}, [el('a', { href: url }, bolded(p.title, words))]);
          var kind = [entry.language, entry.pos].filter(Boolean).join(' ');
          if (kind) li.appendChild(el('i', {}, [' (' + kind + ')']));
          if (entry.sense) append(li, [' - '].concat(bolded(shorten(entry.sense), words)));
          li.appendChild(el('br'));
          li.appendChild(el('small', {}, [el('i', {}, ['-- ' + url])]));
          list.appendChild(li);
        });
        box.appendChild(list);
        if (found.titles.length > shown.length) {
          box.appendChild(el('blockquote', {}, ['[ ', el('a', { href: DICT_WIKI + 'Special:Search?fulltext=1&search=' + encodeURIComponent(q) }, ['more...']), ' ]']));
        }
      });
    }).catch(function () {});
  }

  function showArticles(q, query, words, start, mine) {
    var head = heading('Weltenzyklopädie Articles');
    var count = head.querySelector('.count');
    var body = el('div');
    count.textContent = '(searching...)';
    results.appendChild(head);
    results.appendChild(body);

    find(API, '0', query, false).then(function (found) {
      return refine(found, query);
    }).then(function (found) {
      var shown = found.titles.slice(start, start + PER_PAGE);
      return details(API, shown, {
        prop: 'pageprops|extracts|categories', ppprop: 'shortdesc',
        exintro: '1', explaintext: '1', exsentences: '1', exlimit: String(PER_PAGE),
        clshow: '!hidden', cllimit: 'max'
      }).then(function (pages) {
        if (mine !== run) return;
        // The wikis search page source, so text a template adds can slip past an exclusion; drop it here.
        pages = pages.filter(function (p) {
          var seen = p.title + ' ' + (p.extract || '') + ' ' + ((p.pageprops && p.pageprops.shortdesc) || '');
          return !query.exclude.some(function (term) { return textMatches(seen, term); });
        });
        count.textContent = pages.length ? countText(start, shown.length, found) : '';
        if (found.suggestion) {
          body.appendChild(el('p', {}, ['Did you mean: ', el('b', {}, [el('i', {}, [searchLink(found.suggestion, 0, found.suggestion)])]), '?']));
        }
        var nav = el('p', { class: 'pages' });
        if (start > 0) nav.appendChild(searchLink(q, Math.max(0, start - PER_PAGE), 'Previous'));
        if (start + PER_PAGE < found.titles.length) {
          if (start > 0) nav.appendChild(document.createTextNode('   '));
          nav.appendChild(searchLink(q, start + PER_PAGE, 'Next'));
        }
        if (!pages.length) {
          body.appendChild(note(start + PER_PAGE < found.titles.length ? 'Nothing left on this page.' : 'No matching articles.'));
          if (nav.childNodes.length) body.appendChild(nav);
          return;
        }
        var list = el('ol', { start: String(start + 1) });
        pages.forEach(function (p) {
          var url = pageUrl(p.title);
          var desc = shorten(p.extract || (p.pageprops && p.pageprops.shortdesc) || '');
          var cats = (p.categories || []).map(function (c) {
            return c.title.replace(/^Category:/, '');
          }).filter(function (c) {
            return !/^(Pages|Articles) /.test(c);
          }).slice(0, 2);
          var li = el('li', {}, [el('a', { href: url }, bolded(p.title, words))]);
          if (desc) append(li, [' - '].concat(bolded(desc, words)));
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
        if (nav.childNodes.length) body.appendChild(nav);
      });
    }).catch(function () {
      if (mine !== run) return;
      count.textContent = '';
      body.appendChild(note('The Weltenzyklopädie could not be reached.'));
    });
  }

  function show(q, start) {
    var mine = ++run;
    var query = parse(q);
    var words = highlightWords(query);
    var on = function (site) { return !query.sites || query.sites[site]; };
    input.value = q;
    main.hidden = true;
    results.hidden = false;
    results.textContent = '';
    results.appendChild(el('p', { class: 'for' }, ['Search results for: ', el('b', {}, [q])]));

    if (!query.clauses.length) {
      results.appendChild(note('Type at least one word to search for; on its own, a minus sign only leaves words out.'));
    } else {
      if (!start) {
        if (on('chron')) {
          showSite(query, words, mine);
          var swanishBox = el('div');
          results.appendChild(swanishBox);
          showSwanish(query, words, swanishBox, mine);
        }
        if (on('weltenzyklopadie')) {
          var box = el('div');
          results.appendChild(box);
          showCategories(q, query, words, box, mine);
        }
        if (on('weltworterbuch')) {
          var dictBox = el('div');
          results.appendChild(dictBox);
          showDictionary(q, query, words, dictBox, mine);
        }
      }
      if (on('weltenzyklopadie')) showArticles(q, query, words, start, mine);
    }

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
