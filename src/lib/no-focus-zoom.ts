// iPhones and iPads zoom the page in when you tap into a text box, and the
// zoom then sticks after the keyboard closes. Zoomed in, the slide-up sheet
// can't fit the screen properly: its title slips under the status bar and
// the page shows between the comment box and the keyboard.
//
// Adding maximum-scale=1 to the viewport stops that zoom on iOS only. iOS
// still lets people pinch to zoom whatever the page says, so this takes
// nothing away there. Elsewhere (Android especially) maximum-scale would stop
// pinch-zoom too, so the page leaves it out.
//
// It runs before the page is interactive (next/script beforeInteractive, in
// the root layout), and again once the page has loaded in case the viewport
// tag wasn't there yet.
export const NO_FOCUS_ZOOM_SCRIPT = `(function () {
  var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!ios) return;
  function apply() {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return false;
    if (meta.content.indexOf("maximum-scale") === -1) meta.content += ", maximum-scale=1";
    return true;
  }
  if (!apply()) document.addEventListener("DOMContentLoaded", apply);
})();`;
