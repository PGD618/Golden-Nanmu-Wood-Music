import React, { createContext, useContext, useEffect, useState } from 'react';
import logo from '../assets/logo.png';
import { resolveAssetUrl } from '../services/tauriBridge';

export const CoverRevisionContext = createContext<number>(0);

interface CoverImageProps {
  coverPath?: string | null;
  alt?: string;
  className?: string;
  fallbackClassName?: string;
  logoClassName?: string;
  fallbackIcon?: React.ReactNode;
  lazy?: boolean;
}

export const CoverImage: React.FC<CoverImageProps> = ({
  coverPath,
  alt = '',
  className = 'w-full h-full object-cover',
  fallbackClassName = 'w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1f1811] via-[#130f0b] to-[#112418]',
  logoClassName = 'w-12 h-12 opacity-25 object-contain',
  fallbackIcon,
  lazy = true,
}) => {
  const coverRevision = useContext(CoverRevisionContext);
  const src = resolveAssetUrl(coverPath, coverRevision);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src, coverRevision]);

  if (!src || failed) {
    return (
      <div className={fallbackClassName}>
        {fallbackIcon ?? <img src={logo} alt="" className={logoClassName} />}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={lazy ? 'lazy' : undefined}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
