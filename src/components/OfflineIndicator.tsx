import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-3 left-3 z-50 rounded-xl bg-amber-500/95 text-slate-950 px-3.5 py-2 text-xs font-bold shadow-xl flex items-center gap-2">
      <WifiOff className="w-4 h-4" />
      <span>وضع عدم الاتصال — يتم عرض القوائم المخزنة محلياً</span>
    </div>
  );
};
