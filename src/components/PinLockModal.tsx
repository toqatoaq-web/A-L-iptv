import React, { useState } from 'react';
import { Lock, X, ShieldCheck } from 'lucide-react';
import { verifyPinCode } from '../utils/cryptoBackup';

interface PinLockModalProps {
  open: boolean;
  title?: string;
  pinHash?: string;
  pinSalt?: string;
  onSuccess: () => void;
  onCancel: () => void;
}

export const PinLockModal: React.FC<PinLockModalProps> = ({
  open,
  title = 'أدخل الرقم السري (PIN) للمتابعة',
  pinHash,
  pinSalt,
  onSuccess,
  onCancel,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await verifyPinCode(pin.trim(), pinHash, pinSalt);
    if (ok) {
      setPin('');
      setError('');
      onSuccess();
    } else {
      setError('الرقم السري غير صحيح');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl glass-panel border border-slate-700 p-6 space-y-4 text-right"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
              <Lock className="w-5 h-5 text-sky-400" />
            </div>
            <h3 className="font-display text-base font-bold text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setPin('');
              setError('');
              onCancel();
            }}
            className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-400 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <input
            type="password"
            inputMode="numeric"
            maxLength={8}
            autoFocus
            dir="ltr"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="••••"
            className="w-full min-h-[48px] text-center tracking-[0.5em] rounded-xl bg-slate-900/90 border border-slate-700 text-white focus:outline-none focus:border-sky-400"
          />
          {error && <p className="text-xs text-rose-400 mt-1.5">{error}</p>}
        </div>

        <button
          type="submit"
          className="w-full min-h-[44px] rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          <span>فتح القفل</span>
        </button>
      </form>
    </div>
  );
};
