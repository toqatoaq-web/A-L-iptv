import React, { useState, useEffect, useMemo } from 'react';
import {
  UserPlus,
  RefreshCw,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HardDrive,
  Database,
  ShieldCheck,
  Upload,
  Download,
  Globe,
  History,
  Radio,
  Play,
  Pause,
  Plus,
  Zap,
  Shield,
  Layers,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  ArrowUp,
  ArrowDown,
  CalendarClock,
  KeyRound,
  FolderKanban,
} from 'lucide-react';
import type {
  AccountRecord,
  AccountType,
  AppSettings,
  CategoryPreference,
  RadioStation,
} from '../types/iptv';
import { getAccountExpiryInfo } from '../utils/dateUtils';
import { syncM3uAccount, syncXtreamAccount } from '../services/iptvService';
import { syncAccountXmltvEpg } from '../services/epgService';
import { iptvDb } from '../db/indexedDb';
import { useRadioPlayer } from '../context/RadioPlayerContext';
import {
  decryptBackupEnvelope,
  encryptBackupPayload,
  hashPinCode,
  maskSecretString,
} from '../utils/cryptoBackup';

interface SettingsScreenProps {
  accounts: AccountRecord[];
  settings: AppSettings;
  allCategories: string[];
  focusSection?: 'accounts' | 'radio' | null;
  onClearFocusSection?: () => void;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onRefreshData: () => Promise<void>;
  onSwitchAccount: (accountId: string) => Promise<void>;
}

interface StorageStats {
  usageMb: number;
  quotaMb: number;
  liveCount: number;
  movieCount: number;
  seriesCount: number;
  historyCount: number;
  favoritesCount: number;
  epgCount: number;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  accounts,
  settings,
  allCategories,
  focusSection,
  onClearFocusSection,
  onUpdateSettings,
  onRefreshData,
  onSwitchAccount,
}) => {
  const {
    stations: radioStations,
    currentStation,
    status: radioStatus,
    toggleStation,
    saveStation: saveRadioStation,
    deleteStation: deleteRadioStation,
    refreshStations: refreshRadioStations,
  } = useRadioPlayer();

  const radioSectionRef = React.useRef<HTMLElement>(null);

  const [formType, setFormType] = useState<AccountType>('xtream');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [profileName, setProfileName] = useState('');
  const [hostUrl, setHostUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uExpiryInput, setM3uExpiryInput] = useState('');
  const [epgUrlInput, setEpgUrlInput] = useState('');
  const [customUserAgent, setCustomUserAgent] = useState('');
  const [customReferer, setCustomReferer] = useState('');
  const [uploadedFileContent, setUploadedFileContent] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');

  // Radio Station form state
  const [editingRadioId, setEditingRadioId] = useState<string | null>(null);
  const [radioName, setRadioName] = useState('');
  const [radioSubtitle, setRadioSubtitle] = useState('');
  const [radioPrimaryUrl, setRadioPrimaryUrl] = useState('');
  const [radioFallbackUrl, setRadioFallbackUrl] = useState('');

  // Category manager filter
  const [catManagerFilter, setCatManagerFilter] = useState('');

  // Security & Backup state
  const [pinInput, setPinInput] = useState('');
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);

  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [progressMsg, setProgressMsg] = useState<string>('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [workerUrlInput, setWorkerUrlInput] = useState(settings.cloudflareWorkerUrl);
  const [stats, setStats] = useState<StorageStats>({
    usageMb: 0,
    quotaMb: 0,
    liveCount: 0,
    movieCount: 0,
    seriesCount: 0,
    historyCount: 0,
    favoritesCount: 0,
    epgCount: 0,
  });
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const [, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick((v) => v + 1), 60000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (focusSection === 'radio' && radioSectionRef.current) {
      radioSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onClearFocusSection?.();
    }
  }, [focusSection, onClearFocusSection]);

  const loadStats = async () => {
    const s = await iptvDb.getStorageStats();
    setStats(s);
  };

  useEffect(() => {
    loadStats();
  }, [accounts]);

  useEffect(() => {
    setWorkerUrlInput(settings.cloudflareWorkerUrl);
  }, [settings.cloudflareWorkerUrl]);

  const orderedCategories = useMemo(() => {
    const prefs = settings.categoryPreferences || {};
    const merged = new Set<string>([...allCategories, ...Object.keys(prefs)]);
    const list = Array.from(merged).map((name, idx) => ({
      name,
      pref: prefs[name] ?? {
        categoryName: name,
        hidden: false,
        locked: false,
        order: idx,
      },
    }));
    list.sort((a, b) => a.pref.order - b.pref.order || a.name.localeCompare(b.name, 'ar'));
    return list;
  }, [allCategories, settings.categoryPreferences]);

  const visibleManagedCategories = useMemo(() => {
    const q = catManagerFilter.trim().toLowerCase();
    if (!q) return orderedCategories.slice(0, 50);
    return orderedCategories.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 50);
  }, [orderedCategories, catManagerFilter]);

  const updateCategoryPref = async (
    categoryName: string,
    patch: Partial<CategoryPreference>
  ) => {
    const nextPrefs: Record<string, CategoryPreference> = {
      ...(settings.categoryPreferences || {}),
    };
    orderedCategories.forEach((item, idx) => {
      if (!nextPrefs[item.name]) {
        nextPrefs[item.name] = {
          categoryName: item.name,
          hidden: false,
          locked: false,
          order: idx,
        };
      }
    });
    nextPrefs[categoryName] = {
      ...nextPrefs[categoryName],
      ...patch,
      categoryName,
    };
    await onUpdateSettings({ ...settings, categoryPreferences: nextPrefs });
  };

  const moveCategoryOrder = async (categoryName: string, direction: -1 | 1) => {
    const idx = orderedCategories.findIndex((c) => c.name === categoryName);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= orderedCategories.length) return;

    const reordered = [...orderedCategories];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    const nextPrefs: Record<string, CategoryPreference> = {
      ...(settings.categoryPreferences || {}),
    };
    reordered.forEach((item, i) => {
      nextPrefs[item.name] = {
        ...item.pref,
        categoryName: item.name,
        order: i,
      };
    });
    await onUpdateSettings({ ...settings, categoryPreferences: nextPrefs });
  };

  const resetForm = () => {
    setEditingId(null);
    setProfileName('');
    setHostUrl('');
    setUsername('');
    setPassword('');
    setM3uUrl('');
    setM3uExpiryInput('');
    setEpgUrlInput('');
    setCustomUserAgent('');
    setCustomReferer('');
    setUploadedFileContent(null);
    setUploadedFileName('');
  };

  const handleEditAccount = (acc: AccountRecord) => {
    setEditingId(acc.id);
    setFormType(acc.type);
    setProfileName(acc.name);
    setHostUrl(acc.host || '');
    setUsername(acc.username || '');
    setPassword(acc.password || '');
    setM3uUrl(acc.m3uUrl || '');
    setEpgUrlInput(acc.epgUrl || '');
    setCustomUserAgent(acc.customUserAgent || '');
    setCustomReferer(acc.customReferer || '');
    setUploadedFileContent(null);
    setUploadedFileName('');
    if (acc.expDate && acc.expDate > 0) {
      const d = new Date(acc.expDate * 1000);
      setM3uExpiryInput(d.toISOString().slice(0, 10));
    } else {
      setM3uExpiryInput('');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setUploadedFileContent(text);
    setUploadedFileName(file.name);
    if (!profileName.trim()) {
      setProfileName(file.name.replace(/\.(m3u8?|txt)$/i, ''));
    }
  };

  const handleSubmitAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const name = profileName.trim();
    if (!name) {
      setFeedback({ kind: 'err', text: 'يرجى إدخال اسم الحساب' });
      return;
    }

    const existing = editingId ? accounts.find((a) => a.id === editingId) : undefined;
    const id = existing?.id ?? `acc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const isActive = existing ? existing.isActive : true;

    let draft: AccountRecord;

    if (formType === 'xtream') {
      if (!hostUrl.trim() || !username.trim() || !password.trim()) {
        setFeedback({ kind: 'err', text: 'يرجى إكمال رابط الخادم واسم المستخدم وكلمة المرور' });
        return;
      }
      draft = {
        id,
        name,
        type: 'xtream',
        host: hostUrl.trim(),
        username: username.trim(),
        password: password.trim(),
        epgUrl: epgUrlInput.trim() || undefined,
        customUserAgent: customUserAgent.trim() || undefined,
        customReferer: customReferer.trim() || undefined,
        isActive,
        enabledForMerge: existing?.enabledForMerge ?? true,
        createdAt: existing?.createdAt,
        expDate: existing?.expDate,
      };
    } else {
      if (!m3uUrl.trim() && !uploadedFileContent) {
        setFeedback({ kind: 'err', text: 'يرجى إدخال رابط M3U أو رفع ملف قائمة التشغيل' });
        return;
      }
      const optionalExp = m3uExpiryInput
        ? Math.floor(new Date(`${m3uExpiryInput}T23:59:59`).getTime() / 1000)
        : null;

      draft = {
        id,
        name,
        type: 'm3u',
        m3uUrl: m3uUrl.trim() || existing?.m3uUrl,
        epgUrl: epgUrlInput.trim() || undefined,
        customUserAgent: customUserAgent.trim() || undefined,
        customReferer: customReferer.trim() || undefined,
        isActive,
        enabledForMerge: existing?.enabledForMerge ?? true,
        createdAt: existing?.createdAt ?? Math.floor(Date.now() / 1000),
        expDate: optionalExp,
      };
    }

    setSyncingId(id);
    setProgressMsg('جاري الاتصال وجلب القوائم...');
    try {
      await iptvDb.saveAccount(draft);
      if (draft.type === 'xtream') {
        await syncXtreamAccount(draft, settings, setProgressMsg);
      } else {
        await syncM3uAccount(draft, settings, uploadedFileContent ?? undefined, setProgressMsg);
      }
      resetForm();
      await onRefreshData();
      await loadStats();
      setFeedback({ kind: 'ok', text: 'تم حفظ الحساب ومزامنة القنوات بنجاح في IndexedDB' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'حدث خطأ أثناء مزامنة الحساب',
      });
      await onRefreshData();
    } finally {
      setSyncingId(null);
      setProgressMsg('');
    }
  };

  const handleRefreshAccount = async (acc: AccountRecord) => {
    setFeedback(null);
    setSyncingId(acc.id);
    setProgressMsg('جاري تحديث البيانات...');
    try {
      if (acc.type === 'xtream') {
        await syncXtreamAccount(acc, settings, setProgressMsg);
      } else {
        await syncM3uAccount(acc, settings, undefined, setProgressMsg);
      }
      await onRefreshData();
      await loadStats();
      setFeedback({ kind: 'ok', text: `تم تحديث حساب "${acc.name}" بنجاح` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحديث الحساب',
      });
    } finally {
      setSyncingId(null);
      setProgressMsg('');
    }
  };

  const handleSyncAccountEpg = async (acc: AccountRecord) => {
    setFeedback(null);
    setSyncingId(acc.id);
    setProgressMsg(`جاري جلب دليل البرامج (XMLTV) لحساب "${acc.name}"...`);
    try {
      const count = await syncAccountXmltvEpg(acc, settings);
      await onRefreshData();
      await loadStats();
      setFeedback({
        kind: 'ok',
        text:
          count > 0
            ? `تمت مزامنة ${count.toLocaleString('en-US')} برنامج في دليل EPG بنجاح`
            : 'لم يتم العثور على برامج في رابط XMLTV الخاص بهذا الحساب',
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'تعذر مزامنة دليل البرامج XMLTV',
      });
    } finally {
      setSyncingId(null);
      setProgressMsg('');
    }
  };

  const handleToggleAccountMerge = async (acc: AccountRecord) => {
    const nextAcc: AccountRecord = {
      ...acc,
      enabledForMerge: !(acc.enabledForMerge ?? true),
    };
    await iptvDb.saveAccount(nextAcc);
    await onRefreshData();
  };

  const handleDeleteAccount = async (acc: AccountRecord) => {
    await iptvDb.deleteAccount(acc.id);
    if (acc.isActive) {
      const remaining = (await iptvDb.getAccounts()).filter((a) => a.id !== acc.id);
      if (remaining.length > 0) {
        await iptvDb.setActiveAccount(remaining[0].id);
      }
    }
    await onRefreshData();
    await loadStats();
    setFeedback({ kind: 'ok', text: `تم حذف الحساب "${acc.name}"` });
  };

  const resetRadioForm = () => {
    setEditingRadioId(null);
    setRadioName('');
    setRadioSubtitle('');
    setRadioPrimaryUrl('');
    setRadioFallbackUrl('');
  };

  const handleEditRadio = (station: RadioStation) => {
    setEditingRadioId(station.id);
    setRadioName(station.name);
    setRadioSubtitle(station.subtitle);
    setRadioPrimaryUrl(station.primaryUrl);
    setRadioFallbackUrl(station.fallbackUrl);
  };

  const handleSaveRadio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!radioName.trim() || !radioPrimaryUrl.trim()) {
      setFeedback({ kind: 'err', text: 'يرجى إدخال اسم المحطة ورابط البث الأساسي' });
      return;
    }
    const existing = editingRadioId
      ? radioStations.find((s) => s.id === editingRadioId)
      : undefined;

    await saveRadioStation({
      id: existing?.id ?? `radio_${Date.now()}`,
      name: radioName.trim(),
      subtitle: radioSubtitle.trim() || 'بث مباشر',
      primaryUrl: radioPrimaryUrl.trim(),
      fallbackUrl: radioFallbackUrl.trim(),
      isDefault: existing?.isDefault ?? false,
      createdAt: existing?.createdAt ?? Date.now(),
    });
    resetRadioForm();
    setFeedback({ kind: 'ok', text: 'تم حفظ بيانات محطة الراديو بنجاح' });
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pinInput.trim();
    if (!/^\d{4,8}$/.test(trimmed)) {
      setFeedback({ kind: 'err', text: 'يرجى إدخال رقم سري مكوّن من 4 إلى 8 أرقام فقط' });
      return;
    }
    const { hash, salt } = await hashPinCode(trimmed);
    await onUpdateSettings({
      ...settings,
      pinHash: hash,
      pinSalt: salt,
      lockSettingsWithPin: true,
    });
    setPinInput('');
    setFeedback({ kind: 'ok', text: 'تم تفعيل وحفظ الرقم السري (SHA-256) بنجاح' });
  };

  const handleDisablePin = async () => {
    await onUpdateSettings({
      ...settings,
      pinHash: undefined,
      pinSalt: undefined,
      lockSettingsWithPin: false,
    });
    setFeedback({ kind: 'ok', text: 'تم إلغاء قفل الرقم السري' });
  };

  const handleExportBackup = async () => {
    setFeedback(null);
    if (backupPassphrase.trim().length < 4) {
      setFeedback({
        kind: 'err',
        text: 'أدخل كلمة مرور من 4 أحرف على الأقل لتشفير النسخة الاحتياطية',
      });
      return;
    }
    setBackupBusy(true);
    try {
      const payload = await iptvDb.exportBackupPayload();
      const envelope = await encryptBackupPayload(payload, backupPassphrase.trim());
      const blob = new Blob([JSON.stringify(envelope, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `novastream-backup-${new Date().toISOString().slice(0, 10)}.novabackup`;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({
        kind: 'ok',
        text: 'تم تصدير النسخة الاحتياطية المشفرة (AES-256-GCM) بنجاح',
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'تعذر تصدير النسخة الاحتياطية',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (backupPassphrase.trim().length < 4) {
      setFeedback({
        kind: 'err',
        text: 'يرجى كتابة كلمة مرور فك التشفير أولاً قبل اختيار ملف النسخة الاحتياطية',
      });
      return;
    }

    setBackupBusy(true);
    try {
      const raw = await file.text();
      const payload = await decryptBackupEnvelope(raw, backupPassphrase.trim());
      await iptvDb.restoreBackupPayload(payload);
      await refreshRadioStations();
      await onRefreshData();
      await loadStats();
      setFeedback({
        kind: 'ok',
        text: `تمت استعادة ${payload.accounts.length} حساب ومفضلات وإعدادات بنجاح. اضغط "مزامنة" لتحديث القنوات.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'فشل استعادة النسخة الاحتياطية',
      });
    } finally {
      setBackupBusy(false);
    }
  };

  const handleClearMediaCache = async () => {
    await iptvDb.clearMediaCache();
    await onRefreshData();
    await loadStats();
    setFeedback({
      kind: 'ok',
      text: 'تم مسح الكاش المؤقت للقوائم بنجاح مع الاحتفاظ بالحسابات والمحطات الإذاعية والمفضلة',
    });
  };

  const handleClearHistory = async () => {
    await iptvDb.clearWatchHistory();
    await onRefreshData();
    await loadStats();
    setFeedback({ kind: 'ok', text: 'تم مسح سجل المشاهدة ونقاط الاستئناف بنجاح' });
  };

  const handleFullReset = async () => {
    await iptvDb.fullResetDatabase();
    setConfirmResetOpen(false);
    resetForm();
    resetRadioForm();
    await refreshRadioStations();
    await onRefreshData();
    await loadStats();
    setFeedback({ kind: 'ok', text: 'تمت إعادة الضبط الشاملة ومسح جميع البيانات المحلية' });
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 max-w-6xl w-full mx-auto space-y-6">
      {/* Status Banner */}
      {feedback && (
        <div
          className={`rounded-2xl px-4 py-3 border flex items-center justify-between gap-3 text-xs sm:text-sm ${
            feedback.kind === 'ok'
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
              : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {syncingId && progressMsg && (
        <div className="rounded-2xl glass-panel border border-sky-400/40 px-4 py-3 flex items-center gap-3">
          <RefreshCw className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
          <span className="text-xs sm:text-sm text-sky-200">{progressMsg}</span>
        </div>
      )}

      {/* Section 1: Registered Accounts & Expiry Manager */}
      <section className="rounded-3xl glass-panel border border-slate-800/80 p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-sky-400" />
              <span>الحسابات المسجلة وتواريخ الانتهاء</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              أضف اشتراكات Xtream Codes أو قوائم M3U مع دعم دمج السيرفرات ودليل XMLTV وترويسات الطلب المخصصة
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900/90 border border-slate-800 self-start">
            <button
              type="button"
              onClick={() => setFormType('xtream')}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                formType === 'xtream'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Xtream Codes API
            </button>
            <button
              type="button"
              onClick={() => setFormType('m3u')}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                formType === 'm3u'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              قائمة M3U / ملف
            </button>
          </div>
        </div>

        {/* Add / Edit Account Form */}
        <form onSubmit={handleSubmitAccount} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">اسم الحساب</label>
            <input
              type="text"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="مثال: اشتراك المنزل"
              className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          {formType === 'xtream' ? (
            <>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">رابط الخادم (Host URL)</label>
                <input
                  type={settings.privacyHideCredentials ? 'password' : 'url'}
                  dir="ltr"
                  value={hostUrl}
                  onChange={(e) => setHostUrl(e.target.value)}
                  placeholder="http://server.example:8080"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">اسم المستخدم</label>
                <input
                  type={settings.privacyHideCredentials ? 'password' : 'text'}
                  dir="ltr"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="username"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">كلمة المرور</label>
                <input
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>
            </>
          ) : (
            <>
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-300 mb-1.5">رابط قائمة M3U</label>
                <input
                  type={settings.privacyHideCredentials ? 'password' : 'url'}
                  dir="ltr"
                  value={m3uUrl}
                  onChange={(e) => setM3uUrl(e.target.value)}
                  placeholder="http://provider.com/get.php?username=..."
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1.5">تاريخ انتهاء اختياري</label>
                <input
                  type="date"
                  dir="ltr"
                  value={m3uExpiryInput}
                  onChange={(e) => setM3uExpiryInput(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white focus:outline-none focus:border-sky-400"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className="min-h-[44px] px-4 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-dashed border-slate-600 text-xs text-slate-300 inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4 text-sky-400" />
                  <span>
                    {uploadedFileName
                      ? `تم اختيار الملف: ${uploadedFileName}`
                      : 'أو اختر ملف .m3u / .m3u8 من جهازك'}
                  </span>
                  <input
                    type="file"
                    accept=".m3u,.m3u8,.txt"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </>
          )}

          {/* Advanced optional fields: EPG URL, Custom User-Agent, Custom Referer */}
          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-300 mb-1.5">
              رابط دليل البرامج EPG XMLTV (اختياري)
            </label>
            <input
              type="url"
              dir="ltr"
              value={epgUrlInput}
              onChange={(e) => setEpgUrlInput(e.target.value)}
              placeholder="http://provider.com/xmltv.php..."
              className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">User-Agent مخصص (اختياري)</label>
            <input
              type="text"
              dir="ltr"
              value={customUserAgent}
              onChange={(e) => setCustomUserAgent(e.target.value)}
              placeholder="VLC/3.0.18 LibVLC"
              className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Referer مخصص (اختياري)</label>
            <input
              type="text"
              dir="ltr"
              value={customReferer}
              onChange={(e) => setCustomReferer(e.target.value)}
              placeholder="https://referer.example"
              className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={Boolean(syncingId)}
              className="min-h-[44px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-bold text-sm cursor-pointer transition-colors"
            >
              {editingId ? 'حفظ التعديلات والمزامنة' : 'حفظ الحساب ومزامنة القنوات'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm cursor-pointer"
              >
                إلغاء التعديل
              </button>
            )}
          </div>
        </form>

        {/* Saved Accounts Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
          {accounts.length === 0 ? (
            <div className="md:col-span-2 text-center py-8 text-sm text-slate-400 border border-dashed border-slate-800 rounded-2xl">
              لا توجد حسابات مسجلة حالياً. أضف حسابك الأول من النموذج أعلاه.
            </div>
          ) : (
            accounts.map((acc) => {
              const expiry = getAccountExpiryInfo(acc.expDate, acc.createdAt);
              const badgeStyle =
                expiry.status === 'expired'
                  ? 'text-rose-300 bg-rose-500/15 border-rose-400/40'
                  : expiry.status === 'expiring_soon'
                  ? 'text-amber-200 bg-amber-500/15 border-amber-400/40'
                  : 'text-emerald-200 bg-emerald-500/15 border-emerald-400/40';

              const StatusIcon =
                expiry.status === 'expired'
                  ? XCircle
                  : expiry.status === 'expiring_soon'
                  ? AlertTriangle
                  : CheckCircle2;

              const rawAddress = acc.type === 'xtream' ? acc.host : acc.m3uUrl || 'ملف محلي M3U';
              const shownAddress = settings.privacyHideCredentials
                ? maskSecretString(rawAddress)
                : rawAddress;

              return (
                <div
                  key={acc.id}
                  className={`rounded-2xl p-4 border flex flex-col justify-between gap-3 ${
                    acc.isActive
                      ? 'bg-sky-500/10 border-sky-400/40'
                      : 'bg-slate-900/60 border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-display font-bold text-base text-white truncate">
                          {acc.name}
                        </h3>
                        <span className="text-[11px] font-mono-tabular text-sky-300">
                          {acc.type === 'xtream' ? 'Xtream' : 'M3U'}
                        </span>
                        {acc.isActive && (
                          <span className="text-[11px] font-semibold text-emerald-300">
                            · الحساب النشط
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 truncate" dir="ltr">
                        {shownAddress}
                      </p>
                    </div>

                    <div
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 shrink-0 ${badgeStyle}`}
                    >
                      <StatusIcon className="w-3.5 h-3.5" />
                      <span>{expiry.statusLabel}</span>
                    </div>
                  </div>

                  {/* Start Date, Expiry Date, Remaining Time Countdown */}
                  <div className="grid grid-cols-3 gap-2 text-xs bg-slate-950/60 rounded-xl p-2.5 border border-slate-800/80">
                    <div>
                      <span className="block text-[11px] text-slate-400">تاريخ التفعيل</span>
                      <span className="font-semibold text-slate-100">
                        {expiry.startDateFormatted}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-400">تاريخ الانتهاء</span>
                      <span className="font-semibold text-slate-100">
                        {expiry.expiryDateFormatted}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-400">الفترة المتبقية</span>
                      <span className="font-semibold text-sky-300">
                        {expiry.remainingDetail}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 flex-wrap">
                    <span className="font-mono-tabular">
                      قنوات: {acc.channelCount ?? 0} · أفلام: {acc.movieCount ?? 0} · مسلسلات:{' '}
                      {acc.seriesCount ?? 0}
                    </span>
                    <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acc.enabledForMerge ?? true}
                        onChange={() => handleToggleAccountMerge(acc)}
                        className="w-4 h-4 accent-sky-400 cursor-pointer"
                      />
                      <span>دمج بالقائمة الموحدة</span>
                    </label>
                  </div>

                  {/* Account Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
                    {!acc.isActive && (
                      <button
                        type="button"
                        onClick={() => onSwitchAccount(acc.id)}
                        className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer"
                      >
                        تفعيل
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={syncingId === acc.id}
                      onClick={() => handleRefreshAccount(acc)}
                      className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${syncingId === acc.id ? 'animate-spin' : ''}`}
                      />
                      <span>مزامنة</span>
                    </button>
                    {(acc.type === 'xtream' || acc.epgUrl) && (
                      <button
                        type="button"
                        disabled={syncingId === acc.id}
                        onClick={() => handleSyncAccountEpg(acc)}
                        className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CalendarClock className="w-3.5 h-3.5" />
                        <span>مزامنة EPG</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleEditAccount(acc)}
                      className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteAccount(acc)}
                      className="min-h-[40px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-1.5 cursor-pointer mr-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Section 2: Smart Playback Engine, Multi-Source & Auto-Cleanup */}
      <section className="rounded-3xl glass-panel border border-slate-800/80 p-4 sm:p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Layers className="w-5 h-5 text-sky-400" />
            <span>محرك البث الذكي، الدمج والتنظيف التلقائي</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            التحكم في وضع التخزين المؤقت، التبديل التلقائي للسيرفرات الاحتياطية، دمج القوائم وتنقية الأسماء
          </p>
        </div>

        {/* Dynamic Buffer Mode */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, bufferMode: 'fast_zapping' })}
            className={`p-4 rounded-2xl border text-right cursor-pointer transition-colors ${
              settings.bufferMode === 'fast_zapping'
                ? 'bg-sky-500/15 border-sky-400/50'
                : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-bold text-sm text-white flex items-center gap-2">
                <Zap className="w-4 h-4 text-sky-400" />
                <span>وضع السرعة (Fast Zapping Mode)</span>
              </span>
              {settings.bufferMode === 'fast_zapping' && (
                <CheckCircle2 className="w-4 h-4 text-sky-400" />
              )}
            </div>
            <p className="text-xs text-slate-400">
              تقليل الـ Buffer للحد الأدنى لفتح القنوات المباشرة في أجزاء من الثانية مع تقليل التأخير.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, bufferMode: 'stability' })}
            className={`p-4 rounded-2xl border text-right cursor-pointer transition-colors ${
              settings.bufferMode === 'stability'
                ? 'bg-emerald-500/15 border-emerald-400/50'
                : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-bold text-sm text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-emerald-400" />
                <span>وضع الثبات (Stability Mode)</span>
              </span>
              {settings.bufferMode === 'stability' && (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              )}
            </div>
            <p className="text-xs text-slate-400">
              مضاعفة حجم التخزين المؤقت (Buffer) لمنع التقطيع تماماً عند ضعف أو تذبذب الإنترنت.
            </p>
          </button>
        </div>

        {/* Toggle grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-white">
                التبديل التلقائي للسيرفر الاحتياطي (Auto-Failover)
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                البحث التلقائي عن جودة بديلة أو سيرفر آخر عند التوقف لأكثر من 3 ثوانٍ
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoFailover}
              onChange={(e) =>
                onUpdateSettings({ ...settings, autoFailover: e.target.checked })
              }
              className="w-5 h-5 accent-sky-400 shrink-0 cursor-pointer"
            />
          </label>

          <label className="p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-white">
                تنظيف أسماء القنوات تلقائياً (Auto-Cleanup)
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                حذف البادئات والرموز المزعجة مثل |AR| و VIP و ### لترتيب وعرض احترافي
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoCleanNames}
              onChange={(e) =>
                onUpdateSettings({ ...settings, autoCleanNames: e.target.checked })
              }
              className="w-5 h-5 accent-sky-400 shrink-0 cursor-pointer"
            />
          </label>

          <label className="p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-white">
                دمج جميع القوائم والحسابات (Multi-Playlist Merging)
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                عرض قنوات وأفلام جميع الاشتراكات المفعّلة في واجهة واحدة مع إمكانية التصفية
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.mergeAllAccounts}
              onChange={async (e) => {
                await onUpdateSettings({ ...settings, mergeAllAccounts: e.target.checked });
                await onRefreshData();
              }}
              className="w-5 h-5 accent-sky-400 shrink-0 cursor-pointer"
            />
          </label>

          <label className="p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-sm font-semibold text-white">
                تحديث صامت في الخلفية (Silent Background Sync)
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                تحديث القوائم القديمة بصمت في الخلفية بدون تجميد الواجهة عند التشغيل
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.silentBackgroundSync}
              onChange={(e) =>
                onUpdateSettings({ ...settings, silentBackgroundSync: e.target.checked })
              }
              className="w-5 h-5 accent-sky-400 shrink-0 cursor-pointer"
            />
          </label>
        </div>
      </section>

      {/* Section 3: Category Manager */}
      <section className="rounded-3xl glass-panel border border-slate-800/80 p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
              <FolderKanban className="w-5 h-5 text-indigo-400" />
              <span>إدارة وتنظيم التصنيفات (Category Manager)</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              تحكم في إخفاء أو إظهار الأقسام، إعادة ترتيب أولويتها، أو قفلها برقم سري (PIN)
            </p>
          </div>

          <input
            type="search"
            value={catManagerFilter}
            onChange={(e) => setCatManagerFilter(e.target.value)}
            placeholder="بحث في التصنيفات..."
            className="sm:w-64 min-h-[42px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
          />
        </div>

        {orderedCategories.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-400 border border-dashed border-slate-800 rounded-2xl">
            قم بمزامنة حساب أولاً ليتم عرض التصنيفات المتاحة هنا.
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
            {visibleManagedCategories.map(({ name, pref }) => (
              <div
                key={name}
                className="px-3 py-2 rounded-xl bg-slate-900/65 border border-slate-800 flex items-center justify-between gap-2"
              >
                <span
                  className={`text-xs sm:text-sm font-medium truncate ${
                    pref.hidden ? 'text-slate-500 line-through' : 'text-white'
                  }`}
                >
                  {name}
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveCategoryOrder(name, -1)}
                    className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
                    title="تحريك لأعلى"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveCategoryOrder(name, 1)}
                    className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center cursor-pointer"
                    title="تحريك لأسفل"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateCategoryPref(name, { hidden: !pref.hidden })}
                    className={`min-h-[36px] px-2.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer ${
                      pref.hidden
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                    title={pref.hidden ? 'إظهار التصنيف' : 'إخفاء التصنيف'}
                  >
                    {pref.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{pref.hidden ? 'مخفي' : 'ظاهر'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!settings.pinHash) {
                        setFeedback({
                          kind: 'err',
                          text: 'يرجى تعيين الرقم السري (PIN) من قسم الأمان أدناه قبل قفل التصنيفات',
                        });
                        return;
                      }
                      updateCategoryPref(name, { locked: !pref.locked });
                    }}
                    className={`min-h-[36px] px-2.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer ${
                      pref.locked
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                    title={pref.locked ? 'إلغاء القفل' : 'قفل بالرقم السري'}
                  >
                    {pref.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{pref.locked ? 'مقفل' : 'مفتوح'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 4: Pro Security, Privacy Masking & Encrypted Backup */}
      <section className="rounded-3xl glass-panel border border-slate-800/80 p-4 sm:p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-amber-400" />
            <span>الأمان المتقدم، الخصوصية والنسخ الاحتياطي المشفر</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            حماية الإعدادات والأقسام برقم سري مشفر، إخفاء بيانات السيرفرات، وتصدير/استعادة نسخة احتياطية مشفرة بتقنية AES-256-GCM
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* PIN Lock & Privacy */}
          <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-4 space-y-4">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-sm font-semibold text-white">
                  وضع الخصوصية (Privacy Masking)
                </div>
                <div className="text-xs text-slate-400">
                  إخفاء روابط الخوادم وكلمات المرور وقوائم M3U في الواجهة
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.privacyHideCredentials}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    privacyHideCredentials: e.target.checked,
                  })
                }
                className="w-5 h-5 accent-amber-400 shrink-0 cursor-pointer"
              />
            </label>

            <div className="pt-3 border-t border-slate-800 space-y-3">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-sky-400" />
                <span>قفل الرقابة الأبوية والإعدادات (PIN Lock)</span>
              </div>

              {settings.pinHash ? (
                <div className="space-y-3">
                  <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                    <span>طلب الرقم السري عند فتح صفحة الإعدادات</span>
                    <input
                      type="checkbox"
                      checked={settings.lockSettingsWithPin}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          lockSettingsWithPin: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-sky-400 cursor-pointer"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleDisablePin}
                    className="min-h-[40px] px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-xs font-semibold cursor-pointer"
                  >
                    إلغاء وتصفير الرقم السري
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSetPin} className="flex items-center gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    dir="ltr"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="أدخل 4 أرقام (مثال: 1234)"
                    className="flex-1 min-h-[44px] rounded-xl bg-slate-950/80 border border-slate-700 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    className="min-h-[44px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer shrink-0"
                  >
                    تفعيل القفل
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* AES-256 Encrypted Backup & Restore */}
          <div className="rounded-2xl bg-slate-900/60 border border-slate-800 p-4 space-y-3">
            <div className="text-sm font-semibold text-white">
              نسخ احتياطي واستعادة مشفرة (AES-256-GCM)
            </div>
            <p className="text-xs text-slate-400">
              يصدر ملفاً مشفراً يحتوي على الحسابات والمفضلة ومحطات الراديو وإعدادات التصنيفات لنقلها بأمان إلى أي جهاز آخر.
            </p>
            <input
              type="password"
              value={backupPassphrase}
              onChange={(e) => setBackupPassphrase(e.target.value)}
              placeholder="كلمة مرور التشفير / فك التشفير..."
              className="w-full min-h-[44px] rounded-xl bg-slate-950/80 border border-slate-700 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={backupBusy}
                onClick={handleExportBackup}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>تصدير نسخة مشفرة</span>
              </button>

              <label className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-4 h-4 text-sky-400" />
                <span>استعادة من ملف (.novabackup)</span>
                <input
                  type="file"
                  accept=".novabackup,.json"
                  onChange={handleRestoreBackup}
                  disabled={backupBusy}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* Section 5: Live Radio Stations Manager */}
      <section
        ref={radioSectionRef}
        id="radio-manager"
        className="rounded-3xl glass-panel border border-slate-800/80 p-4 sm:p-6 space-y-5"
      >
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Radio className="w-5 h-5 text-sky-400" />
            <span>إدارة محطات الراديو المباشرة</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            تعديل الروابط الأساسية والاحتياطية لإذاعة القرآن الكريم ونجوم إف إم أو إضافة محطات جديدة تعمل بالخلفية مع إعادة الاتصال التلقائي
          </p>
        </div>

        <form onSubmit={handleSaveRadio} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">اسم المحطة</label>
            <input
              type="text"
              value={radioName}
              onChange={(e) => setRadioName(e.target.value)}
              placeholder="مثال: إذاعة القرآن الكريم"
              className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">الوصف المختصر</label>
            <input
              type="text"
              value={radioSubtitle}
              onChange={(e) => setRadioSubtitle(e.target.value)}
              placeholder="مثال: مباشر - القاهرة"
              className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">رابط البث الأساسي (Primary)</label>
            <input
              type="url"
              dir="ltr"
              value={radioPrimaryUrl}
              onChange={(e) => setRadioPrimaryUrl(e.target.value)}
              placeholder="https://stream.example.com/radio.mp3"
              className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1.5">الرابط الاحتياطي (Fallback)</label>
            <input
              type="url"
              dir="ltr"
              value={radioFallbackUrl}
              onChange={(e) => setRadioFallbackUrl(e.target.value)}
              placeholder="https://backup.example.com/stream.m3u8"
              className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{editingRadioId ? 'حفظ تعديل المحطة' : 'إضافة محطة راديو'}</span>
            </button>
            {editingRadioId && (
              <button
                type="button"
                onClick={resetRadioForm}
                className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm cursor-pointer"
              >
                إلغاء التعديل
              </button>
            )}
          </div>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {radioStations.map((station) => {
            const isPlayingThis =
              currentStation?.id === station.id &&
              (radioStatus === 'playing' ||
                radioStatus === 'connecting' ||
                radioStatus === 'reconnecting');

            return (
              <div
                key={station.id}
                className="rounded-2xl p-4 bg-slate-900/60 border border-slate-800 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display font-bold text-sm sm:text-base text-white truncate">
                      {station.name}
                    </h3>
                    <p className="text-xs text-slate-400">{station.subtitle}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleStation(station)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 ${
                      isPlayingThis
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 text-sky-300'
                    }`}
                  >
                    {isPlayingThis ? (
                      <>
                        <Pause className="w-3.5 h-3.5 fill-current" />
                        <span>إيقاف</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>تجربة</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="text-[11px] text-slate-400 space-y-1 bg-slate-950/60 rounded-xl p-2.5 border border-slate-800/80" dir="ltr">
                  <div className="truncate">
                    <span className="text-sky-400">Primary:</span>{' '}
                    {settings.privacyHideCredentials
                      ? maskSecretString(station.primaryUrl)
                      : station.primaryUrl}
                  </div>
                  <div className="truncate">
                    <span className="text-emerald-400">Fallback:</span>{' '}
                    {station.fallbackUrl
                      ? settings.privacyHideCredentials
                        ? maskSecretString(station.fallbackUrl)
                        : station.fallbackUrl
                      : '—'}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleEditRadio(station)}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>تعديل الروابط</span>
                  </button>
                  {!station.isDefault && (
                    <button
                      type="button"
                      onClick={() => deleteRadioStation(station.id)}
                      className="min-h-[40px] px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-1.5 cursor-pointer mr-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 6: Cache & Storage Manager */}
      <section className="rounded-3xl glass-panel border border-slate-800/80 p-4 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-emerald-400" />
            <span>إدارة الكاش والتخزين المحلي (IndexedDB)</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            تُخزن القوائم ودليل البرامج محلياً على جهازك لسرعة تصفح فائقة وبدون استهلاك باندويث الخادم
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-3">
            <span className="text-[11px] text-slate-400 block">المساحة المستخدمة</span>
            <span className="font-mono-tabular text-lg font-bold text-sky-300">
              {stats.usageMb.toFixed(2)} MB
            </span>
          </div>
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-3">
            <span className="text-[11px] text-slate-400 block">القنوات</span>
            <span className="font-mono-tabular text-lg font-bold text-white">
              {stats.liveCount.toLocaleString('en-US')}
            </span>
          </div>
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-3">
            <span className="text-[11px] text-slate-400 block">الأفلام</span>
            <span className="font-mono-tabular text-lg font-bold text-white">
              {stats.movieCount.toLocaleString('en-US')}
            </span>
          </div>
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-3">
            <span className="text-[11px] text-slate-400 block">المسلسلات</span>
            <span className="font-mono-tabular text-lg font-bold text-white">
              {stats.seriesCount.toLocaleString('en-US')}
            </span>
          </div>
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-3">
            <span className="text-[11px] text-slate-400 block">برامج EPG</span>
            <span className="font-mono-tabular text-lg font-bold text-emerald-300">
              {stats.epgCount.toLocaleString('en-US')}
            </span>
          </div>
          <div className="rounded-2xl bg-slate-900/70 border border-slate-800 p-3">
            <span className="text-[11px] text-slate-400 block">سجل المشاهدة</span>
            <span className="font-mono-tabular text-lg font-bold text-white">
              {stats.historyCount.toLocaleString('en-US')}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={handleClearMediaCache}
            className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Database className="w-4 h-4 text-sky-400" />
            <span>مسح الكاش (مع بقاء الحسابات والراديو والمفضلة)</span>
          </button>

          <button
            type="button"
            onClick={handleClearHistory}
            className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <History className="w-4 h-4 text-amber-300" />
            <span>مسح سجل المشاهدة</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="min-h-[44px] px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>إعادة ضبط شاملة</span>
          </button>
        </div>

        {confirmResetOpen && (
          <div className="rounded-2xl bg-rose-950/50 border border-rose-500/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs sm:text-sm text-rose-100">
              تحذير: سيؤدي هذا الإجراء إلى حذف جميع الحسابات والقوائم والمفضلة وسجل المشاهدة نهائياً من المتصفح.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleFullReset}
                className="min-h-[40px] px-4 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs cursor-pointer"
              >
                تأكيد المسح الشامل
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-800 text-slate-200 text-xs cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Section 7: Connection & Proxy Settings */}
      <section className="rounded-3xl glass-panel border border-slate-800/80 p-4 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-sky-400" />
            <span>إعدادات الاتصال والبروكسي</span>
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            البث المرئي يتصل مباشرة بسيرفر IPTV الخاص بك (0 بايت استهلاك لباندويث Vercel). البروكسي مقتصر على جلب البيانات النصية فقط.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                proxyMode: 'direct_with_vercel_proxy',
              })
            }
            className={`p-4 rounded-2xl border text-right cursor-pointer transition-colors ${
              settings.proxyMode === 'direct_with_vercel_proxy'
                ? 'bg-sky-500/15 border-sky-400/50'
                : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-bold text-sm text-white">
                اتصال مباشر + بروكسي Vercel للبيانات النصية
              </span>
              {settings.proxyMode === 'direct_with_vercel_proxy' && (
                <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
              )}
            </div>
            <p className="text-xs text-slate-400">
              يحاول الاتصال المباشر أولاً ثم يستخدم /api/proxy لجلب نصوص M3U و JSON و XMLTV فقط لتخطي CORS.
            </p>
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                proxyMode: 'cloudflare_worker',
              })
            }
            className={`p-4 rounded-2xl border text-right cursor-pointer transition-colors ${
              settings.proxyMode === 'cloudflare_worker'
                ? 'bg-sky-500/15 border-sky-400/50'
                : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-bold text-sm text-white">
                Cloudflare Worker مخصص
              </span>
              {settings.proxyMode === 'cloudflare_worker' && (
                <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
              )}
            </div>
            <p className="text-xs text-slate-400">
              توجيه طلبات البيانات (ويمكن استخدامه في المشغل لتمرير بث HTTP) عبر رابط Worker خاص بك.
            </p>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 pt-1">
          <div className="flex-1">
            <label className="block text-xs text-slate-300 mb-1.5 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-sky-400" />
              <span>رابط Cloudflare Worker (اختياري)</span>
            </label>
            <input
              type="url"
              dir="ltr"
              value={workerUrlInput}
              onChange={(e) => setWorkerUrlInput(e.target.value)}
              placeholder="https://my-iptv-proxy.workers.dev"
              className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                cloudflareWorkerUrl: workerUrlInput.trim(),
              })
            }
            className="min-h-[44px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm cursor-pointer shrink-0"
          >
            حفظ رابط Worker
          </button>
        </div>
      </section>
    </div>
  );
};
