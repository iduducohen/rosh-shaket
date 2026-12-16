(function () {
  var origin = location.origin;
  var url = origin + '/';
  var image = origin + '/assets/og-cover.png';
  var canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.href = url;
  var ogUrl = document.querySelector('meta[property="og:url"]');
  if (ogUrl) ogUrl.content = url;
  var ogImage = document.querySelector('meta[property="og:image"]');
  if (ogImage) ogImage.content = image;
  var twImage = document.querySelector('meta[name="twitter:image"]');
  if (twImage) twImage.content = image;
})();
