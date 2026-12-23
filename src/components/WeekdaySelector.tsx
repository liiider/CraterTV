'use client';

import React from 'react';

interface WeekdaySelectorProps {
  selectedWeekday: string;
  onWeekdayChange: (weekday: string) => void;
  className?: string;
}

const weekdays = [
  { value: 'Mon', label: '周一', shortLabel: '周一' },
  { value: 'Tue', label: '周二', shortLabel: '周二' },
  { value: 'Wed', label: '周三', shortLabel: '周三' },
  { value: 'Thu', label: '周四', shortLabel: '周四' },
  { value: 'Fri', label: '周五', shortLabel: '周五' },
  { value: 'Sat', label: '周六', shortLabel: '周六' },
  { value: 'Sun', label: '周日', shortLabel: '周日' },
];

const WeekdaySelector: React.FC<WeekdaySelectorProps> = ({
  selectedWeekday,
  onWeekdayChange,
  className = '',
}) => {
  return (
    <div
      className={`relative inline-flex rounded-full p-0.5 sm:p-1 ${className}`}
    >
      {weekdays.map((weekday) => {
        const isActive = selectedWeekday === weekday.value;
        return (
          <button
            key={weekday.value}
            type='button'
            aria-pressed={isActive}
            onClick={() => onWeekdayChange(weekday.value)}
            className={`
              relative z-10 min-h-10 px-1.5 sm:px-4 text-xs sm:text-sm font-medium rounded-full transition-colors duration-200 whitespace-nowrap
              ${
                isActive
                  ? 'bg-theme-primary/10 text-theme-primary font-semibold'
                  : 'text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 cursor-pointer'
              }
            `}
            title={weekday.label}
          >
            {weekday.shortLabel}
          </button>
        );
      })}
    </div>
  );
};

export default WeekdaySelector;
