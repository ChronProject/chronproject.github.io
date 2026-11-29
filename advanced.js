// Turns the advanced search options into the shortcuts the front-page search understands
// (intitle:, OR, "phrase", site:) and opens the results there.
(function () {
  var form = document.getElementById('advanced');

  function tokens(text) {
    return text.match(/[-+]?(?:\w+:)?"[^"]*"?|\S+/g) || [];
  }

  // A term that only narrows or widens the search, not a word to look for.
  function isOperator(tok) {
    return tok === 'OR' || tok === '|' || tok.charAt(0) === '-' || /^site:/i.test(tok);
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var text = form.q.value.trim();
    if (!text) return;

    var words = form.phrase.checked ? ['"' + text.replace(/"/g, '') + '"'] : tokens(text);
    var terms = words.filter(function (t) { return !isOperator(t); });
    var rest = words.filter(isOperator);

    if (form.where.value === 'titles') {
      terms = terms.map(function (t) { return /^intitle:/i.test(t) ? t : 'intitle:' + t.replace(/^\+/, ''); });
    }
    var query = form.all.checked || form.phrase.checked ? terms.join(' ') : terms.join(' OR ');
    if (rest.length) query += ' ' + rest.join(' ');
    if (form.site.value) query += ' site:' + form.site.value;

    location.href = './?q=' + encodeURIComponent(query);
  });
})();
