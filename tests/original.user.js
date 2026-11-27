// "Dark mode" v0.0.5 by Michael Wang (https://greasyfork.org/scripts/472251), MIT licensed.
// Kept as the baseline: `npm run test:original` runs the suite against it to show what it gets wrong.
(function () {
  const style = document.createElement('style');
  style.textContent = `
    html {
      filter: invert(1) hue-rotate(180deg) contrast(0.8);
    }

    /** reverse filer for media elements */
    img, video, picture, canvas, iframe, embed {
      filter: invert(1) hue-rotate(180deg);
    }
  `;
  document.head.appendChild(style);
}());
