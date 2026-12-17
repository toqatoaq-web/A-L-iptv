import { useEffect, useState } from 'react';
import { getArabicClockSnapshot, type ArabicClockSnapshot } from '../utils/dateUtils';

export function useArabicClock(): ArabicClockSnapshot {
  const [snapshot, setSnapshot] = useState<ArabicClockSnapshot>(() => getArabicClockSnapshot());

  useEffect(() => {
    const interval = window.setInterval(() => {
      setSnapshot(getArabicClockSnapshot());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  return snapshot;
}
