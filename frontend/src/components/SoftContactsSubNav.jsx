import React from 'react';
import { Users, Database, BookUser } from 'lucide-react';
import { APP_VERSION } from '../version';

export default function SoftContactsSubNav({
  queueMode,
  stats,
  onChangeQueueMode,
}) {
  const tabs = [
    {
      key: 'all',
      label: 'مشتریان فعال',
      shortLabel: 'فعال',
      icon: Users,
      count: stats?.total_businesses || 0,
    },
    {
      key: 'pool',
      label: 'بایگانی واتساپ',
      shortLabel: 'بایگانی',
      icon: Database,
      count: stats?.pool_count || 0,
    },
    {
      key: 'phonebook',
      label: 'دفترچه گوشی',
      shortLabel: 'گوشی',
      icon: BookUser,
      count: stats?.phonebook_count || 0,
    },
  ];

  return (
    <div className="shrink-0 w-full bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800/60 px-3 sm:px-5 py-2.5 z-20">
      <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
        <div className="inline-flex items-center p-1 rounded-2xl bg-zinc-800/55 flex-1 sm:flex-initial">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = queueMode === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChangeQueueMode(tab.key)}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-1.5 rounded-xl text-xs font-medium transition ${
                  active
                    ? 'bg-zinc-900 text-zinc-100 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                {tab.count > 0 && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full leading-none ${
                      active
                        ? 'bg-zinc-800 text-zinc-200'
                        : 'bg-zinc-900/60 text-zinc-500'
                    }`}
                  >
                    {tab.count.toLocaleString('fa-IR')}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <span
          dir="ltr"
          className="shrink-0 text-[10px] font-mono font-medium px-2 py-1 rounded-xl border border-zinc-800/80 bg-zinc-900/70 text-zinc-400"
        >
          v{APP_VERSION}
        </span>
      </div>
    </div>
  );
}
