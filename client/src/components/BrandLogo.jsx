export default function BrandLogo({ dark = false, size = 40, showText = true, showLive = true }) {
  const strokeColor = dark ? '#F4EDE0' : '#14110F';
  const arcColor = dark ? '#F2B632' : '#14110F';

  return (
    <span className="brand-lockup">
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="21" cy="25" r="16" fill="#E8452C" stroke={strokeColor} strokeWidth="2.5" />
        <path
          d="M16 11L23 20L17 26L25 38"
          stroke="#F4EDE0"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M34 11C37.5 13.5 39.5 17.5 39.5 22"
          stroke={arcColor}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M37.5 6.5C42.5 10 45.5 15.8 45.5 22"
          stroke={arcColor}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
      {showText && (
        <span className="brand-wordmark">
          KRIKBUZ<span className={`brand-z ${dark ? 'brand-z-dark' : ''}`}>Z</span>
        </span>
      )}
      {showLive && <span className="brand-live-chip">LIVE</span>}
    </span>
  );
}
