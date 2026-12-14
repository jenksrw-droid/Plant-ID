import { useEffect, useState, type ReactNode } from 'react';
import { fetchPrivateImageBlobUrl } from '../utils/apiClient.ts';

interface AuthImageProps {
  src: string;
  alt: string;
  className?: string;
  fallback?: ReactNode;
}

export function AuthImage({ src, alt, className, fallback }: AuthImageProps) {
  const isPrivateUpload = src.startsWith('/uploads/');
  const [resolvedSrc, setResolvedSrc] = useState<string>(isPrivateUpload ? '' : src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src) {
      setResolvedSrc('');
      setFailed(true);
      return;
    }

    if (!isPrivateUpload) {
      setResolvedSrc(src);
      setFailed(false);
      return;
    }

    const controller = new AbortController();
    let objectUrl = '';
    setFailed(false);

    fetchPrivateImageBlobUrl(src, controller.signal)
      .then((url) => {
        if (controller.signal.aborted) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setResolvedSrc(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFailed(true);
        }
      });

    return () => {
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src, isPrivateUpload]);

  if (failed || !resolvedSrc) {
    return fallback ? <>{fallback}</> : null;
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
