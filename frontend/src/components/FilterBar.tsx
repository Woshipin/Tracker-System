/**
 * 文件说明：通用筛选工具栏组件（支持自动换行、Refresh 图标+文字按钮、以及左侧下方操作按钮区）
 */
'use client';

import React from 'react';
import { RefreshCw, RotateCcw, Search } from 'lucide-react';

interface FilterOption {
  value: string;
  label: string;
}

interface FilterBarProps {
  search?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  month?: string;
  onMonthChange?: (val: string) => void;
  startDate?: string;
  onStartDateChange?: (val: string) => void;
  endDate?: string;
  onEndDateChange?: (val: string) => void;
  status?: string;
  onStatusChange?: (val: string) => void;
  statusLabel?: string;
  statusOptions?: FilterOption[];
  extraFilterSlot?: React.ReactNode;
  year?: string;
  onYearChange?: (val: string) => void;
  onReset?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  /** 显示在筛选栏下方最左边的按钮区域（例如 Add Expense / AI Receipt Scan 等） */
  bottomLeftSlot?: React.ReactNode;
  /** 兼容旧调用的按钮区域，空间满时自动换到下一行左边而不挤在右边 */
  rightSlot?: React.ReactNode;
}

export function FilterBar({
  search,
  onSearchChange,
  searchPlaceholder = 'Search Records...',
  month,
  onMonthChange,
  startDate,
  onStartDateChange,
  endDate,
  onEndDateChange,
  status,
  onStatusChange,
  statusLabel = 'Status',
  statusOptions,
  extraFilterSlot,
  year,
  onYearChange,
  onReset,
  onRefresh,
  refreshing = false,
  bottomLeftSlot,
  rightSlot,
}: FilterBarProps) {
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 11 }, (_, i) => currentYear + i);

  const actionButtons = bottomLeftSlot || rightSlot;

  return (
    <div className="ledger-card p-3.5 sm:p-4 space-y-3">
      {/* 1. 筛选输入行（满行自动换行，完全适配所有尺寸手机与桌面端） */}
      <div className="flex flex-wrap items-center gap-2.5">
        {onSearchChange && (
          <div className="relative flex-1 min-w-[200px] sm:max-w-[280px]">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search || ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="ledger-input pl-9 py-2 text-xs"
            />
          </div>
        )}

        {(onYearChange || onMonthChange) && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {onYearChange && (
              <select
                value={year || ''}
                onChange={(e) => onYearChange(e.target.value)}
                className="ledger-input w-full sm:w-auto min-w-[115px] py-2 text-xs"
              >
                <option value="">All Years</option>
                {years.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </select>
            )}

            {onMonthChange && (
              <input
                type="month"
                value={month || ''}
                onChange={(e) => onMonthChange(e.target.value)}
                title="Filter By Month"
                className="ledger-input w-full sm:w-auto min-w-[145px] py-2 text-xs"
              />
            )}
          </div>
        )}

        {(onYearChange || onMonthChange) && (onStartDateChange || onEndDateChange) && (
          <div className="hidden sm:block h-6 w-px bg-[#E2E8F0] dark:bg-[#334155] mx-1" aria-hidden="true" />
        )}

        {(onStartDateChange || onEndDateChange) && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {onStartDateChange && (
              <div className="flex items-center gap-1.5 w-full sm:w-auto">
                <span className="text-[11px] font-semibold text-[#64748B] whitespace-nowrap">From</span>
                <input
                  type="date"
                  value={startDate || ''}
                  onChange={(e) => onStartDateChange(e.target.value)}
                  className="ledger-input flex-1 sm:w-auto py-2 text-xs"
                />
              </div>
            )}

            {onEndDateChange && (
              <div className="flex items-center gap-1.5 w-full sm:w-auto">
                <span className="text-[11px] font-semibold text-[#64748B] whitespace-nowrap">To</span>
                <input
                  type="date"
                  value={endDate || ''}
                  onChange={(e) => onEndDateChange(e.target.value)}
                  className="ledger-input flex-1 sm:w-auto py-2 text-xs"
                />
              </div>
            )}
          </div>
        )}

        {onStatusChange && statusOptions && (
          <select
            value={status || 'All'}
            onChange={(e) => onStatusChange(e.target.value)}
            className="ledger-input w-full sm:w-auto min-w-[145px] py-2 text-xs"
          >
            {statusOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {statusLabel}: {opt.label}
              </option>
            ))}
          </select>
        )}

        {extraFilterSlot}

        <div className="flex flex-wrap items-center gap-2">
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="btn-secondary py-2 px-3 text-xs"
              title="Reset Filters"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="btn-secondary py-2 px-3 text-xs"
              title="Refresh Data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. 筛选栏下方最左边操作按钮区（满了自动换行，绝不挤在右侧） */}
      {actionButtons && (
        <div className="pt-3 border-t border-[#F1F5F9] flex flex-wrap items-center justify-start gap-2.5">
          {actionButtons}
        </div>
      )}
    </div>
  );
}
