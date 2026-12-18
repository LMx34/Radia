// Spotify's logo (its green circle and three black waves), for "Open in
// Spotify", Home's "Spotify connected" badge and Settings.
export function SpotifyLogo({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="12" fill="#1ed760" />
      <g fill="none" stroke="#000" strokeLinecap="round">
        <path d="M5.6 9.3c4-1.2 9-.8 12.8 1.4" strokeWidth="2.2" />
        <path d="M6.4 12.6c3.4-.9 7.6-.6 10.6 1.2" strokeWidth="1.9" />
        <path d="M7.3 15.8c2.8-.7 6-.5 8.6 1" strokeWidth="1.6" />
      </g>
    </svg>
  );
}
