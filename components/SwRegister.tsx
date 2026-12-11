'use client';
// Registers the service worker (offline support). Same-origin /sw.js only; the Trusted Types policy allows exactly this URL.
import { useEffect } from 'react';

export default function SwRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* offline support is optional */ });
  }, []);
  return null;
}
