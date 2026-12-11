'use client';
import { useCallback, useState, type CSSProperties } from 'react';
import { monogram } from './format';
import styles from './CompanyLogo.module.css';

/**
 * Company logo from a third-party CDN, drawn on a fixed light tile so transparent marks read in
 * both themes. The monogram sits underneath: it shows while loading, when there is no logo, and
 * when the image fails (including failures that happen before hydration).
 * Decorative: the company name is always printed next to it.
 */
export function CompanyLogo({
  src,
  company,
  size = 40,
}: {
  src?: string;
  company: string;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  // Catch images that failed before React attached onError.
  const check = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth === 0) setFailed(true);
  }, []);
  const showImage = Boolean(src) && !failed;
  return (
    <span
      className={styles.tile}
      style={{ '--logo-size': `${size}px` } as CSSProperties}
      data-logo={showImage ? 'image' : 'monogram'}
      aria-hidden="true"
    >
      <span className={styles.monogram}>{monogram(company)}</span>
      {showImage && (
        // eslint-disable-next-line @next/next/no-img-element -- remote CDN, no optimiser on this host
        <img
          ref={check}
          className={styles.image}
          src={src}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
