/**
 * 文件说明：单据原图大图预览弹窗组件（适配 Light/Dark Mode 与移动端，内置一键下载按钮）
 */
'use client';

import React from 'react';
import { Download } from 'lucide-react';
import { Modal } from './Modal';
import { downloadDocumentImage } from '@/lib/imageUtils';

interface DocumentImageLightboxProps {
  open: boolean;
  src: string;
  title?: string;
  fileName?: string;
  onClose: () => void;
}

export function DocumentImageLightbox({
  open,
  src,
  title = 'Document Image',
  fileName = 'document',
  onClose,
}: DocumentImageLightboxProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidthClass="max-w-5xl">
      <div className="space-y-4">
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 flex items-center justify-center overflow-auto">
          {src ? (
            <img
              src={src}
              alt={title}
              className="max-h-[75vh] w-auto max-w-full object-contain rounded-lg"
            />
          ) : (
            <div className="py-12 text-xs text-[#64748B]">No image available.</div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {src && (
            <button
              type="button"
              onClick={() => downloadDocumentImage(src, fileName)}
              className="btn-primary text-xs py-2 px-4 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          )}
          <button type="button" onClick={onClose} className="btn-secondary text-xs py-2 px-4">
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
