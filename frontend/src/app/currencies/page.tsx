/**
 * 文件说明：币种管理页面（Add / View / Edit / Delete，含 System Default 标记）
 */
'use client';

import React from 'react';
import { MasterDataManager } from '@/components/MasterDataManager';

export default function CurrenciesPage() {
  return (
    <MasterDataManager
      resource="currencies"
      pageKey="currencies"
      title="Currency (Live FX)"
      subtitle="Manage System Default & Custom Currencies Used By Expense & Live FX"
    />
  );
}
