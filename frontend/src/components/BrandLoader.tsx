/**
 * 文件说明：3D 金属质感品牌加载动画组件（纯 CSS GPU 加速动画，零 JS 循环开销，适配全屏与内嵌模式）
 */
'use client';

import React from 'react';

interface BrandLoaderProps {
  label?: string;
  compact?: boolean;
}

/**
 * Modern Architectural 3D Metallic Brand Loader (Pure White + Graphite Silver Theme)
 * Uses pure GPU-accelerated CSS transforms (zero JS animation loops, 60fps).
 */
export function BrandLoader({
  label = 'Preparing Workspace...',
  compact = false,
}: BrandLoaderProps) {
  return (
    <div
      className={`w-full flex flex-col items-center justify-center ${
        compact ? 'min-h-[340px] py-12' : 'min-h-screen'
      }`}
    >
      <div className="flex flex-col items-center gap-6">
        {/* 3D Floating Monolith Emblem */}
        <div className="relative flex items-center justify-center w-24 h-24 perspective-[800px]">
          {/* Outer Soft Orbit Ring */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-full border border-[#CBD5E1]/70 loader-orbit"
          />

          {/* 3D Tilted Metallic Tile */}
          <div
            className="relative w-16 h-16 rounded-2xl flex items-center justify-center loader-tile-3d"
            style={{
              background:
                'linear-gradient(145deg, #FFFFFF 0%, #F1F5F9 38%, #CBD5E1 100%)',
              boxShadow:
                '0 18px 32px -10px rgba(15, 23, 42, 0.24), inset 0 2px 1px rgba(255, 255, 255, 0.95), inset 0 -3px 6px rgba(71, 85, 105, 0.18), 0 0 0 1px rgba(148, 163, 184, 0.45)',
            }}
          >
            {/* Inner Graphite Core */}
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center font-display font-extrabold text-sm tracking-tight text-white"
              style={{
                background:
                  'linear-gradient(135deg, #0F172A 0%, #27272A 55%, #52525B 100%)',
                boxShadow:
                  'inset 0 1px 0 rgba(255, 255, 255, 0.26), 0 4px 10px rgba(15, 23, 42, 0.28)',
              }}
            >
              TS
            </div>
          </div>

          {/* Ground Contact Shadow */}
          <div
            aria-hidden="true"
            className="absolute -bottom-2 w-12 h-2.5 rounded-full loader-shadow"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(15, 23, 42, 0.2) 0%, transparent 72%)',
            }}
          />
        </div>

        {/* Typography & Minimalist Sweep Progress Bar */}
        <div className="flex flex-col items-center gap-2.5 text-center">
          <div className="font-display font-bold text-sm tracking-tight text-[#0F172A]">
            Tracker System App
          </div>
          <div className="w-40 h-1 rounded-full bg-[#E2E8F0] overflow-hidden">
            <div
              className="h-full w-1/2 rounded-full btn-loading-bar"
              style={{
                background:
                  'linear-gradient(90deg, transparent, #0F172A, #64748B, transparent)',
              }}
            />
          </div>
          <p className="text-[11px] font-medium tracking-wide text-[#64748B]">
            {label}
          </p>
        </div>
      </div>
    </div>
  );
}
