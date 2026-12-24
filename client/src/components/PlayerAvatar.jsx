import { useState } from 'react';
import { playerInitials, playerPhotoUrl, playerSlug } from '../lib/broadcast.js';

export default function PlayerAvatar({ name, team = 'India', size = 44, decorative = true }) {
  const [failedSlug, setFailedSlug] = useState(null);
  const isAus = String(team).toLowerCase().includes('aus');
  const slug = playerSlug(name);
  const photoUrl = playerPhotoUrl(name);
  const initials = playerInitials(name);
  const teamCode = isAus ? 'AUS' : 'IND';
  const showImg = Boolean(photoUrl && failedSlug !== slug);

  return (
    <span
      className={`player-avatar ${isAus ? 'avatar-aus' : 'avatar-ind'}`}
      style={{ width: size, height: size }}
      aria-hidden={decorative ? 'true' : undefined}
    >
      {showImg ? (
        <img
          src={photoUrl}
          alt={decorative ? '' : name}
          width={size}
          height={size}
          loading="lazy"
          className="player-avatar-img"
          onError={() => setFailedSlug(slug)}
        />
      ) : (
        <>
          <svg
            viewBox="0 0 40 40"
            width={size}
            height={size}
            className="player-silhouette"
            aria-hidden="true"
          >
            <circle cx="20" cy="14" r="6" fill="currentColor" opacity="0.22" />
            <path d="M8 36c1-8 7-12 12-12s11 4 12 12" fill="currentColor" opacity="0.2" />
          </svg>
          {initials && <span className="player-initials">{initials}</span>}
        </>
      )}
      <span className={`avatar-corner ${isAus ? 'corner-aus' : 'corner-ind'}`}>
        {teamCode}
      </span>
    </span>
  );
}
