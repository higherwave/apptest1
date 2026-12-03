// The landing page's walkthrough video: opens in a dialog and loads the player only then (youtube-nocookie.com sets nothing until it plays).
// Closing the dialog removes the player, so the video stops and nothing keeps loading.
(function () {
  var dialog = document.getElementById('video-dialog');
  var open = document.querySelector('[data-video-open]');
  if (!dialog || !open || typeof dialog.showModal !== 'function') {
    if (open) open.hidden = true; // an old browser: no button rather than one that does nothing
    return;
  }
  var frame = dialog.querySelector('[data-video-frame]');
  var id = dialog.getAttribute('data-video-id');
  function stop() { frame.textContent = ''; }
  open.addEventListener('click', function () {
    var f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&cc_load_policy=1&modestbranding=1';
    f.title = document.getElementById('video-title').textContent;
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.setAttribute('allowfullscreen', '');
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.appendChild(f);
    dialog.showModal();
  });
  dialog.querySelector('[data-video-close]').addEventListener('click', function () { dialog.close(); });
  dialog.addEventListener('close', function () { stop(); open.focus(); });
  // A click on the dark backdrop (outside the box) closes it too.
  dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });
})();
