import React from 'react';
import {
  CalendarCheck,
  PhoneOutgoing,
  Users,
  PhoneCall,
  Plus,
  Sun,
  Moon,
  Settings,
  BookOpen,
  Lock,
  MessageSquare,
} from 'lucide-react';
import { APP_VERSION } from '../version';

export default function SoftDesktopRail({
  queueMode,
  stats,
  teamChatUnread = 0,
  realtimeStatus = 'offline',
  theme = 'dark',
  onToggleTheme,
  onChangeQueueMode,
  onOpenQuickAdd,
  onOpenPowerDialer,
  onOpenSettings,
  onLockApp,
}) {
  const isContactsActive =
    queueMode === 'all' || queueMode === 'pool' || queueMode === 'phonebook';
  const myDayCount = stats?.my_day_count || 0;
  const overdueCount = stats?.overdue_count || 0;
  const uncontactedCount = stats?.uncontacted_count || 0;
  const totalContactsCount =
    (stats?.total_businesses || 0) +
    (stats?.pool_count || 0) +
    (stats?.phonebook_count || 0);

  const navItems = [
    {
      key: 'my_day',
      label: 'امروز',
      icon: CalendarCheck,
      active: queueMode === 'my_day',
      badge: myDayCount > 0 ? myDayCount : null,
      badgeTone: overdueCount > 0 ? 'rose' : 'amber',
      onClick: () => onChangeQueueMode('my_day'),
    },
    {
      key: 'uncontacted',
      label: 'صف تماس',
      icon: PhoneOutgoing,
      active: queueMode === 'uncontacted',
      badge: uncontactedCount > 0 ? uncontactedCount : null,
      badgeTone: 'neutral',
      onClick: () => onChangeQueueMode('uncontacted'),
    },
    {
      key: 'contacts',
      label: 'مخاطبین',
      icon: Users,
      active: isContactsActive,
      badge: totalContactsCount > 0 ? (totalContactsCount > 999 ? '999+' : totalContactsCount) : null,
      badgeTone: 'neutral',
      onClick: () => onChangeQueueMode(isContactsActive ? queueMode : 'all'),
    },
    {
      key: 'chat',
      label: 'چت',
      icon: MessageSquare,
      active: queueMode === 'chat',
      badge: teamChatUnread > 0 ? teamChatUnread : null,
      badgeTone: 'rose',
      onClick: () => onChangeQueueMode('chat'),
    },
  ];

  return (
    <nav
      aria-label="ناوبری اصلی"
      className="hidden md:flex flex-col items-center justify-between w-[72px] shrink-0 h-[100dvh] py-4 px-2 bg-zinc-900/60 border-l border-zinc-800/70 select-none z-20"
    >
      {/* Top: App Mark & Primary Destinations */}
      <div className="flex flex-col items-center gap-4 w-full">
        {/* Brand Emblem + Live Connection Dot + Version */}
        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeQueueMode('my_day')}
            title={`دفترچه سیاه v${APP_VERSION} — ${
              realtimeStatus === 'connected'
                ? 'اتصال زنده برقرار است'
                : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting'
                ? 'در حال اتصال مجدد...'
                : 'حالت آفلاین'
            }`}
            className="relative w-11 h-11 rounded-2xl bg-zinc-950/80 border border-zinc-800/80 flex items-center justify-center text-zinc-100 hover:scale-[1.03] active:scale-[0.98] transition shadow-sm"
          >
            <BookOpen className="w-5 h-5 text-blue-400" />
            <span
              className={`absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-zinc-900 ${
                realtimeStatus === 'connected'
                  ? 'bg-emerald-400'
                  : realtimeStatus === 'reconnecting' || realtimeStatus === 'connecting'
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-zinc-600'
              }`}
            />
          </button>
          <span dir="ltr" className="text-[9px] font-mono text-zinc-500">
            v{APP_VERSION}
          </span>
        </div>

        {/* Quick Add Primary Pill */}
        {onOpenQuickAdd && (
          <button
            type="button"
            onClick={onOpenQuickAdd}
            title="ثبت مشتری جدید (Ctrl+N)"
            className="w-11 h-11 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center shadow-md shadow-blue-950/30 active:scale-95 transition"
          >
            <Plus className="w-5 h-5" />
          </button>
        )}

        <div className="w-7 h-px bg-zinc-800/80" />

        {/* Navigation Destinations */}
        <div className="flex flex-col items-center gap-1.5 w-full">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                title={item.label}
                className={`relative w-full flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-2xl text-[10px] font-medium transition ${
                  item.active
                    ? 'bg-blue-500/15 text-blue-400 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/50'
                }`}
              >
                <div className="relative">
                  <Icon className="w-[19px] h-[19px]" />
                  {item.badge !== null && (
                    <span
                      className={`absolute -top-1.5 -left-2.5 min-w-[16px] h-[16px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center leading-none ${
                        item.badgeTone === 'rose'
                          ? 'bg-rose-500 text-white'
                          : item.badgeTone === 'amber'
                          ? 'bg-amber-500 text-zinc-950'
                          : 'bg-zinc-800 text-zinc-300 border border-zinc-700/70'
                      }`}
                    >
                      {typeof item.badge === 'number' && item.badge > 99
                        ? '99+'
                        : item.badge}
                    </span>
                  )}
                </div>
                <span className="truncate max-w-full leading-tight">{item.label}</span>
              </button>
            );
          })}

          {onOpenPowerDialer && (
            <button
              type="button"
              onClick={onOpenPowerDialer}
              title="تماس پیاپی (Power Dialer)"
              className="w-full flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-2xl text-[10px] font-medium text-emerald-400 hover:bg-emerald-500/12 transition"
            >
              <PhoneCall className="w-[19px] h-[19px]" />
              <span className="truncate max-w-full leading-tight">تماس</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom: Lock, Theme & Settings */}
      <div className="flex flex-col items-center gap-2 w-full">
        {onLockApp && (
          <button
            type="button"
            onClick={onLockApp}
            title="قفل کردن سریع برنامه با پین"
            aria-label="قفل کردن برنامه"
            className="w-10 h-10 rounded-2xl flex items-center justify-center text-zinc-400 hover:text-blue-400 hover:bg-zinc-800/60 transition"
          >
            <Lock className="w-[18px] h-[18px]" />
          </button>
        )}
        {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'light' ? 'تغییر به حالت تاریک' : 'تغییر به حالت روشن'}
            aria-label="تغییر تم روشن و تاریک"
            className="w-10 h-10 rounded-2xl flex items-center justify-center text-zinc-400 hover:text-amber-400 hover:bg-zinc-800/60 transition"
          >
            {theme === 'light' ? <Moon className="w-[18px] h-[18px]" /> : <Sun className="w-[18px] h-[18px]" />}
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpenSettings && onOpenSettings('profile')}
          title="تنظیمات و ابزارها"
          className="w-10 h-10 rounded-2xl flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 transition"
        >
          <Settings className="w-[18px] h-[18px]" />
        </button>
      </div>
    </nav>
  );
}
