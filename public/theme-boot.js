/* بيحدد الوضع قبل أول رسمة عشان مفيش وميض */
(function () {
  try {
    var saved = localStorage.getItem('theme');
    // الوضع الليلي (النعناعي على الأسود الخفيف) هو الأساسي زي المنصة القديمة،
    // والنهاري بقى الخيار التاني اللي المستخدم بيختاره بنفسه.
    var theme = saved === 'light' || saved === 'dark' ? saved : 'dark';
    document.documentElement.dataset.theme = theme;
    var dir = new URLSearchParams(location.search).get('dir') || localStorage.getItem('dir') || 'classic';
    if (dir === 'a' || dir === 'b' || dir === 'c') document.documentElement.dataset.dir = dir;
    else document.documentElement.dataset.dir = 'classic';
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
