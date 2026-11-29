(function () {
  var root = document.documentElement;
  var link = document.getElementById('personalise-link');
  var panel = document.getElementById('personalise');

  document.querySelectorAll('input[name="theme"]').forEach(function (input) {
    input.checked = input.value === root.dataset.theme;
    input.addEventListener('change', function () {
      if (!input.checked) return;
      root.dataset.theme = input.value;
      try { localStorage.setItem('chron-theme', input.value); } catch (e) {}
    });
  });

  if (link && panel) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      panel.hidden = !panel.hidden;
    });
  }
})();
