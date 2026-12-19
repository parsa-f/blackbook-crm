import React from 'react';
import { CalendarCheck, Database, BookUser, Plus, Users, PhoneCall, Settings, MessageSquare } from 'lucide-react';

export default function MobileBottomNav({
  uiMode = 'soft',
  queueMode,
  selectedId,
  myDayCount = 0,
  overdueCount = 0,
  poolCount = 0,
  phonebookCount = 0,
  teamChatUnread = 0,
  onGoMyDay,
  onGoPool,
  onGoPhonebook,
  onGoAll,
  onGoChat,
  onOpenQuickAdd,
  onOpenPowerDialer,
  onOpenSettings,
}) {
  if (uiMode === 'soft') {
    const isTodaySectionActive =
      !selectedId && (queueMode === 'my_day' || queueMode === 'uncontacted');
    const isContactsSectionActive =
      !selectedId && (queueMode === 'all' || queueMode === 'pool' || queueMode === 'phonebook');
    const isChatSectionActive = !selectedId && queueMode === 'chat';

    return (
      <nav
        aria-label="ناوبری پایین موبایل"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-zinc-800/60 bg-zinc-900/92 backdrop-blur-xl px-1.5 py-1.5 safe-area-bottom"
      >
        <div className="grid grid-cols-6 items-center gap-0.5 max-w-md mx-auto">
          <button
            type="button"
            onClick={onGoMyDay}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10px] font-medium transition ${
              isTodaySectionActive
                ? 'text-blue-400 bg-blue-500/12'
                : 'text-zinc-400 active:bg-zinc-800/60'
            }`}
          >
            <div className="relative">
              <CalendarCheck className="w-[18px] h-[18px]" />
              {(overdueCount > 0 || myDayCount > 0) && (
                <span
                  className={`absolute -top-1.5 -left-2.5 min-w-[15px] h-[15px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center leading-none ${
                    overdueCount > 0 ? 'bg-rose-500 text-white' : 'bg-amber-500 text-zinc-950'
                  }`}
                >
                  {myDayCount > 99 ? '99+' : myDayCount}
                </span>
              )}
            </div>
            <span>امروز</span>
          </button>

          <button
            type="button"
            onClick={onGoAll}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10px] font-medium transition ${
              isContactsSectionActive
                ? 'text-blue-400 bg-blue-500/12'
                : 'text-zinc-400 active:bg-zinc-800/60'
            }`}
          >
            <Users className="w-[18px] h-[18px]" />
            <span>مخاطبین</span>
          </button>

          <button
            type="button"
            onClick={onOpenQuickAdd}
            aria-label="ثبت مشتری جدید"
            className="flex flex-col items-center justify-center py-0.5 transition active:scale-95"
          >
            <div className="w-9 h-9 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-950/40">
              <Plus className="w-5 h-5" />
            </div>
          </button>

          <button
            type="button"
            onClick={onGoChat}
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10px] font-medium transition ${
              isChatSectionActive
                ? 'text-blue-400 bg-blue-500/12'
                : 'text-zinc-400 active:bg-zinc-800/60'
            }`}
          >
            <div className="relative">
              <MessageSquare className="w-[18px] h-[18px]" />
              {teamChatUnread > 0 && (
                <span className="absolute -top-1.5 -left-2.5 min-w-[15px] h-[15px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center leading-none bg-rose-500 text-white">
                  {teamChatUnread > 99 ? '99+' : teamChatUnread}
                </span>
              )}
            </div>
            <span>چت</span>
          </button>

          <button
            type="button"
            onClick={onOpenPowerDialer}
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10px] font-medium text-emerald-400 active:bg-emerald-500/12 transition"
          >
            <PhoneCall className="w-[18px] h-[18px]" />
            <span>تماس</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenSettings && onOpenSettings('profile')}
            className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10px] font-medium text-zinc-400 active:bg-zinc-800/60 transition"
          >
            <Settings className="w-[18px] h-[18px]" />
            <span>بیشتر</span>
          </button>
        </div>
      </nav>
    );
  }

  const isMyDayActive = !selectedId && queueMode === 'my_day';
  const isPoolActive = !selectedId && queueMode === 'pool';
  const isPhonebookActive = !selectedId && queueMode === 'phonebook';
  const isChatActive = !selectedId && queueMode === 'chat';
  const isAllActive = !selectedId && (queueMode === 'all' || queueMode === 'uncontacted');

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-zinc-800/90 bg-zinc-950/95 backdrop-blur px-1 py-1.5 safe-area-bottom">
      <div className="grid grid-cols-7 items-center gap-0.5 max-w-md mx-auto">
        <button
          type="button"
          onClick={onGoMyDay}
          className={`relative flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[9.5px] font-medium transition ${
            isMyDayActive ? 'text-amber-300 bg-amber-500/10' : 'text-zinc-400 active:bg-zinc-900'
          }`}
        >
          <div className="relative">
            <CalendarCheck className="w-4 h-4" />
            {(overdueCount > 0 || myDayCount > 0) && (
              <span
                className={`absolute -top-1.5 -left-2 min-w-[15px] h-[15px] px-1 rounded-full text-[9px] font-bold flex items-center justify-center ${
                  overdueCount > 0 ? 'bg-rose-500 text-white' : 'bg-amber-500 text-zinc-950'
                }`}
              >
                {myDayCount}
              </span>
            )}
          </div>
          <span>امروز</span>
        </button>

        <button
          type="button"
          onClick={onGoPool}
          className={`relative flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[9.5px] font-medium transition ${
            isPoolActive ? 'text-cyan-300 bg-cyan-500/10' : 'text-zinc-400 active:bg-zinc-900'
          }`}
        >
          <div className="relative">
            <Database className="w-4 h-4" />
            {poolCount > 0 && (
              <span className="absolute -top-1.5 -left-2 min-w-[15px] h-[15px] px-1 rounded-full text-[8px] font-bold flex items-center justify-center bg-cyan-500 text-zinc-950">
                {poolCount > 99 ? '99+' : poolCount}
              </span>
            )}
          </div>
          <span>بایگانی</span>
        </button>

        <button
          type="button"
          onClick={onGoPhonebook}
          className={`relative flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[9.5px] font-medium transition ${
            isPhonebookActive ? 'text-violet-300 bg-violet-500/10' : 'text-zinc-400 active:bg-zinc-900'
          }`}
        >
          <div className="relative">
            <BookUser className="w-4 h-4" />
            {phonebookCount > 0 && (
              <span className="absolute -top-1.5 -left-2 min-w-[15px] h-[15px] px-1 rounded-full text-[8px] font-bold flex items-center justify-center bg-violet-500 text-white">
                {phonebookCount > 99 ? '99+' : phonebookCount}
              </span>
            )}
          </div>
          <span>مخاطبین</span>
        </button>

        <button
          type="button"
          onClick={onOpenQuickAdd}
          aria-label="ثبت مشتری جدید"
          className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[9.5px] font-semibold text-blue-300 active:bg-blue-500/15 transition"
        >
          <div className="w-7 h-7 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shadow-blue-900/60">
            <Plus className="w-4 h-4" />
          </div>
        </button>

        <button
          type="button"
          onClick={onGoChat}
          className={`relative flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[9.5px] font-medium transition ${
            isChatActive ? 'text-blue-300 bg-blue-500/15' : 'text-zinc-400 active:bg-zinc-900'
          }`}
        >
          <div className="relative">
            <MessageSquare className="w-4 h-4" />
            {teamChatUnread > 0 && (
              <span className="absolute -top-1.5 -left-2 min-w-[15px] h-[15px] px-1 rounded-full text-[8px] font-bold flex items-center justify-center bg-rose-500 text-white">
                {teamChatUnread > 99 ? '99+' : teamChatUnread}
              </span>
            )}
          </div>
          <span>چت</span>
        </button>

        <button
          type="button"
          onClick={onGoAll}
          className={`flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[9.5px] font-medium transition ${
            isAllActive ? 'text-blue-300 bg-blue-500/10' : 'text-zinc-400 active:bg-zinc-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span className="leading-tight">همه</span>
        </button>

        <button
          type="button"
          onClick={onOpenPowerDialer}
          className="flex flex-col items-center justify-center gap-0.5 py-1 rounded-xl text-[9.5px] font-medium text-emerald-300 active:bg-emerald-500/15 transition"
        >
          <PhoneCall className="w-4 h-4" />
          <span>تماس</span>
        </button>
      </div>
    </nav>
  );
}
