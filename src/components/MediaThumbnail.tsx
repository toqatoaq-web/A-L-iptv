import React, { useState } from 'react';
import { Film, Tv, Clapperboard } from 'lucide-react';

interface MediaThumbnailProps {
  src?: string;
  alt: string;
  kind: 'live' | 'movie' | 'series';
  className?: string;
}

export const MediaThumbnail: React.FC<MediaThumbnailProps> = ({
  src,
  alt,
  kind,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const Icon = kind === 'live' ? Tv : kind === 'movie' ? Film : Clapperboard;
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-800/90 via-slate-900 to-[#060A12] text-slate-400 select-none ${className}`}
        aria-label={alt}
      >
        <Icon className="w-7 h-7 text-sky-400/70" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
