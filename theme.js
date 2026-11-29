(function () {
  var root = document.documentElement;
  var button = document.getElementById('theme-toggle');

  function update() {
    button.textContent = root.dataset.theme === 'dark' ? 'light mode' : 'dark mode';
  }

  button.addEventListener('click', function () {
    var theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = theme;
    try { localStorage.setItem('chron-theme', theme); } catch (e) {}
    update();
  });

  update();
})();
