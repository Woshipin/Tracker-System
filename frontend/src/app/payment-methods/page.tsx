/**
 * 文件说明：支付方式管理页面（Add / View / Edit / Delete，含 System Default 标记）
 */
'use client';

import React from 'react';
import { MasterDataManager } from '@/components/MasterDataManager';

export default function PaymentMethodsPage() {
  return (
    <MasterDataManager
      resource="payment-methods"
      pageKey="payment_methods"
      title="Payment Method"
      subtitle="Manage System Default & Custom Payment Methods"
    />
  );
}
