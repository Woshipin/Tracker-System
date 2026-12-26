/**
 * 文件说明：通用分页工具 Hook 与底部分页导航栏组件（支持百万级数据页码展示与上一页/下一页切换）
 */
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function usePagination<T>(items: T[], pageSize = 25) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const paginatedItems = useMemo(() => {
    const start = (page - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, page, pageSize]);

  return {
    page,
    setPage,
    totalPages,
    totalItems: items.length,
    pageSize,
    paginatedItems,
  };
}

interface PaginationBarProps {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize?: number;
  onPageChange: (nextPage: number) => void;
}

export function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize = 25,
  onPageChange,
}: PaginationBarProps) {
  const start = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <div className="px-5 py-3.5 border-t border-[#E5E7EB] bg-gradient-to-r from-white via-[#FAFBFD] to-[#F3F4F6]/60 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="text-[#64748B] font-medium tabular-nums">
        Showing <strong className="text-[#0F172A]">{start}</strong>–
        <strong className="text-[#0F172A]">{end}</strong> Of{' '}
        <strong className="text-[#0F172A]">{totalItems}</strong> Records · Page{' '}
        <strong className="text-[#0F172A]">{page}</strong> / {totalPages}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="btn-secondary py-1.5 px-3 text-xs"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Prev
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="btn-secondary py-1.5 px-3 text-xs"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
