/* Held sideways, some phones keep the page as tall as it was upright. Tell the page how much of the screen is
   really in view, and leave enough scroll range to bring the bottom of the page into that part. */
(function () {
  const root = document.documentElement;
  const viewport = window.visualViewport;
  function fitBoard() {
    // Normalize a zoomed visual viewport to layout pixels so pinch zoom still magnifies the board.
    const height = Math.min(window.innerHeight, window.screen.height || Infinity,
      viewport ? viewport.height * viewport.scale : Infinity);
    root.toggleAttribute('data-short-board', height > 0 && height <= 520 && window.innerWidth > height);
    root.style.setProperty('--board-view-height', height + 'px');
    root.style.setProperty('--board-scroll-tail', (window.innerHeight - height) + 'px');
  }
  fitBoard();
  window.addEventListener('resize', fitBoard);
  if (viewport) viewport.addEventListener('resize', fitBoard);
  if (window.screen.orientation) window.screen.orientation.addEventListener('change', fitBoard);
})();
