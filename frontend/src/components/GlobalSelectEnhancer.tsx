/**
 * 文件说明：全局统一自定义下拉菜单增强器（通过 React Portal 接管全站所有原生 <select> 的弹出列表，
 * 不改动任何触发框外观，统一呈现圆角、阴影、当前项绿色对勾的高级下拉样式，完美适配明/暗主题与任意手机屏幕）
 */
'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';

interface SelectOptionEntry {
  value: string;
  label: string;
  disabled: boolean;
  groupLabel?: string;
}

interface ActiveSelectState {
  element: HTMLSelectElement;
  options: SelectOptionEntry[];
  selectedValue: string;
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function GlobalSelectEnhancer() {
  const [mounted, setMounted] = useState(false);
  const [active, setActive] = useState<ActiveSelectState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const activeSelectRef = useRef<HTMLSelectElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const closeMenu = useCallback(() => {
    activeSelectRef.current = null;
    setActive(null);
  }, []);

  const openForSelect = useCallback((selectEl: HTMLSelectElement) => {
    if (selectEl.disabled || selectEl.multiple || selectEl.size > 1) return;

    // 再次点击同一个已打开的 select 时关闭菜单
    if (activeSelectRef.current === selectEl) {
      closeMenu();
      return;
    }

    const rect = selectEl.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const padding = 8;
    const menuWidth = Math.min(Math.max(rect.width, 168), viewportW - padding * 2);

    let left = rect.left;
    if (left + menuWidth > viewportW - padding) {
      left = Math.max(padding, viewportW - menuWidth - padding);
    }

    const spaceBelow = viewportH - rect.bottom - padding;
    const spaceAbove = rect.top - padding;
    const preferredMaxH = 240;

    let top = rect.bottom + 6;
    let maxHeight = Math.min(preferredMaxH, Math.max(120, spaceBelow - 6));

    if (spaceBelow < 160 && spaceAbove > spaceBelow) {
      maxHeight = Math.min(preferredMaxH, Math.max(120, spaceAbove - 6));
      const estimatedH = Math.min(maxHeight, selectEl.options.length * 34 + 14);
      top = Math.max(padding, rect.top - estimatedH - 6);
    }

    const entries: SelectOptionEntry[] = [];
    for (const opt of Array.from(selectEl.options)) {
      const parent = opt.parentElement;
      const groupLabel =
        parent && parent.tagName === 'OPTGROUP'
          ? (parent as HTMLOptGroupElement).label
          : undefined;
      entries.push({
        value: opt.value,
        label: opt.textContent || opt.label || opt.value,
        disabled: opt.disabled || Boolean(parent?.tagName === 'OPTGROUP' && (parent as HTMLOptGroupElement).disabled),
        groupLabel,
      });
    }

    activeSelectRef.current = selectEl;
    setActive({
      element: selectEl,
      options: entries,
      selectedValue: selectEl.value,
      top,
      left,
      width: menuWidth,
      maxHeight,
    });
  }, [closeMenu]);

  const handleChooseOption = useCallback(
    (value: string) => {
      const selectEl = activeSelectRef.current;
      if (!selectEl) return;

      if (selectEl.value !== value) {
        const nativeSetter = Object.getOwnPropertyDescriptor(
          window.HTMLSelectElement.prototype,
          'value'
        )?.set;
        if (nativeSetter) {
          nativeSetter.call(selectEl, value);
        } else {
          selectEl.value = value;
        }
        selectEl.dispatchEvent(new Event('input', { bubbles: true }));
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      closeMenu();
    },
    [closeMenu]
  );

  // 1. 全局捕获原生 <select> 点击与键盘打开事件
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      // 点击在自定义弹出菜单内时放行
      if (menuRef.current && menuRef.current.contains(target)) {
        return;
      }

      const selectEl = target.closest('select') as HTMLSelectElement | null;
      if (selectEl && !selectEl.disabled && !selectEl.multiple && selectEl.size <= 1) {
        if (selectEl.dataset.nativeSelect === 'true') return;
        e.preventDefault();
        selectEl.focus();
        openForSelect(selectEl);
        return;
      }

      if (activeSelectRef.current) {
        closeMenu();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && activeSelectRef.current) {
        e.preventDefault();
        closeMenu();
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        target.tagName === 'SELECT' &&
        (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp')
      ) {
        const selectEl = target as HTMLSelectElement;
        if (selectEl.disabled || selectEl.multiple || selectEl.size > 1) return;
        if (selectEl.dataset.nativeSelect === 'true') return;
        e.preventDefault();
        if (!activeSelectRef.current) {
          openForSelect(selectEl);
        }
      }
    };

    const onScroll = (e: Event) => {
      if (!activeSelectRef.current) return;
      const target = e.target as Node | null;
      if (target && menuRef.current && menuRef.current.contains(target)) {
        return;
      }
      closeMenu();
    };

    const onResize = () => {
      if (activeSelectRef.current) closeMenu();
    };

    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);

    return () => {
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [openForSelect, closeMenu]);

  if (!mounted || !active) return null;

  let lastGroup: string | undefined;

  return createPortal(
    <div
      ref={menuRef}
      role="listbox"
      style={{
        position: 'fixed',
        top: `${active.top}px`,
        left: `${active.left}px`,
        width: `${active.width}px`,
        maxHeight: `${active.maxHeight}px`,
      }}
      className="rounded-xl border border-[#E2E8F0] bg-white shadow-xl py-1.5 z-[220] overflow-y-auto sidebar-scroll"
    >
      {active.options.length === 0 ? (
        <div className="px-3 py-2 text-xs text-[#64748B]">No Options</div>
      ) : (
        active.options.map((opt, idx) => {
          const isSelected = opt.value === active.selectedValue;
          const showGroupHeader = opt.groupLabel && opt.groupLabel !== lastGroup;
          if (opt.groupLabel) lastGroup = opt.groupLabel;

          return (
            <React.Fragment key={`${opt.value}-${idx}`}>
              {showGroupHeader && (
                <div className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  {opt.groupLabel}
                </div>
              )}
              <button
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onClick={() => !opt.disabled && handleChooseOption(opt.value)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                  opt.disabled
                    ? 'opacity-40 cursor-not-allowed text-[#64748B]'
                    : isSelected
                    ? 'bg-[#F1F5F9] font-bold text-[#0F172A]'
                    : 'text-[#334155] hover:bg-[#F8FAFC]'
                }`}
              >
                <span className="break-words leading-snug">{opt.label}</span>
                {isSelected && <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />}
              </button>
            </React.Fragment>
          );
        })
      )}
    </div>,
    document.body
  );
}
