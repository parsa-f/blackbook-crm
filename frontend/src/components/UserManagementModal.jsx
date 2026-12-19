import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Users,
  Shield,
  UserPlus,
  KeyRound,
  Trash2,
  Lock,
  Unlock,
  CheckCircle2,
  Ban,
  Eye,
  EyeOff,
  Activity,
  RefreshCw,
} from 'lucide-react';
import {
  fetchUsers,
  createUser,
  updateUser,
  resetUserPassword,
  deleteUser,
  fetchAuditLogs,
} from '../api';
import { formatPersianDate } from '../utils/format';

const ACTION_LABELS = {
  login_success: { label: 'ورود موفق', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  login_failed: { label: 'ورود ناموفق', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  login_blocked_inactive: { label: 'ورود مسدود (غیرفعال)', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  password_changed: { label: 'تغییر رمز عبور', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  user_created: { label: 'ساخت کاربر', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  user_updated: { label: 'ویرایش کاربر', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  user_password_reset: { label: 'بازنشانی رمز', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  user_deleted: { label: 'حذف کاربر', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  full_backup_exported: { label: 'دانلود بکاپ کامل', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  business_deleted: { label: 'حذف مشتری', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
};

export default function UserManagementModal({ isOpen, onClose, currentUser }) {
  const [tab, setTab] = useState('users'); // 'users' | 'logs'
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  // Create user form
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('user');
  const [showPassword, setShowPassword] = useState(false);
  const [creating, setCreating] = useState(false);

  // Reset password inline
  const [resetTargetId, setResetTargetId] = useState(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'users') {
        const data = await fetchUsers();
        setUsers(data);
      } else {
        const data = await fetchAuditLogs(100);
        setLogs(data);
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در دریافت اطلاعات.');
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    if (isOpen) {
      setNotice(null);
      setError(null);
      setResetTargetId(null);
      setConfirmDeleteId(null);
      loadData();
    }
  }, [isOpen, loadData]);

  if (!isOpen) return null;

  const showSuccess = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setCreating(true);
    setError(null);
    try {
      await createUser({
        username: username.trim().toLowerCase(),
        full_name: fullName.trim() || null,
        password,
        role,
      });
      setUsername('');
      setFullName('');
      setPassword('');
      setRole('user');
      showSuccess('کاربر جدید با موفقیت ساخته شد.');
      await loadData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در ایجاد کاربر.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (u) => {
    setError(null);
    try {
      await updateUser(u.id, { is_active: !u.is_active });
      showSuccess(`وضعیت کاربر ${u.username} تغییر کرد.`);
      await loadData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در تغییر وضعیت کاربر.');
    }
  };

  const handleToggleRole = async (u) => {
    setError(null);
    const nextRole = u.role === 'admin' ? 'user' : 'admin';
    try {
      await updateUser(u.id, { role: nextRole });
      showSuccess(`سطح دسترسی ${u.username} به ${nextRole === 'admin' ? 'مدیر' : 'کاربر'} تغییر یافت.`);
      await loadData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در تغییر سطح دسترسی.');
    }
  };

  const handleUnlock = async (u) => {
    setError(null);
    try {
      await updateUser(u.id, { unlock: true });
      showSuccess(`قفل حساب ${u.username} باز شد.`);
      await loadData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در رفع قفل حساب.');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTargetId || !resetNewPassword) return;
    setError(null);
    try {
      await resetUserPassword(resetTargetId, resetNewPassword);
      setResetTargetId(null);
      setResetNewPassword('');
      showSuccess('رمز عبور کاربر با موفقیت بازنشانی شد و نشست‌های قبلی او باطل گردید.');
      await loadData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در بازنشانی رمز عبور.');
    }
  };

  const handleDelete = async (userId) => {
    setError(null);
    try {
      await deleteUser(userId);
      setConfirmDeleteId(null);
      showSuccess('کاربر حذف شد.');
      await loadData();
    } catch (err) {
      setError(err.response?.data?.detail || 'خطا در حذف کاربر.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-semibold text-zinc-100 text-sm">پنل مدیریت کاربران و امنیت</h2>
              <p className="text-[11px] text-zinc-500">تعریف کاربر جدید، مدیریت دسترسی‌ها و رصد رویدادهای امنیتی</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-200 p-1.5 rounded-lg hover:bg-zinc-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-2.5 bg-zinc-950/50">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTab('users')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                tab === 'users'
                  ? 'bg-blue-600/20 border border-blue-500/40 text-blue-300'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              کاربران سیستم ({users.length})
            </button>
            <button
              onClick={() => setTab('logs')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                tab === 'logs'
                  ? 'bg-blue-600/20 border border-blue-500/40 text-blue-300'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              لاگ‌های امنیتی
            </button>
          </div>
          <button
            onClick={loadData}
            disabled={loading}
            title="بروزرسانی"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-200">
              {notice}
            </div>
          )}

          {tab === 'users' ? (
            <>
              {/* Create New User Form */}
              <form
                onSubmit={handleCreateUser}
                className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-4 space-y-3"
              >
                <h3 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-blue-400" />
                  تعریف کاربر جدید
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">نام کاربری (انگلیسی)</label>
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="ali_rezaei"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 text-left font-mono focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">نام و نام خانوادگی (اختیاری)</label>
                    <input
                      type="text"
                      placeholder="مثلاً: علی رضایی"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">رمز عبور (حداقل ۸ کاراکتر)</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        dir="ltr"
                        placeholder="••••••••"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-xl border border-zinc-700 bg-zinc-900 pl-8 pr-3 py-2 text-xs text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                      >
                        {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">نقش دسترسی</label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="user">کاربر عادی (فروش / پیگیری)</option>
                      <option value="admin">مدیر سیستم (ادمین)</option>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={creating || !username.trim() || password.length < 8}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white transition"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {creating ? 'در حال ساخت...' : 'ساخت کاربر'}
                  </button>
                </div>
              </form>

              {/* Users List */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-400">لیست حساب‌های کاربری</h3>
                {users.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  const isLocked = u.locked_until && new Date(u.locked_until) > new Date();
                  return (
                    <div
                      key={u.id}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-xl border flex items-center justify-center text-xs font-bold shrink-0 ${
                              u.role === 'admin'
                                ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                                : 'bg-blue-500/15 border-blue-500/30 text-blue-300'
                            }`}
                          >
                            {u.username.slice(0, 1).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-medium text-zinc-100 font-mono" dir="ltr">
                                {u.username}
                              </span>
                              {u.full_name && (
                                <span className="text-xs text-zinc-400">({u.full_name})</span>
                              )}
                              {isSelf && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                                  شما
                                </span>
                              )}
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded border ${
                                  u.role === 'admin'
                                    ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                                    : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                                }`}
                              >
                                {u.role === 'admin' ? 'ادمین' : 'کاربر'}
                              </span>
                              {!u.is_active && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-rose-300">
                                  غیرفعال
                                </span>
                              )}
                              {isLocked && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-200">
                                  قفل‌شده
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              آخرین ورود: {u.last_login_at ? formatPersianDate(u.last_login_at) : 'هنوز وارد نشده'}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isLocked && (
                            <button
                              onClick={() => handleUnlock(u)}
                              title="رفع قفل حساب"
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/15 px-2 py-1 text-[11px] text-amber-300 hover:bg-amber-500/25"
                            >
                              <Unlock className="w-3 h-3" />
                              رفع قفل
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setResetTargetId(resetTargetId === u.id ? null : u.id);
                              setResetNewPassword('');
                            }}
                            title="تغییر رمز عبور"
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-700"
                          >
                            <KeyRound className="w-3 h-3" />
                            رمز جدید
                          </button>

                          {!isSelf && (
                            <>
                              <button
                                onClick={() => handleToggleRole(u)}
                                title="تغییر نقش ادمین/کاربر"
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:border-zinc-700"
                              >
                                <Shield className="w-3 h-3" />
                                {u.role === 'admin' ? 'کاربر کن' : 'ادمین کن'}
                              </button>
                              <button
                                onClick={() => handleToggleActive(u)}
                                title={u.is_active ? 'غیرفعال کردن حساب' : 'فعال کردن حساب'}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] ${
                                  u.is_active
                                    ? 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-amber-300'
                                    : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                }`}
                              >
                                {u.is_active ? <Ban className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                                {u.is_active ? 'مسدود' : 'فعال'}
                              </button>
                              {confirmDeleteId === u.id ? (
                                <div className="flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-0.5">
                                  <button
                                    onClick={() => handleDelete(u.id)}
                                    className="text-[11px] text-rose-300 hover:text-rose-200 font-medium"
                                  >
                                    حذف؟
                                  </button>
                                  <button
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="text-zinc-400 hover:text-zinc-200"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => setConfirmDeleteId(u.id)}
                                  title="حذف کاربر"
                                  className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-500 hover:text-rose-400"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {resetTargetId === u.id && (
                        <form
                          onSubmit={handleResetPassword}
                          className="flex items-center gap-2 pt-2 border-t border-zinc-800/80"
                        >
                          <Lock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          <input
                            type="password"
                            dir="ltr"
                            placeholder="رمز عبور جدید (حداقل ۸ کاراکتر)"
                            value={resetNewPassword}
                            onChange={(e) => setResetNewPassword(e.target.value)}
                            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 text-left focus:border-blue-500 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={resetNewPassword.length < 8}
                            className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3 py-1.5 text-xs font-medium text-white"
                          >
                            ثبت رمز
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="space-y-2">
              {logs.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-8">هنوز رویداد امنیتی ثبت نشده است.</p>
              ) : (
                logs.map((log) => {
                  const cfg = ACTION_LABELS[log.action] || {
                    label: log.action,
                    cls: 'bg-zinc-800 text-zinc-300 border-zinc-700',
                  };
                  return (
                    <div
                      key={log.id}
                      className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[10px] px-2 py-0.5 rounded-md border ${cfg.cls}`}>
                            {cfg.label}
                          </span>
                          {log.username && (
                            <span className="text-xs font-mono text-zinc-200" dir="ltr">
                              {log.username}
                            </span>
                          )}
                          {log.ip_address && (
                            <span className="text-[11px] font-mono text-zinc-500" dir="ltr">
                              {log.ip_address}
                            </span>
                          )}
                        </div>
                        {log.detail && <p className="text-xs text-zinc-400">{log.detail}</p>}
                      </div>
                      <span className="text-[11px] text-zinc-500 shrink-0">
                        {formatPersianDate(log.created_at)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
