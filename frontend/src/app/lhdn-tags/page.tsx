/**
 * 文件说明：马来西亚 LHDN 个人所得税扣税标签管理页面（Add / View / Edit / Delete，含 System Default 标记）
 */
'use client';

import React from 'react';
import { MasterDataManager } from '@/components/MasterDataManager';

export default function LhdnTagsPage() {
  return (
    <MasterDataManager
      resource="lhdn-tags"
      pageKey="lhdn_tags"
      title="Malaysia LHDN Tax Relief Tag"
      subtitle="Manage System Default & Custom Malaysia LHDN Tax Relief Categories"
    />
  );
}
