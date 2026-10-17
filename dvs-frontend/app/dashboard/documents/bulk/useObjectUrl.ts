"use client";

import { useEffect, useState } from "react";

/** A temporary address for a File the browser already holds, released when it is no longer shown. */
export function useObjectUrl(file: File | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}
