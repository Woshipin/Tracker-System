/**
 * 文件说明：删除确认居中弹窗组件（复用 Portal Modal，始终显示在当前页面正中间）
 */
'use client';

import React from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { LoadingButton } from './LoadingButton';
import { Modal } from './Modal';

interface ConfirmDeleteModalProps {
  open: boolean;
  title?: string;
  message: string;
  confirmLabel?: string;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDeleteModal({
  open,
  title = 'Confirm Deletion',
  message,
  confirmLabel = 'Delete Record',
  loading = false,
  onConfirm,
  onClose,
}: ConfirmDeleteModalProps) {
  return (
    <Modal open={open} onClose={loading ? () => {} : onClose} maxWidthClass="max-w-md" zIndexClass="z-[90]" hideHeader>
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#EF4444] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base text-[#0F172A]">{title}</h3>
              <p className="text-xs text-[#64748B] mt-0.5">This Action Cannot Be Undone.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            aria-label="Close Dialog"
            className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#475569] leading-relaxed bg-[#F8FAFC] border border-[#E5E7EB] rounded-xl p-3.5 break-words">
          {message}
        </p>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="btn-secondary text-xs py-2"
          >
            Cancel
          </button>
          <LoadingButton
            type="button"
            variant="danger"
            loading={loading}
            loadingText="Deleting..."
            onClick={onConfirm}
            className="text-xs py-2"
          >
            {confirmLabel}
          </LoadingButton>
        </div>
      </div>
    </Modal>
  );
}
