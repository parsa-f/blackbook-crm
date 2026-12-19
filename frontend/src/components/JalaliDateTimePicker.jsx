import React from 'react';
import DatePicker from 'react-multi-date-picker';
import DateObject from 'react-date-object';
import persian from 'react-date-object/calendars/persian';
import persian_fa from 'react-date-object/locales/persian_fa';
import TimePicker from 'react-multi-date-picker/plugins/time_picker';
import { Calendar, X } from 'lucide-react';

export default function JalaliDateTimePicker({
  value = '',
  onChange,
  placeholder = 'انتخاب تاریخ و ساعت شمسی...',
  className = '',
  portal = true,
}) {
  const dateObjValue = React.useMemo(() => {
    if (!value) return null;
    try {
      const parsed = new Date(value);
      if (Number.isNaN(parsed.getTime())) return null;
      return new DateObject({
        date: parsed,
        calendar: persian,
        locale: persian_fa,
      });
    } catch {
      return null;
    }
  }, [value]);

  const handleChange = (val) => {
    if (!val) {
      onChange('');
      return;
    }
    try {
      const jsDate = val.toDate();
      onChange(jsDate.toISOString());
    } catch {
      onChange('');
    }
  };

  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <DatePicker
        value={dateObjValue}
        onChange={handleChange}
        calendar={persian}
        locale={persian_fa}
        format="YYYY/MM/DD - HH:mm"
        calendarPosition="bottom-right"
        portal={portal}
        className="blackbook-rmdp"
        plugins={[<TimePicker key="time" position="bottom" hideSeconds />]}
        mapDays={({ date }) => {
          const jsDay = date.toDate().getDay();
          // پنج‌شنبه (4) و جمعه (5) به عنوان تعطیلات آخر هفته ایران هایلایت می‌شوند
          if (jsDay === 4 || jsDay === 5) {
            return {
              className: 'rmdp-weekend-highlight',
              title: jsDay === 4 ? 'پنج‌شنبه (تعطیل کاری)' : 'جمعه (تعطیل)',
            };
          }
          return {};
        }}
        render={(displayValue, openCalendar) => (
          <button
            type="button"
            onClick={openCalendar}
            className="w-full inline-flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-200 transition text-right"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span className={displayValue ? 'text-zinc-200' : 'text-zinc-500'}>
                {displayValue || placeholder}
              </span>
            </span>
          </button>
        )}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          title="پاک کردن زمان پیگیری"
          className="mr-1.5 p-1 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 transition shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
