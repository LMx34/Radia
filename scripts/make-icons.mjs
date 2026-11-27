// Draws Radia's app icon (a mini version of the Home page stereo) and saves
// it in every size the app needs: the browser tab, the iPhone home screen,
// and Android (including the "maskable" version Android crops into shapes).
// Run it again after changing the drawing: npm run icons
import sharp from "sharp";

// The stereo, drawn on a 512 x 512 canvas. `scale` shrinks the stereo (not the
// background) so Android's shape cropping never cuts into it.
function iconSvg(scale = 1) {
  const offset = (512 * (1 - scale)) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="background" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3b1a6e"/><stop offset="1" stop-color="#160a29"/>
    </linearGradient>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7a55c9"/><stop offset="1" stop-color="#4b2b90"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#background)"/>
  <g transform="translate(${offset} ${offset}) scale(${scale})">
    <path d="M136 220V150Q136 116 170 116H342Q376 116 376 150V220" fill="none" stroke="#140a26" stroke-width="22" stroke-linecap="round"/>
    <rect x="96" y="180" width="320" height="236" rx="40" fill="url(#body)"/>
    <rect x="116" y="200" width="280" height="196" rx="26" fill="#f4eeff"/>
    <rect x="132" y="214" width="248" height="44" rx="12" fill="#1c0e36"/>
    <circle cx="160" cy="236" r="14" fill="#c7a8ff"/>
    <circle cx="352" cy="236" r="14" fill="#c7a8ff"/>
    <line x1="256" y1="222" x2="256" y2="250" stroke="#ff3347" stroke-width="5" stroke-linecap="round"/>
    <ellipse cx="256" cy="324" rx="104" ry="56" fill="#fffbff" stroke="#2a1450" stroke-width="10"/>
    <rect x="206" y="304" width="22" height="40" rx="6" fill="#ff3347"/>
    <rect x="245" y="294" width="22" height="60" rx="6" fill="#ff3347"/>
    <rect x="284" y="309" width="22" height="30" rx="6" fill="#ff3347"/>
  </g>
</svg>`;
}

const outputs = [
  { file: "src/app/icon.png", size: 64 }, // browser tab
  { file: "src/app/apple-icon.png", size: 180 }, // iPhone and iPad home screen
  { file: "public/icon-192.png", size: 192 }, // Android and others
  { file: "public/icon-512.png", size: 512 },
  { file: "public/icon-maskable-512.png", size: 512, scale: 0.72 },
];

for (const { file, size, scale } of outputs) {
  await sharp(Buffer.from(iconSvg(scale))).resize(size, size).png().toFile(file);
  console.log(`Saved ${file} (${size} x ${size})`);
}

// The small one-colour icon Android shows in the status bar next to a
// notification: the stereo's outline in white (Android colours it in).
const badgeSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
  <defs>
    <mask id="speaker">
      <rect width="96" height="96" fill="#fff"/>
      <ellipse cx="48" cy="62" rx="22" ry="12" fill="#000"/>
      <rect x="22" y="40" width="52" height="5" rx="2.5" fill="#000"/>
    </mask>
  </defs>
  <path d="M26 38V26Q26 18 34 18H62Q70 18 70 26V38" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
  <rect x="10" y="32" width="76" height="52" rx="12" fill="#fff" mask="url(#speaker)"/>
</svg>`;
await sharp(Buffer.from(badgeSvg)).resize(96, 96).png().toFile("public/badge-96.png");
console.log("Saved public/badge-96.png (96 x 96)");
