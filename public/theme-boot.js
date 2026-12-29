/* بيحدد الوضع قبل أول رسمة عشان مفيش وميض */
(function () {
  try {
    var saved = localStorage.getItem('theme');
    var theme = saved === 'light' || saved === 'dark' ? saved
      : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    document.documentElement.dataset.theme = theme;
    var dir = new URLSearchParams(location.search).get('dir') || localStorage.getItem('dir') || 'b';
    if (dir === 'a' || dir === 'b' || dir === 'c') document.documentElement.dataset.dir = dir;
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
