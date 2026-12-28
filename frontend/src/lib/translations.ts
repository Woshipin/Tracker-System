/**
 * 文件说明：全系统三语翻译词典与动态文本翻译引擎（完整覆盖 English、简体中文、Bahasa Melayu）
 * 包含全部页面标题、侧边栏导航、按钮、表头、表单标签、占位符、校验错误提示、状态徽章与动态模板句子。
 */

export type AppLanguage = 'en' | 'zh' | 'ms';

export interface TranslationEntry {
  zh: string;
  ms: string;
}

// 1. 全站完整静态硬编码短语词典（英文原文 -> 简体中文 / 马来文）
export const TRANSLATIONS: Record<string, TranslationEntry> = {
  // === 品牌与全局导航 ===
  'Tracker System App': { zh: 'Tracker System 财务系统', ms: 'Tracker System App' },
  'Financial Control Studio': { zh: '智能财务管理工作室', ms: 'Studio Kawalan Kewangan' },
  'Financial Control & AI Ledger Studio': { zh: '智能财务管控与 AI 账本工作室', ms: 'Studio Kawalan Kewangan & Lejar AI' },
  'Workspace': { zh: '工作区', ms: 'Ruang Kerja' },
  'Administration': { zh: '系统管理', ms: 'Pentadbiran' },
  'Dashboard': { zh: '仪表盘', ms: 'Papan Pemuka' },
  'Expense Tracker': { zh: '支出记录', ms: 'Penjejak Perbelanjaan' },
  'Income Records': { zh: '收入记录', ms: 'Rekod Pendapatan' },
  'Friend Splits & Tags': { zh: '好友分账与标记', ms: 'Kongsi Bil & Tag Rakan' },
  'Friend Records': { zh: '好友记录', ms: 'Rekod Rakan' },
  'Budgets & Alerts': { zh: '月度预算与预警', ms: 'Bajet & Amaran' },
  'Recurring Bills': { zh: '周期账单与订阅', ms: 'Bil Berulang' },
  'Group Trips': { zh: '群组多人群账', ms: 'Kumpulan & Perjalanan' },
  'Tax & Reports': { zh: '税务与财务报表', ms: 'Cukai & Laporan' },
  'Monthly Category Spending Caps With Live Predictive Pace Warnings': {
    zh: '按分类设置每月消费限额，实时预测消费速率与超支预警',
    ms: 'Had Perbelanjaan Bulanan Mengikut Kategori Dengan Amaran Kadar Ramalan Langsung',
  },
  'Automated Fixed Expenses, Subscriptions & Salary Rules With Smart Detection': {
    zh: '固定支出、订阅与月薪自动入账规则，支持智能识别历史重复订阅',
    ms: 'Perbelanjaan Tetap Automatik, Langganan & Peraturan Gaji Dengan Pengesanan Pintar',
  },
  'Multi-Member Trip & Housemate Ledger With Min-Cash-Flow Debt Simplification': {
    zh: '多人旅行与合租公共账本，内置最少转账次数最优债务简化算法',
    ms: 'Lejar Perjalanan & Rakan Serumah Dengan Algoritma Permudahan Hutang Aliran Tunai Minimum',
  },
  'Malaysia LHDN Tax Relief Tracker, Excel (.xlsx) & PDF Statement Export + Live Multi-Currency FX': {
    zh: '马来西亚 LHDN 个人扣税额度追踪、Excel (.xlsx) 与 PDF 报表导出及多币种实时汇率换算',
    ms: 'Penjejak Pelepasan Cukai LHDN Malaysia, Eksport Excel (.xlsx) & PDF + Kadar FX Langsung',
  },
  'Set Monthly Budget': { zh: '设置月度预算', ms: 'Tetapkan Bajet Bulanan' },
  'Budget Month:': { zh: '预算月份：', ms: 'Bulan Bajet:' },
  'Total Monthly Budget': { zh: '本月总预算', ms: 'Jumlah Bajet Bulanan' },
  'Remaining Allowance': { zh: '剩余可用预算', ms: 'Baki Peruntukan' },
  'Predictive Pace Alerts': { zh: '超速预警数', ms: 'Amaran Kadar Ramalan' },
  'Budget Exceeded': { zh: '预算已超支', ms: 'Bajet Melebihi Had' },
  'Pace Warning': { zh: '消费超速预警', ms: 'Amaran Kadar Pantas' },
  'On Track': { zh: '进度健康', ms: 'Mengikut Landasan' },
  'Projected Month-End': { zh: '预计月底花费', ms: 'Unjuran Akhir Bulan' },
  'Safe Daily Allowance': { zh: '每日安全额度', ms: 'Had Harian Selamat' },
  'Add Recurring Rule': { zh: '新增周期规则', ms: 'Tambah Peraturan Berulang' },
  'Run Due Rules Now': { zh: '立即执行到期账单', ms: 'Jalankan Bil Matang Sekarang' },
  'Run Now': { zh: '立即入账', ms: 'Jalankan' },
  'Convert To Recurring Rule': { zh: '一键转为周期规则', ms: 'Tukar Kepada Peraturan Berulang' },
  'Active Rules': { zh: '生效规则数', ms: 'Peraturan Aktif' },
  'Est. Monthly Fixed Bills': { zh: '预估每月固定支出', ms: 'Anggaran Bil Tetap Bulanan' },
  'Est. Monthly Recurring Income': { zh: '预估每月固定收入', ms: 'Anggaran Pendapatan Berulang' },
  'Detected Subscriptions': { zh: '智能识别订阅数', ms: 'Langganan Dikesan' },
  'New Trip Group': { zh: '新建旅行群组', ms: 'Kumpulan Baharu' },
  'Add Shared Expense': { zh: '记录群组消费', ms: 'Tambah Belanja Kongsi' },
  'Mark Settled': { zh: '标记已清账', ms: 'Tanda Selesai' },
  'Share Plan On WhatsApp': { zh: '分享清账方案到 WhatsApp', ms: 'Kongsi Pelan Di WhatsApp' },
  'Export Excel (.xlsx)': { zh: '导出 Excel (.xlsx)', ms: 'Eksport Excel (.xlsx)' },
  'Export LHDN PDF': { zh: '导出 LHDN 税务 PDF', ms: 'Eksport PDF LHDN' },
  'Download Tax Summary PDF': { zh: '下载税务汇总 PDF', ms: 'Muat Turun PDF Ringkasan Cukai' },
  'Refresh Live Rates': { zh: '刷新实时汇率', ms: 'Segar Semula Kadar Langsung' },
  'Multi-Currency Live FX Converter (100% Free API)': {
    zh: '多币种实时汇率换算器（100% 免费接口）',
    ms: 'Penukar Mata Wang FX Langsung (API 100% Percuma)',
  },
  'Voice / WhatsApp Log': { zh: '语音 / WhatsApp 记账', ms: 'Log Suara / WhatsApp' },
  'Voice & WhatsApp Quick Expense Log': { zh: '语音与 WhatsApp 快捷记账', ms: 'Log Pantas Belanja Suara & WhatsApp' },
  'Start Free Voice Input': { zh: '开始免费语音输入', ms: 'Mula Input Suara Percuma' },
  'Stop Recording': { zh: '停止录音', ms: 'Henti Rakaman' },
  'Preview Parse': { zh: '预览解析结果', ms: 'Pratonton Hurai' },
  'Parse & Save Now': { zh: '解析并立即存入数据库', ms: 'Hurai & Simpan Sekarang' },
  'Edit In Form': { zh: '填入表单继续编辑', ms: 'Sunting Dalam Borang' },
  'DuitNow QR': { zh: 'DuitNow 二维码', ms: 'QR DuitNow' },
  'DuitNow QR & Shareable Payment Link': { zh: 'DuitNow 二维码与分享付款链接', ms: 'QR DuitNow & Pautan Bayaran' },
  'Copy Pay Link': { zh: '复制付款链接', ms: 'Salin Pautan Bayaran' },
  'WhatsApp Remind': { zh: 'WhatsApp 一键提醒', ms: 'Peringatan WhatsApp' },
  'Open Page': { zh: '打开付款页', ms: 'Buka Halaman' },
  'DuitNow ID (Phone / Proxy For QR Splits)': { zh: 'DuitNow 收款账号（手机号 / 代理号）', ms: 'ID DuitNow (Telefon / Proksi Untuk QR)' },
  'Malaysia LHDN Tax Relief Tag': { zh: '马来西亚 LHDN 个人扣税标签', ms: 'Tag Pelepasan Cukai LHDN Malaysia' },
  'Currency (Live FX)': { zh: '交易币种（实时汇率）', ms: 'Mata Wang (FX Langsung)' },
  'SSE Live · RBAC Function Calling': { zh: 'SSE 实时流式 · RBAC 函数调用', ms: 'SSE Langsung · Panggilan Fungsi RBAC' },
  'Guarded Python AI · Real-Time Streaming · Direct Ledger Actions': {
    zh: '安全护栏 Python AI · 实时流式打字 · 直接写入账本',
    ms: 'AI Python Terkawal · Penstriman Masa Nyata · Tindakan Lejar Langsung',
  },
  '小追 (Aria) · SaaS Executive AI Advisor': {
    zh: '小追 (Aria) · SaaS 老板经营 AI 顾问',
    ms: 'Aria · Penasihat AI Eksekutif SaaS',
  },
  'Boss Business Analytics · Live DB': {
    zh: '老板商业经营分析 · 实时数据库',
    ms: 'Analitik Perniagaan Bos · DB Langsung',
  },
  'Platform Revenue · Subscriber Conversions · User Growth · PostgreSQL Saved': {
    zh: '全平台营收 · 套餐付费转化 · 用户增长 · PostgreSQL 持久化',
    ms: 'Hasil Platform · Penukaran Pelanggan · Pertumbuhan Pengguna · Disimpan PostgreSQL',
  },
  'Run Executive AI Analysis': { zh: '运行老板经营 AI 分析', ms: 'Jalankan Analisis AI Eksekutif' },
  'Ask about total earned revenue, MRR/ARR, paid subscribers, user roles or AI usage...': {
    zh: '询问平台总营收、MRR/ARR、付费订阅人数、用户角色分布或 AI 调用量...',
    ms: 'Tanya mengenai jumlah hasil, MRR/ARR, pelanggan berbayar, peranan pengguna atau penggunaan AI...',
  },
  'Total Revenue Earned': { zh: '平台总营收', ms: 'Jumlah Hasil Diperoleh' },
  'Total Platform Users': { zh: '平台总用户数', ms: 'Jumlah Pengguna Platform' },
  'Platform AI Usage': { zh: '全平台 AI 调用', ms: 'Penggunaan AI Platform' },
  'All Platform AI Calls': { zh: '查看全平台 AI 记录', ms: 'Semua Panggilan AI Platform' },
  'Manage Users': { zh: '管理用户', ms: 'Urus Pengguna' },
  '6-Month Revenue Collected (MYR) & Paid Orders From PostgreSQL': {
    zh: '来自 PostgreSQL 的近 6 个月平台营收 (MYR) 与付费订单走势',
    ms: 'Hasil Terkumpul 6 Bulan (MYR) & Pesanan Berbayar Daripada PostgreSQL',
  },
  'Revenue (MYR)': { zh: '营收 (MYR)', ms: 'Hasil (MYR)' },
  'Users & Orders': { zh: '用户与订单', ms: 'Pengguna & Pesanan' },
  'By Role': { zh: '按角色', ms: 'Mengikut Peranan' },
  'Signups': { zh: '每月新增', ms: 'Pendaftaran' },
  'Monthly New User Signups': { zh: '每月新增注册用户', ms: 'Pendaftaran Pengguna Baharu Bulanan' },
  '6-Month Registered Account Growth': { zh: '近 6 个月平台注册用户增长趋势', ms: 'Pertumbuhan Akaun Berdaftar 6 Bulan' },
  'Active Subscribers & Revenue Share By Plan Tier': {
    zh: '各订阅套餐活跃人数与营收占比',
    ms: 'Pelanggan Aktif & Bahagian Hasil Mengikut Peringkat Pelan',
  },
  'Notifications': { zh: '通知中心', ms: 'Notifikasi' },
  'Subscription Plans': { zh: '订阅套餐', ms: 'Pelan Langganan' },
  'My Payment Cards': { zh: '我的支付卡', ms: 'Kad Pembayaran Saya' },
  'Transactions': { zh: '交易记录', ms: 'Transaksi' },
  'Profile & Security': { zh: '个人资料与安全', ms: 'Profil & Keselamatan' },
  'SaaS Overview': { zh: 'SaaS 总览', ms: 'Gambaran SaaS' },
  'User Management': { zh: '用户管理', ms: 'Pengurusan Pengguna' },
  'Plan & AI Quotas': { zh: '套餐与 AI 额度', ms: 'Pelan & Kuota AI' },
  'All Subscriptions': { zh: '全部订阅', ms: 'Semua Langganan' },
  'All Transactions': { zh: '全部交易', ms: 'Semua Transaksi' },
  'Role & Access Settings': { zh: '角色与权限设置', ms: 'Tetapan Peranan & Akses' },
  'System Audit Logs': { zh: '系统审计日志', ms: 'Log Audit Sistem' },
  'AI Financial Analysis': { zh: 'AI 财务分析', ms: 'Analisis Kewangan AI' },
  'Expense': { zh: '支出', ms: 'Belanja' },
  'Income': { zh: '收入', ms: 'Pendapatan' },
  'Splits': { zh: '分账', ms: 'Kongsi Bil' },
  'Friends': { zh: '好友', ms: 'Rakan' },
  'Admin': { zh: '管理员', ms: 'Admin' },
  'Ask AI': { zh: '问 AI', ms: 'Tanya AI' },
  'Collapse Sidebar': { zh: '收起侧边栏', ms: 'Kecilkan Bar Sisi' },
  'Expand Sidebar': { zh: '展开侧边栏', ms: 'Besarkan Bar Sisi' },
  'Open Navigation Menu': { zh: '打开导航菜单', ms: 'Buka Menu Navigasi' },
  'Open AI Financial Assistant': { zh: '打开 AI 财务助手', ms: 'Buka Pembantu Kewangan AI' },
  'Open 小追 (Aria) AI Assistant': { zh: '打开小追 (Aria) AI 助手', ms: 'Buka Pembantu AI Aria' },
  'Sign Out': { zh: '退出登录', ms: 'Log Keluar' },
  'Signed Out': { zh: '已安全登出', ms: 'Telah Log Keluar' },
  'You Have Been Safely Signed Out Of Tracker System App.': { zh: '你已安全退出 Tracker System 财务系统。', ms: 'Anda telah log keluar dengan selamat daripada Tracker System App.' },
  'Light Mode': { zh: '浅色模式', ms: 'Mod Cerah' },
  'Dark Mode': { zh: '深色模式', ms: 'Mod Gelap' },
  'Switch To Light Mode': { zh: '切换为浅色模式', ms: 'Tukar Ke Mod Cerah' },
  'Switch To Dark Mode': { zh: '切换为深色模式', ms: 'Tukar Ke Mod Gelap' },
  'Language': { zh: '语言', ms: 'Bahasa' },

  // === 页面副标题 ===
  'Live PostgreSQL Income, Expense, Friend Splits & Persistent AI Financial Chatbot': {
    zh: '实时 PostgreSQL 收入、支出、好友分账与持久化 AI 财务助手',
    ms: 'Pendapatan, Perbelanjaan, Kongsi Bil & Chatbot Kewangan AI Langsung PostgreSQL',
  },
  'Full Expense Ledger With Items Line, AI Receipt Scan & Friend Split Tagging': {
    zh: '完整支出明细账本，支持商品明细行、AI 收据扫描与好友分账标记',
    ms: 'Lejar Perbelanjaan Penuh Dengan Baris Item, Imbasan Resit AI & Tag Rakan',
  },
  'Track Product Sales & Income With Multi-Item Lines And AI Slip Scan': {
    zh: '记录商品销售与各类收入，支持多商品明细行与 AI 单据扫描',
    ms: 'Jejaki Jualan Produk & Pendapatan Dengan Baris Pelbagai Item & Imbasan Slip AI',
  },
  'Full Expense Or Selected Line-Item Splits With Payment Status & Overdue Tracking': {
    zh: '支持整单或指定商品明细行分账，实时追踪付款状态与 7 天逾期提醒',
    ms: 'Kongsi Bil Penuh Atau Item Pilihan Dengan Status Bayaran & Penjejakan Tertunggak',
  },
  'Manage Your Friend Directory With Automatic Add & Edit Date/Time Tracking': {
    zh: '管理你的好友通讯录，新增与编辑自动记录日期和时间',
    ms: 'Urus Direktori Rakan Dengan Rekod Tarikh & Masa Automatik Semasa Tambah/Sunting',
  },
  'Friend Tag Requests, Friend Payment Alerts & Overdue 7+ Days Unpaid Splits': {
    zh: '好友标记付款请求、好友已付款通知及超过 7 天未还分账红框提醒',
    ms: 'Permintaan Tag Rakan, Amaran Bayaran Rakan & Bil Tertunggak Lebih 7 Hari',
  },
  'Choose Or Upgrade Your Plan — Click A Plan Button To Open Realistic Card Checkout': {
    zh: '选择或升级订阅套餐——点击套餐按钮打开真实卡片结账窗口',
    ms: 'Pilih Atau Naik Taraf Pelan — Klik Butang Pelan Untuk Pembayaran Kad',
  },
  'Add, View, Edit & Delete Your Saved Auto-Subscription Payment Cards': {
    zh: '新增、查看、编辑与删除你的自动续费支付卡',
    ms: 'Tambah, Lihat, Sunting & Padam Kad Pembayaran Langganan Automatik Anda',
  },
  'View Your Personal Subscription Payments & Official Printable Receipts': {
    zh: '查看你的个人订阅付款记录与可打印官方收据',
    ms: 'Lihat Pembayaran Langganan Peribadi & Resit Rasmi Boleh Dicetak',
  },
  'View, Edit & Update Your Personal Identity, Currency & Account Security': {
    zh: '查看、编辑并更新你的个人身份信息、货币偏好与账号安全',
    ms: 'Lihat, Sunting & Kemas Kini Identiti Peribadi, Mata Wang & Keselamatan Akaun',
  },
  'Platform-Wide Analytics Across All Users, Subscriptions, Revenue & AI Usage': {
    zh: '全平台用户、订阅、营收与 AI 使用量综合数据分析',
    ms: 'Analitik Seluruh Platform Untuk Semua Pengguna, Langganan, Hasil & Penggunaan AI',
  },
  'Full User CRUD Directory (Add, View, Edit, Delete) With Role & Active Plan Tracking': {
    zh: '完整用户管理目录（新增、查看、编辑、删除），实时追踪角色与当前套餐',
    ms: 'Direktori CRUD Pengguna Penuh (Tambah, Lihat, Sunting, Padam) Dengan Peranan & Pelan',
  },
  'Manage SaaS Subscription Plans & AI Monthly Quotas In Card View (Add, View, Edit, Delete)': {
    zh: '以卡片视图管理 SaaS 订阅套餐与每月 AI 额度（新增、查看、编辑、删除）',
    ms: 'Urus Pelan Langganan SaaS & Kuota AI Bulanan Dalam Paparan Kad (Tambah, Lihat, Sunting, Padam)',
  },
  'Platform-Wide Subscription Registry Across Every Registered User': {
    zh: '查看平台所有注册用户的订阅状态与续费周期',
    ms: 'Daftar Langganan Seluruh Platform Bagi Setiap Pengguna Berdaftar',
  },
  'Complete Platform Payment Ledger & Receipts Across Every Subscriber': {
    zh: '查看全平台所有订阅者的完整支付账本与官方收据',
    ms: 'Lejar Pembayaran & Resit Rasmi Penuh Platform Untuk Semua Pelanggan',
  },
  'Dynamically Control Which Pages Each Role Can View In The Unified Sidebar': {
    zh: '动态控制每个角色在侧边栏及路由中可访问的功能页面',
    ms: 'Kawal Secara Dinamik Halaman Yang Boleh Diakses Setiap Peranan Di Bar Sisi',
  },
  'Real-Time PostgreSQL Audit Trail Across Every Action In The System (Indexed For 1M+ Rows)': {
    zh: '实时记录全系统所有操作的 PostgreSQL 审计日志（百万级索引优化）',
    ms: 'Jejak Audit PostgreSQL Masa Nyata Untuk Setiap Tindakan Sistem (Diindeks Untuk 1J+ Rekod)',
  },

  // === 登录 / 注册 / 重置密码 ===
  'Enterprise UUID Ready': { zh: '企业级 UUID 架构', ms: 'Sedia UUID Perusahaan' },
  'AI Assistant With Verified RBAC Function Calling': { zh: '带严格 RBAC 权限校验的 AI 智能助手', ms: 'Pembantu AI Dengan Panggilan Fungsi RBAC Disahkan' },
  'Financial Clarity Engineered For Precision & Speed.': { zh: '为精准与效率而生的现代财务管理系统。', ms: 'Kejelasan Kewangan Direka Untuk Ketepatan & Kepantasan.' },
  'Manage itemized expenses and multi-product sales income, automate receipt OCR into PostgreSQL, split whole bills or individual line items with friends, and operate your ledger through a guarded AI co-pilot.': {
    zh: '轻松管理商品级支出与多产品销售收入，自动 OCR 扫描收据入库 PostgreSQL，支持整单或单品好友分账，并通过安全微调 AI 助手直接操控账本。',
    ms: 'Urus perbelanjaan terperinci dan pendapatan jualan pelbagai produk, automasi OCR resit ke PostgreSQL, bahagi bil penuh atau item terpilih bersama rakan, serta kendalikan lejar melalui pembantu AI selamat.',
  },
  'Line-Item OCR Ledger': { zh: '商品明细 OCR 账本', ms: 'Lejar OCR Baris Item' },
  'Structured subtotal, tax, and line items stored cleanly in PostgreSQL.': { zh: '原价、税额与明细行结构化自动存入 PostgreSQL。', ms: 'Subjumlah, cukai dan baris item berstruktur disimpan rapi dalam PostgreSQL.' },
  'Smart Friend Splits': { zh: '智能好友分账', ms: 'Kongsi Bil Pintar' },
  'Split whole receipts or specific items with instant alerts & 7-day overdue flags.': { zh: '支持整单或指定单品分账，附带即时通知与 7 天逾期红框预警。', ms: 'Bahagi resit penuh atau item tertentu dengan amaran segera & tanda tertunggak 7 hari.' },
  'Tuned AI Co-Pilot': { zh: '微调 AI 理财助手', ms: 'Pembantu AI Terlatih' },
  'Executes verified ledger actions under strict role-based permissions.': { zh: '在严格角色权限校验下精准执行账本增删改查与分析。', ms: 'Melaksanakan tindakan lejar yang disahkan di bawah kebenaran peranan ketat.' },
  'Full Audit & Scale': { zh: '全审计与百万级扩展', ms: 'Audit Penuh & Skala Besar' },
  'Indexed for 1M+ records with complete Super Admin audit traceability.': { zh: '面向百万级数据建立高性能索引，超级管理员全程审计可追溯。', ms: 'Diindeks untuk 1J+ rekod dengan kebolehkesanan audit Super Admin penuh.' },
  'JWT + Refresh': { zh: 'JWT 双令牌机制', ms: 'JWT + Token Segar Semula' },
  '1h Idle Protection': { zh: '1 小时无操作保护', ms: 'Perlindungan 1 Jam Melahu' },
  '1h Auto Logout': { zh: '1 小时自动登出', ms: 'Log Keluar Auto 1j' },
  'Secure Workspace Access': { zh: '安全工作空间登录', ms: 'Akses Ruang Kerja Selamat' },
  'Welcome Back': { zh: '欢迎回来', ms: 'Selamat Kembali' },
  'Sign in with your User Name or Email to access your live financial studio.': { zh: '使用你的用户名或邮箱登录实时财务管理工作室。', ms: 'Log masuk dengan Nama Pengguna atau E-mel untuk mengakses studio kewangan anda.' },
  'User Name / Email *': { zh: '用户名 / 邮箱 *', ms: 'Nama Pengguna / E-mel *' },
  'User Name *': { zh: '用户名 *', ms: 'Nama Pengguna *' },
  'Email *': { zh: '邮箱 *', ms: 'E-mel *' },
  'Email': { zh: '邮箱', ms: 'E-mel' },
  'Password *': { zh: '密码 *', ms: 'Kata Laluan *' },
  'Reset Password?': { zh: '忘记密码？', ms: 'Set Semula Kata Laluan?' },
  'Remember Me (Save Email)': { zh: '记住我（保存邮箱）', ms: 'Ingat Saya (Simpan E-mel)' },
  'Sign In': { zh: '立即登录', ms: 'Log Masuk' },
  'Signing In...': { zh: '正在登录...', ms: 'Sedang Log Masuk...' },
  'New To Tracker System App?': { zh: '还没有账号？', ms: 'Baru Menggunakan Tracker System App?' },
  'Create Account': { zh: '创建账号', ms: 'Cipta Akaun' },
  'Creating Account...': { zh: '正在创建账号...', ms: 'Mencipta Akaun...' },
  'Already Have An Account?': { zh: '已经有账号了？', ms: 'Sudah Mempunyai Akaun?' },
  'Start Free In Seconds · Upgrade Anytime': { zh: '几秒免费开户 · 随时灵活升级', ms: 'Mula Percuma Dalam Beberapa Saat · Naik Taraf Bila-Bila Masa' },
  'Build Your Personal & Business Ledger With Confidence.': { zh: '自信打造你的个人与商业智能账本。', ms: 'Bina Lejar Peribadi & Perniagaan Anda Dengan Yakin.' },
  'Every account gets live PostgreSQL cash-flow analytics, itemized expense and income records, smart friend split alerts, saved payment card management, and an AI financial assistant.': {
    zh: '每个账号都享有实时 PostgreSQL 现金流分析、商品级收支记录、好友分账提醒、支付卡管理以及 AI 财务助手。',
    ms: 'Setiap akaun mendapat analitik aliran tunai PostgreSQL langsung, rekod perbelanjaan & pendapatan terperinci, amaran kongsi bil, pengurusan kad dan pembantu kewangan AI.',
  },
  'Unified Income & Expense Line Items': { zh: '统一收支商品明细行', ms: 'Baris Item Pendapatan & Perbelanjaan Bersepadu' },
  'Track original prices, taxes, quantities, payment methods, and AI-scanned receipts.': { zh: '精准追踪原价、税额、数量、支付方式以及 AI 扫描收据。', ms: 'Jejaki harga asal, cukai, kuantiti, kaedah bayaran dan resit imbasan AI.' },
  'Real-Time Split & 7-Day Overdue Alerts': { zh: '实时分账与 7 天逾期预警', ms: 'Amaran Kongsi Bil Masa Nyata & Tertunggak 7 Hari' },
  'Know immediately when friends pay or when shared tabs pass one week unpaid.': { zh: '好友付款立即提醒，超过一周未还自动红框置顶警示。', ms: 'Ketahui serta-merta apabila rakan membayar atau apabila bil tertunggak melebihi seminggu.' },
  'Full Payment Card & Subscription Control': { zh: '完整的支付卡与订阅控制', ms: 'Kawalan Penuh Kad Pembayaran & Langganan' },
  'Add, view, update, and remove cards safely without storing raw card numbers.': { zh: '安全新增、查看、编辑和删除支付卡，绝不存储完整卡号与 CVV。', ms: 'Tambah, lihat, kemas kini dan padam kad dengan selamat tanpa menyimpan nombor kad penuh.' },
  'Bcrypt + UUID + RBAC Protected': { zh: 'Bcrypt + UUID + RBAC 多重防护', ms: 'Dilindungi Bcrypt + UUID + RBAC' },
  'Free Plan Included': { zh: '注册即享免费套餐', ms: 'Termasuk Pelan Percuma' },
  'Enter your User Name, Email, and a strong password to get started.': { zh: '输入用户名、邮箱与强密码即可开启使用。', ms: 'Masukkan Nama Pengguna, E-mel dan kata laluan kukuh untuk bermula.' },
  '8+ Chars': { zh: '至少 8 位', ms: '8+ Aksara' },
  'Uppercase': { zh: '大写字母', ms: 'Huruf Besar' },
  'Lowercase': { zh: '小写字母', ms: 'Huruf Kecil' },
  'Number': { zh: '数字', ms: 'Nombor' },
  'Symbol': { zh: '特殊符号', ms: 'Simbol' },
  'Reset Password': { zh: '重置密码', ms: 'Set Semula Kata Laluan' },
  'Request A 6-Digit Verification Code For Your Account.': { zh: '获取 6 位安全验证码以重置账号密码。', ms: 'Minta Kod Pengesahan 6 Digit Untuk Akaun Anda.' },
  'Enter The Verification Code And Your New Strong Password.': { zh: '输入 6 位验证码并设置新的强密码。', ms: 'Masukkan Kod Pengesahan Dan Kata Laluan Baharu Anda.' },
  '6-Digit Verification Code *': { zh: '6 位验证码 *', ms: 'Kod Pengesahan 6 Digit *' },
  'New Password *': { zh: '新密码 *', ms: 'Kata Laluan Baharu *' },
  'Send Verification Code': { zh: '发送验证码', ms: 'Hantar Kod Pengesahan' },
  'Generating Code...': { zh: '正在生成验证码...', ms: 'Menjana Kod...' },
  'Confirm Password Reset': { zh: '确认重置密码', ms: 'Sahkan Set Semula Kata Laluan' },
  'Updating Password...': { zh: '正在更新密码...', ms: 'Mengemas Kini Kata Laluan...' },
  'Back To Sign In': { zh: '返回登录页面', ms: 'Kembali Ke Log Masuk' },
  'Signed In Successfully': { zh: '登录成功', ms: 'Berjaya Log Masuk' },
  'Sign In Failed': { zh: '登录失败', ms: 'Log Masuk Gagal' },
  'Account Created': { zh: '账号创建成功', ms: 'Akaun Berjaya Dicipta' },
  'Registration Failed': { zh: '注册失败', ms: 'Pendaftaran Gagal' },
  'Welcome To Tracker System App! Your Workspace Is Ready.': { zh: '欢迎加入 Tracker System！你的专属工作空间已准备就绪。', ms: 'Selamat datang ke Tracker System App! Ruang kerja anda sudah sedia.' },
  'Auto Logged Out': { zh: '超时自动登出', ms: 'Log Keluar Automatik' },
  'You Were Automatically Signed Out After 1 Hour Of Inactivity.': { zh: '因超过 1 小时无任何操作，系统已为你自动安全登出。', ms: 'Anda telah dilog keluar secara automatik selepas 1 jam tidak aktif.' },
  'Session Expired': { zh: '会话已过期', ms: 'Sesi Tamat Tempoh' },
  'Verification Code Sent': { zh: '验证码已发送', ms: 'Kod Pengesahan Dihantar' },
  'Password Reset Complete': { zh: '密码重置成功', ms: 'Set Semula Kata Laluan Selesai' },
  'Password Reset Failed': { zh: '密码重置失败', ms: 'Set Semula Kata Laluan Gagal' },
  'Reset Request Failed': { zh: '验证码请求失败', ms: 'Permintaan Set Semula Gagal' },

  // === 通用按钮、筛选与分页 ===
  'Refresh': { zh: '刷新', ms: 'Muat Semula' },
  'Refresh Data': { zh: '刷新数据', ms: 'Muat Semula Data' },
  'Reset': { zh: '重置', ms: 'Set Semula' },
  'Reset Filters': { zh: '重置筛选', ms: 'Set Semula Penapis' },
  'From': { zh: '从', ms: 'Dari' },
  'To': { zh: '至', ms: 'Hingga' },
  'All': { zh: '全部', ms: 'Semua' },
  'All Years': { zh: '全部年份', ms: 'Semua Tahun' },
  'Filter By Month': { zh: '按月份筛选', ms: 'Tapis Mengikut Bulan' },
  'View': { zh: '查看', ms: 'Lihat' },
  'Edit': { zh: '编辑', ms: 'Sunting' },
  'Delete': { zh: '删除', ms: 'Padam' },
  'Close': { zh: '关闭', ms: 'Tutup' },
  'Cancel': { zh: '取消', ms: 'Batal' },
  'Save': { zh: '保存', ms: 'Simpan' },
  'Saving...': { zh: '保存中...', ms: 'Menyimpan...' },
  'Updating...': { zh: '更新中...', ms: 'Mengemas kini...' },
  'Deleting...': { zh: '删除中...', ms: 'Memadam...' },
  'Scanning...': { zh: '扫描识别中...', ms: 'Mengimbas...' },
  'Tagging...': { zh: '标记中...', ms: 'Menanda...' },
  'Thinking...': { zh: '思考中...', ms: 'Sedang Berfikir...' },
  'Analyzing...': { zh: '分析中...', ms: 'Menganalisis...' },
  'Processing Payment...': { zh: '支付处理中...', ms: 'Memproses Bayaran...' },
  'Send': { zh: '发送', ms: 'Hantar' },
  'New': { zh: '新建', ms: 'Baharu' },
  'Prev': { zh: '上一页', ms: 'Sebelum' },
  'Next': { zh: '下一页', ms: 'Seterusnya' },
  'Showing': { zh: '当前显示', ms: 'Memaparkan' },
  'Close Modal': { zh: '关闭弹窗', ms: 'Tutup Tetingkap' },
  'Close Alert': { zh: '关闭提示', ms: 'Tutup Amaran' },
  'Confirm Deletion': { zh: '确认删除', ms: 'Sahkan Pemadaman' },
  'This Action Cannot Be Undone.': { zh: '此操作执行后将无法撤销。', ms: 'Tindakan ini tidak boleh dibuat asal.' },
  'Delete Record': { zh: '删除记录', ms: 'Padam Rekod' },
  'Page Access Restricted': { zh: '页面访问受限', ms: 'Akses Halaman Terhad' },
  'View Subscription Plans': { zh: '查看订阅套餐', ms: 'Lihat Pelan Langganan' },
  'Back To Dashboard': { zh: '返回仪表盘', ms: 'Kembali Ke Papan Pemuka' },
  'Preparing Your Workspace...': { zh: '正在准备你的工作空间...', ms: 'Menyediakan Ruang Kerja Anda...' },
  'Preparing Workspace...': { zh: '正在准备空间...', ms: 'Menyediakan Ruang Kerja...' },
  'Opening Tracker System App...': { zh: '正在打开 Tracker System...', ms: 'Membuka Tracker System App...' },
  'Loading Page...': { zh: '页面加载中...', ms: 'Memuatkan Halaman...' },

  // === Dashboard 仪表盘 ===
  'Total Income': { zh: '总收入', ms: 'Jumlah Pendapatan' },
  'Total Expense': { zh: '总支出', ms: 'Jumlah Perbelanjaan' },
  'Net Cash Flow': { zh: '净现金流', ms: 'Aliran Tunai Bersih' },
  'Unpaid Splits': { zh: '未结算分账', ms: 'Bil Belum Dibayar' },
  'Live Database Inflows': { zh: '实时数据库收入汇总', ms: 'Aliran Masuk Pangkalan Data Langsung' },
  'Manual & AI Scanned': { zh: '手动录入与 AI 扫描', ms: 'Manual & Imbasan AI' },
  'Income Vs Expense Trend': { zh: '收入与支出趋势', ms: 'Trend Pendapatan Vs Perbelanjaan' },
  '6-Month Cash Flow Trajectory From PostgreSQL': { zh: '来自 PostgreSQL 的近 6 个月现金流走势', ms: 'Trajektori Aliran Tunai 6 Bulan Dari PostgreSQL' },
  'All Cash Flow': { zh: '全部现金流', ms: 'Semua Aliran Tunai' },
  'Expense Focus': { zh: '专注支出', ms: 'Fokus Perbelanjaan' },
  'Monthly Net Cash Flow': { zh: '月度净现金流', ms: 'Aliran Tunai Bersih Bulanan' },
  'Monthly Surplus After Expenses': { zh: '扣除支出后的每月盈余', ms: 'Lebihan Bulanan Selepas Perbelanjaan' },
  'Expense Category Mix': { zh: '支出分类占比', ms: 'Campuran Kategori Perbelanjaan' },
  'Distribution & Share By Category': { zh: '按分类统计的支出分布与比例', ms: 'Taburan & Bahagian Mengikut Kategori' },
  'Total': { zh: '总计', ms: 'Jumlah' },
  'Manage Expenses': { zh: '管理支出', ms: 'Urus Perbelanjaan' },
  'No Expense Data In Database Yet.': { zh: '数据库中暂无支出数据。', ms: 'Tiada Data Perbelanjaan Dalam Pangkalan Data Lagi.' },
  'No Ledger Activity Recorded Yet.': { zh: '暂无账本交易记录。', ms: 'Tiada Aktiviti Lejar Direkodkan Lagi.' },
  'Upgrade Your Free Plan To Premium Or Luxury Plan': { zh: '升级免费套餐至 Premium 或 Luxury 套餐解锁更多额度', ms: 'Naik Taraf Pelan Percuma Ke Premium Atau Luxury' },
  'Recommended Upgrade: Luxury Plan For Unlimited AI': { zh: '推荐升级：Luxury 套餐享无限次 AI 分析与扫描', ms: 'Cadangan Naik Taraf: Pelan Luxury Untuk AI Tanpa Had' },
  'Explore Plans': { zh: '探索套餐', ms: 'Terokai Pelan' },
  'Upgrade To Luxury': { zh: '升级至 Luxury', ms: 'Naik Taraf Ke Luxury' },
  'Dashboard Refreshed': { zh: '仪表盘已刷新', ms: 'Papan Pemuka Dimuat Semula' },
  'Live Database Metrics Updated.': { zh: '实时数据库指标已同步更新。', ms: 'Metrik Pangkalan Data Langsung Dikemas Kini.' },
  'Dashboard Load Failed': { zh: '仪表盘加载失败', ms: 'Gagal Memuatkan Papan Pemuka' },

  // === AI Chatbot ===
  'New Conversation': { zh: '新建对话', ms: 'Perbualan Baharu' },
  'Refresh Chat History': { zh: '刷新聊天记录', ms: 'Muat Semula Sejarah Sembang' },
  'Delete Conversation': { zh: '删除对话', ms: 'Padam Perbualan' },
  'Run Full AI Analysis': { zh: '一键全面 AI 分析', ms: 'Jalankan Analisis AI Penuh' },
  'Fine-Tuned · RBAC Function Calling': { zh: '微调模型 · RBAC 权限工具调用', ms: 'Penalaan Halus · Panggilan Fungsi RBAC' },
  'Guarded Python AI · Direct Ledger Actions · PostgreSQL Saved': { zh: '安全护栏 Python AI · 直接操作账本 · PostgreSQL 持久保存', ms: 'AI Python Terkawal · Tindakan Lejar Terus · Disimpan PostgreSQL' },
  'Loading Saved AI Conversations From Database...': { zh: '正在从数据库加载历史 AI 对话...', ms: 'Memuatkan Perbualan AI Tersimpan Dari Pangkalan Data...' },
  '小追 (Aria) · AI Financial Assistant': { zh: '小追 (Aria) · AI 智能财务助手', ms: 'Aria · Pembantu Kewangan AI' },
  '小追 (Aria) · Tracker System AI Assistant': { zh: '小追 (Aria) · Tracker System AI 助手', ms: 'Aria · Pembantu AI Tracker System' },
  '告诉我记账、批量存入 Expense、分析仪表盘、分账、支付卡或套餐建议...': {
    zh: '告诉我记账、批量存入 Expense、分析仪表盘、分账、支付卡或套餐建议...',
    ms: 'Beritahu saya untuk rekod belanja, analisis papan pemuka, kongsi bil, kad atau pelan...',
  },
  'Ask me to add expenses/income, analyze dashboard, split bills, manage cards or plans...': {
    zh: '告诉我记账、批量存入支出/收入、分析仪表盘、分账、管理支付卡或套餐建议...',
    ms: 'Minta saya rekod belanja/pendapatan, analisis papan pemuka, kongsi bil, urus kad atau pelan...',
  },
  'AI Action Completed': { zh: 'AI 操作已完成', ms: 'Tindakan AI Selesai' },
  'AI Replied': { zh: 'AI 已回复', ms: 'AI Telah Membalas' },
  'AI Response Saved To Database.': { zh: 'AI 回复已安全存入数据库。', ms: 'Balasan AI Disimpan Ke Pangkalan Data.' },
  'AI Analysis Complete': { zh: 'AI 财务分析完成', ms: 'Analisis AI Selesai' },
  'AI Analysis Unavailable': { zh: 'AI 分析暂不可用', ms: 'Analisis AI Tidak Tersedia' },
  'AI Chat Load Failed': { zh: 'AI 聊天加载失败', ms: 'Gagal Memuatkan Sembang AI' },
  'AI Chat Unavailable': { zh: 'AI 聊天暂不可用', ms: 'Sembang AI Tidak Tersedia' },
  'Conversation Deleted': { zh: '对话已删除', ms: 'Perbualan Dipadam' },
  'AI Chat Session Deleted From Database.': { zh: 'AI 对话会话已从数据库删除。', ms: 'Sesi Sembang AI Dipadam Dari Pangkalan Data.' },
  'New AI Chat Session Created In Database.': { zh: '已在数据库中创建新的 AI 对话会话。', ms: 'Sesi Sembang AI Baharu Dicipta Dalam Pangkalan Data.' },
  'Create Conversation Failed': { zh: '创建对话失败', ms: 'Gagal Mencipta Perbualan' },

  // === Expense Tracker 支出页面 ===
  'Add Expense': { zh: '新增支出', ms: 'Tambah Perbelanjaan' },
  'Edit Expense': { zh: '编辑支出', ms: 'Sunting Perbelanjaan' },
  'Delete Expense': { zh: '删除支出', ms: 'Padam Perbelanjaan' },
  'Delete Expense Record': { zh: '删除支出记录', ms: 'Padam Rekod Perbelanjaan' },
  'Expense Details': { zh: '支出详情', ms: 'Butiran Perbelanjaan' },
  'AI Receipt Scan': { zh: 'AI 收据扫描', ms: 'Imbas Resit AI' },
  'Split / Tag': { zh: '分账 / 标记', ms: 'Kongsi / Tag' },
  'Split / Tag Friend': { zh: '好友分账与标记', ms: 'Kongsi Bil / Tag Rakan' },
  'Items Name': { zh: '项目名称', ms: 'Nama Item' },
  'Items Name *': { zh: '项目名称 *', ms: 'Nama Item *' },
  'Category': { zh: '分类', ms: 'Kategori' },
  'Category *': { zh: '分类 *', ms: 'Kategori *' },
  'Date': { zh: '日期', ms: 'Tarikh' },
  'Date *': { zh: '日期 *', ms: 'Tarikh *' },
  'Time': { zh: '时间', ms: 'Masa' },
  'Time *': { zh: '时间 *', ms: 'Masa *' },
  'Original Total Price': { zh: '原始总价', ms: 'Jumlah Harga Asal' },
  'Original Total Price:': { zh: '原始总价：', ms: 'Jumlah Harga Asal:' },
  'Total Tax': { zh: '总税额', ms: 'Jumlah Cukai' },
  'Total Tax:': { zh: '总税额：', ms: 'Jumlah Cukai:' },
  'Total Price': { zh: '总价', ms: 'Jumlah Harga' },
  'Total Price:': { zh: '总价：', ms: 'Jumlah Harga:' },
  'Payment Method': { zh: '支付方式', ms: 'Kaedah Pembayaran' },
  'Payment Method *': { zh: '支付方式 *', ms: 'Kaedah Pembayaran *' },
  'Source': { zh: '来源', ms: 'Sumber' },
  'Actions': { zh: '操作', ms: 'Tindakan' },
  'Action': { zh: '操作', ms: 'Tindakan' },
  'Action *': { zh: '操作 *', ms: 'Tindakan *' },
  'Items Line': { zh: '商品明细行', ms: 'Baris Item' },
  'Items Line (Items Name · Quantity · Original Price · Tax · Total Price)': {
    zh: '商品明细行（名称 · 数量 · 单价 · 税额 · 小计）',
    ms: 'Baris Item (Nama Item · Kuantiti · Harga Asal · Cukai · Jumlah Harga)',
  },
  'Add Line Item': { zh: '添加明细行', ms: 'Tambah Baris Item' },
  'Remove Item': { zh: '移除该项', ms: 'Buang Item' },
  'Item Name': { zh: '商品名称', ms: 'Nama Item' },
  'Quantity': { zh: '数量', ms: 'Kuantiti' },
  'Original Price': { zh: '原价', ms: 'Harga Asal' },
  'Tax': { zh: '税额', ms: 'Cukai' },
  'Notes': { zh: '备注', ms: 'Nota' },
  'Loading Expenses...': { zh: '正在加载支出记录...', ms: 'Memuatkan Perbelanjaan...' },
  'No Expense Records Found.': { zh: '未找到支出记录。', ms: 'Tiada Rekod Perbelanjaan Ditemui.' },
  'No Line Items Attached.': { zh: '未附加商品明细行。', ms: 'Tiada Baris Item Dilampirkan.' },
  'Expenses Refreshed': { zh: '支出记录已刷新', ms: 'Perbelanjaan Dimuat Semula' },
  'Expense Records Synced With Database.': { zh: '支出记录已与数据库同步。', ms: 'Rekod Perbelanjaan Disegerakkan Dengan Pangkalan Data.' },
  'Expense Added': { zh: '支出已新增', ms: 'Perbelanjaan Ditambah' },
  'Expense Updated': { zh: '支出已更新', ms: 'Perbelanjaan Dikemas Kini' },
  'Expense Deleted': { zh: '支出已删除', ms: 'Perbelanjaan Dipadam' },
  'AI Receipt Scan Saved': { zh: 'AI 收据扫描已保存', ms: 'Imbasan Resit AI Disimpan' },
  'AI Receipt Scan Failed': { zh: 'AI 收据扫描失败', ms: 'Imbasan Resit AI Gagal' },
  'Failed To Load Expenses': { zh: '加载支出失败', ms: 'Gagal Memuatkan Perbelanjaan' },

  // === Income Records 收入页面 ===
  'Add Income': { zh: '新增收入', ms: 'Tambah Pendapatan' },
  'Edit Income': { zh: '编辑收入', ms: 'Sunting Pendapatan' },
  'Delete Income': { zh: '删除收入', ms: 'Padam Pendapatan' },
  'Delete Income Record': { zh: '删除收入记录', ms: 'Padam Rekod Pendapatan' },
  'Income Details': { zh: '收入详情', ms: 'Butiran Pendapatan' },
  'AI Slip Scan': { zh: 'AI 单据扫描', ms: 'Imbas Slip AI' },
  'Income Name': { zh: '收入名称', ms: 'Nama Pendapatan' },
  'Income Name *': { zh: '收入名称 *', ms: 'Nama Pendapatan *' },
  'Reference': { zh: '参考编号', ms: 'Rujukan' },
  'Total Amount': { zh: '总金额', ms: 'Jumlah Amaun' },
  'Add Product Item': { zh: '添加产品明细', ms: 'Tambah Item Produk' },
  'Product Name': { zh: '产品名称', ms: 'Nama Produk' },
  'Items Line (Optional For Multi-Product Sales: Items Name · Quantity · Original Price · Tax · Total Price)': {
    zh: '商品明细行（多产品销售可选：商品名称 · 数量 · 原价 · 税额 · 总价）',
    ms: 'Baris Item (Pilihan Untuk Jualan Pelbagai Produk: Nama · Kuantiti · Harga Asal · Cukai · Jumlah)',
  },
  'Loading Income Records...': { zh: '正在加载收入记录...', ms: 'Memuatkan Rekod Pendapatan...' },
  'No Income Records Found.': { zh: '未找到收入记录。', ms: 'Tiada Rekod Pendapatan Ditemui.' },
  'Income Refreshed': { zh: '收入记录已刷新', ms: 'Pendapatan Dimuat Semula' },
  'Income Records Synced With Database.': { zh: '收入记录已与数据库同步。', ms: 'Rekod Pendapatan Disegerakkan Dengan Pangkalan Data.' },
  'Income Added': { zh: '收入已新增', ms: 'Pendapatan Ditambah' },
  'Income Updated': { zh: '收入已更新', ms: 'Pendapatan Dikemas Kini' },
  'Income Deleted': { zh: '收入已删除', ms: 'Pendapatan Dipadam' },
  'AI Income Slip Saved': { zh: 'AI 收入单据已保存', ms: 'Slip Pendapatan AI Disimpan' },
  'AI Slip Scan Failed': { zh: 'AI 单据扫描失败', ms: 'Imbasan Slip AI Gagal' },
  'Failed To Load Income': { zh: '加载收入失败', ms: 'Gagal Memuatkan Pendapatan' },

  // === Friend Splits & Tags 好友分账页面 ===
  'Add Friend Split': { zh: '新增好友分账', ms: 'Tambah Kongsi Bil Rakan' },
  'Create Friend Split': { zh: '创建好友分账', ms: 'Cipta Kongsi Bil Rakan' },
  'Edit Friend Split': { zh: '编辑好友分账', ms: 'Sunting Kongsi Bil Rakan' },
  'Edit Split': { zh: '编辑分账', ms: 'Sunting Kongsi Bil' },
  'Update Split': { zh: '更新分账', ms: 'Kemas Kini Kongsi Bil' },
  'Delete Friend Split': { zh: '删除好友分账', ms: 'Padam Kongsi Bil Rakan' },
  'Delete Split': { zh: '删除分账', ms: 'Padam Kongsi Bil' },
  'Friend Split Details': { zh: '好友分账详情', ms: 'Butiran Kongsi Bil Rakan' },
  'Friend Name': { zh: '好友姓名', ms: 'Nama Rakan' },
  'Friend Name *': { zh: '好友姓名 *', ms: 'Nama Rakan *' },
  'Payment Date': { zh: '付款日期', ms: 'Tarikh Bayaran' },
  'Payment Date & Time': { zh: '付款日期与时间', ms: 'Tarikh & Masa Bayaran' },
  'Status': { zh: '状态', ms: 'Status' },
  'Status *': { zh: '状态 *', ms: 'Status *' },
  'Status:': { zh: '状态：', ms: 'Status:' },
  'Paid': { zh: '已付款', ms: 'Dibayar' },
  'Unpaid': { zh: '未付款', ms: 'Belum Dibayar' },
  'Mark Paid': { zh: '标记已付', ms: 'Tanda Dibayar' },
  'Remind': { zh: '提醒', ms: 'Ingatkan' },
  'Remind Friend': { zh: '提醒好友', ms: 'Ingatkan Rakan' },
  'Split Mode': { zh: '分账模式', ms: 'Mod Kongsi Bil' },
  'Pay Full Expense Record': { zh: '支付整笔支出账单', ms: 'Bayar Rekod Perbelanjaan Penuh' },
  'Pay Selected Items Line': { zh: '仅支付勾选的商品明细', ms: 'Bayar Baris Item Dipilih' },
  'Split Full Expense Or Select Specific Line Items': { zh: '选择整笔账单分账或勾选指定商品明细行', ms: 'Bahagi Perbelanjaan Penuh Atau Pilih Baris Item Tertentu' },
  'Total Price To Split': { zh: '分账总金额', ms: 'Jumlah Harga Untuk Dibahagi' },
  'Select Expense Record *': { zh: '选择支出记录 *', ms: 'Pilih Rekod Perbelanjaan *' },
  'Select Friend': { zh: '选择好友', ms: 'Pilih Rakan' },
  'Select Friend *': { zh: '选择好友 *', ms: 'Pilih Rakan *' },
  'Overdue 7+ Days': { zh: '逾期超过 7 天', ms: 'Tertunggak 7+ Hari' },
  'Action Required': { zh: '需跟进处理', ms: 'Tindakan Diperlukan' },
  'These Tagged Friend Splits Have Been Unpaid For More Than 7 Days.': {
    zh: '以下被标记的好友分账已超过 7 天（1 星期）仍未付款，请及时提醒好友。',
    ms: 'Bil rakan yang ditanda berikut masih belum dibayar melebihi 7 hari.',
  },
  'Loading Friend Splits...': { zh: '正在加载好友分账...', ms: 'Memuatkan Kongsi Bil Rakan...' },
  'No Split Records Found.': { zh: '未找到分账记录。', ms: 'Tiada Rekod Kongsi Bil Ditemui.' },
  'Friend Splits Refreshed': { zh: '好友分账已刷新', ms: 'Kongsi Bil Dimuat Semula' },
  'Latest Split Records Loaded.': { zh: '最新分账记录已加载。', ms: 'Rekod Kongsi Bil Terkini Dimuatkan.' },
  'Friend Split Created': { zh: '好友分账已创建', ms: 'Kongsi Bil Rakan Dicipta' },
  'Friend Split Updated': { zh: '好友分账已更新', ms: 'Kongsi Bil Rakan Dikemas Kini' },
  'Split Paid': { zh: '分账已付款', ms: 'Kongsi Bil Dibayar' },
  'Split Removed': { zh: '分账已删除', ms: 'Kongsi Bil Dipadam' },
  'Reminder Sent': { zh: '提醒已发送', ms: 'Peringatan Dihantar' },
  'Reminder Failed': { zh: '发送提醒失败', ms: 'Peringatan Gagal' },
  'Payment Confirmed & Notified': { zh: '已确认付款并通知对方', ms: 'Bayaran Disahkan & Dimaklumkan' },
  'Payment Note': { zh: '付款备注', ms: 'Nota Bayaran' },
  'Failed To Load Friend Splits': { zh: '加载好友分账失败', ms: 'Gagal Memuatkan Kongsi Bil' },
  'Tag Friend Failed': { zh: '标记好友失败', ms: 'Gagal Menanda Rakan' },
  'Create Split Failed': { zh: '创建分账失败', ms: 'Gagal Mencipta Kongsi Bil' },

  // === Friend Records 好友记录页面 ===
  'Add Friend Record': { zh: '新增好友记录', ms: 'Tambah Rekod Rakan' },
  'Edit Friend': { zh: '编辑好友', ms: 'Sunting Rakan' },
  'Delete Friend': { zh: '删除好友', ms: 'Padam Rakan' },
  'Delete Friend Record': { zh: '删除好友记录', ms: 'Padam Rekod Rakan' },
  'Friend Record Details': { zh: '好友记录详情', ms: 'Butiran Rekod Rakan' },
  'Record Date': { zh: '记录日期', ms: 'Tarikh Rekod' },
  'Record Time': { zh: '记录时间', ms: 'Masa Rekod' },
  'Record Date & Record Time Update Automatically On Save': { zh: '保存时系统自动更新记录日期与记录时间', ms: 'Tarikh & Masa Rekod Dikemas Kini Secara Automatik Semasa Disimpan' },
  'Email (Optional)': { zh: '邮箱（可选）', ms: 'E-mel (Pilihan)' },
  'Phone (Optional)': { zh: '手机号（可选）', ms: 'Telefon (Pilihan)' },
  'Phone': { zh: '电话', ms: 'Telefon' },
  'Phone Number': { zh: '手机号码', ms: 'Nombor Telefon' },
  'Loading Friend Records...': { zh: '正在加载好友记录...', ms: 'Memuatkan Rekod Rakan...' },
  'No Friend Records Found.': { zh: '未找到好友记录。', ms: 'Tiada Rekod Rakan Ditemui.' },
  'Friend Records Refreshed': { zh: '好友记录已刷新', ms: 'Rekod Rakan Dimuat Semula' },
  'Friend Directory Synced With Database.': { zh: '好友通讯录已与数据库同步。', ms: 'Direktori Rakan Disegerakkan Dengan Pangkalan Data.' },
  'Friend Record Added': { zh: '好友记录已新增', ms: 'Rekod Rakan Ditambah' },
  'Friend Record Updated': { zh: '好友记录已更新', ms: 'Rekod Rakan Dikemas Kini' },
  'Friend Record Deleted': { zh: '好友记录已删除', ms: 'Rekod Rakan Dipadam' },
  'Failed To Load Friend Records': { zh: '加载好友记录失败', ms: 'Gagal Memuatkan Rekod Rakan' },

  // === Notifications 通知页面 ===
  'Unread': { zh: '未读', ms: 'Belum Dibaca' },
  'Read': { zh: '已读', ms: 'Sudah Dibaca' },
  'Mark As Read': { zh: '标为已读', ms: 'Tanda Dibaca' },
  'Marked As Read': { zh: '已标记为已读', ms: 'Ditanda Sebagai Dibaca' },
  'All Caught Up': { zh: '全部已读', ms: 'Semua Sudah Dibaca' },
  'Friend Tagged You': { zh: '好友标记你付款', ms: 'Rakan Menanda Anda' },
  'Friend Paid': { zh: '好友已付款', ms: 'Rakan Telah Membayar' },
  'Notification Details': { zh: '通知详情', ms: 'Butiran Notifikasi' },
  'Loading Notifications...': { zh: '正在加载通知...', ms: 'Memuatkan Notifikasi...' },
  'No Notifications Found': { zh: '暂无通知消息', ms: 'Tiada Notifikasi Ditemui' },
  'Notifications Refreshed': { zh: '通知已刷新', ms: 'Notifikasi Dimuat Semula' },
  'Latest Notifications Loaded.': { zh: '最新通知消息已加载。', ms: 'Notifikasi Terkini Dimuatkan.' },
  'Failed To Load Notifications': { zh: '加载通知失败', ms: 'Gagal Memuatkan Notifikasi' },

  // === Subscription Plans & Billing ===
  'Monthly Billing': { zh: '按月付费', ms: 'Bil Bulanan' },
  'Annual Billing (Save ~17%)': { zh: '按年付费（立省约 17%）', ms: 'Bil Tahunan (Jimat ~17%)' },
  'Monthly': { zh: '月付', ms: 'Bulanan' },
  'Annual': { zh: '年付', ms: 'Tahunan' },
  'Current': { zh: '当前方案', ms: 'Semasa' },
  'Your Active Plan': { zh: '你当前生效的套餐', ms: 'Pelan Aktif Anda' },
  'Recommended': { zh: '推荐方案', ms: 'Disyorkan' },
  'Upgrade To Luxury Plan': { zh: '升级至 Luxury 套餐', ms: 'Naik Taraf Ke Pelan Luxury' },
  'Secure Card Checkout': { zh: '安全支付卡结账', ms: 'Pembayaran Kad Selamat' },
  'Enter A New Payment Card': { zh: '输入一张新的支付卡', ms: 'Masukkan Kad Pembayaran Baharu' },
  'Save Payment Card For Auto-Subscription': { zh: '保存此支付卡用于自动续费订阅', ms: 'Simpan Kad Untuk Langganan Automatik' },
  'Masked Card Details Are Vaulted And Auto-Renewed Each Cycle.': { zh: '仅安全存储脱敏卡号后四位，并在每个计费周期自动续费。', ms: 'Butiran kad bertopeng disimpan selamat dan diperbaharui secara automatik.' },
  'No Payment Card Required For Free Plan Activation.': { zh: '激活免费套餐无需绑定支付卡。', ms: 'Tiada kad pembayaran diperlukan untuk pengaktifan Pelan Percuma.' },
  'Subscription Activated': { zh: '订阅已激活', ms: 'Langganan Diaktifkan' },
  'Auto-Subscription Updated': { zh: '自动续费设置已更新', ms: 'Langganan Automatik Dikemas Kini' },
  'Payment Failed': { zh: '支付失败', ms: 'Pembayaran Gagal' },
  'Payment Update Failed': { zh: '付款更新失败', ms: 'Kemas Kini Bayaran Gagal' },
  'Included Features': { zh: '包含权益', ms: 'Ciri Termasuk' },
  'Auto-Renew': { zh: '自动续费', ms: 'Pembaharuan Auto' },
  'Auto-Renew Card': { zh: '自动续费卡', ms: 'Kad Pembaharuan Auto' },
  'Auto-Renew Opt-In': { zh: '已开通自动续费', ms: 'Langganan Auto Aktif' },

  // === My Payment Cards ===
  'Add Payment Card': { zh: '新增支付卡', ms: 'Tambah Kad Pembayaran' },
  'Edit Payment Card': { zh: '编辑支付卡', ms: 'Sunting Kad Pembayaran' },
  'Add Your First Card': { zh: '添加你的第一张卡片', ms: 'Tambah Kad Pertama Anda' },
  'Payment Card Details': { zh: '支付卡详情', ms: 'Butiran Kad Pembayaran' },
  'Delete Saved Payment Card': { zh: '删除已保存支付卡', ms: 'Padam Kad Pembayaran Tersimpan' },
  'Delete Card': { zh: '删除卡片', ms: 'Padam Kad' },
  'Save Card': { zh: '保存卡片', ms: 'Simpan Kad' },
  'Update Card': { zh: '更新卡片', ms: 'Kemas Kini Kad' },
  'Cardholder Name': { zh: '持卡人姓名', ms: 'Nama Pemegang Kad' },
  'Cardholder Name *': { zh: '持卡人姓名 *', ms: 'Nama Pemegang Kad *' },
  'Card Holder': { zh: '持卡人', ms: 'Pemegang Kad' },
  'Card Number *': { zh: '卡号 *', ms: 'Nombor Kad *' },
  'Replace Card Number (Optional)': { zh: '更换卡号（可选）', ms: 'Ganti Nombor Kad (Pilihan)' },
  'Card Brand': { zh: '卡组织品牌', ms: 'Jenama Kad' },
  'Brand': { zh: '品牌', ms: 'Jenama' },
  'Masked Number': { zh: '脱敏卡号', ms: 'Nombor Bertopeng' },
  'Expiry Date': { zh: '有效期', ms: 'Tarikh Luput' },
  'Expiry Date (MM/YY) *': { zh: '有效期 (MM/YY) *', ms: 'Tarikh Luput (MM/YY) *' },
  'Valid Thru': { zh: '有效期至', ms: 'Sah Hingga' },
  'CVV *': { zh: '安全码 CVV *', ms: 'CVV *' },
  'Default': { zh: '默认', ms: 'Lalai' },
  'Default Card': { zh: '默认卡片', ms: 'Kad Lalai' },
  'Set As Default Card': { zh: '设为默认支付卡', ms: 'Tetapkan Sebagai Kad Lalai' },
  'Allow Auto-Renewal': { zh: '允许自动续费', ms: 'Benarkan Pembaharuan Automatik' },
  'Auto-Renewal Consent': { zh: '自动续费授权', ms: 'Persetujuan Pembaharuan Auto' },
  'Auto-Renewal On': { zh: '自动续费已开启', ms: 'Pembaharuan Auto Aktif' },
  'Manual Only': { zh: '仅手动续费', ms: 'Manual Sahaja' },
  'Saved Timestamp': { zh: '保存时间', ms: 'Masa Disimpan' },
  'Saved Card': { zh: '已保存卡片', ms: 'Kad Tersimpan' },
  'Saved Cards': { zh: '已保存支付卡', ms: 'Kad Tersimpan' },
  'No Saved Payment Cards': { zh: '暂无已保存的支付卡', ms: 'Tiada Kad Pembayaran Tersimpan' },
  'Loading Payment Cards...': { zh: '正在加载支付卡...', ms: 'Memuatkan Kad Pembayaran...' },
  'Add a payment card below for fast subscription checkout and automated renewals. Full card numbers and CVV are never stored.': {
    zh: '在下方添加支付卡，享受快捷订阅结账与自动续费。系统绝不保存完整卡号与 CVV。',
    ms: 'Tambah kad pembayaran di bawah untuk pembayaran pantas dan pembaharuan automatik. Nombor kad penuh dan CVV tidak pernah disimpan.',
  },
  'Encrypted Vault · Raw Card Number & CVV Are Never Stored On Server': {
    zh: '加密保险库 · 服务器绝不保存完整明文卡号与 CVV',
    ms: 'Bilik Kebal Disulitkan · Nombor Kad Penuh & CVV Tidak Pernah Disimpan',
  },
  'Authorized Signature · Security Code': { zh: '授权签名 · 安全码', ms: 'Tandatangan Sah · Kod Keselamatan' },
  'Payment Cards Refreshed': { zh: '支付卡已刷新', ms: 'Kad Pembayaran Dimuat Semula' },
  'Saved Cards Synced With Database.': { zh: '已保存支付卡与数据库同步完成。', ms: 'Kad Tersimpan Disegerakkan Dengan Pangkalan Data.' },
  'Payment Card Added': { zh: '支付卡已添加', ms: 'Kad Pembayaran Ditambah' },
  'Payment Card Updated': { zh: '支付卡已更新', ms: 'Kad Pembayaran Dikemas Kini' },
  'Payment Card Deleted': { zh: '支付卡已删除', ms: 'Kad Pembayaran Dipadam' },
  'Failed To Load Payment Cards': { zh: '加载支付卡失败', ms: 'Gagal Memuatkan Kad Pembayaran' },

  // === Transactions 交易记录 ===
  'Receipt No': { zh: '收据编号', ms: 'No. Resit' },
  'Transaction Ref': { zh: '交易流水号', ms: 'Rujukan Transaksi' },
  'Plan': { zh: '套餐', ms: 'Pelan' },
  'Paid Date': { zh: '付款日期', ms: 'Tarikh Bayaran' },
  'Amount': { zh: '金额', ms: 'Amaun' },
  'View Receipt': { zh: '查看收据', ms: 'Lihat Resit' },
  'Official Receipt': { zh: '官方正式收据', ms: 'Resit Rasmi' },
  'Print Receipt': { zh: '打印收据', ms: 'Cetak Resit' },
  'Tracker System App Verified': { zh: 'Tracker System 官方核验', ms: 'Disahkan Tracker System App' },
  'Total Paid': { zh: '实付总额', ms: 'Jumlah Dibayar' },
  'Subscriber': { zh: '订阅人', ms: 'Pelanggan' },
  'Loading Transactions...': { zh: '正在加载交易记录...', ms: 'Memuatkan Transaksi...' },
  'No Transaction Records Found.': { zh: '未找到交易记录。', ms: 'Tiada Rekod Transaksi Ditemui.' },
  'Transactions Refreshed': { zh: '交易记录已刷新', ms: 'Transaksi Dimuat Semula' },
  'Latest Transaction Receipts Loaded.': { zh: '最新交易收据已加载。', ms: 'Resit Transaksi Terkini Dimuatkan.' },
  'Failed To Load Transactions': { zh: '加载交易记录失败', ms: 'Gagal Memuatkan Transaksi' },

  // === Profile & Security 个人资料 ===
  'Edit Profile': { zh: '编辑资料', ms: 'Sunting Profil' },
  'Update Profile': { zh: '更新资料', ms: 'Kemas Kini Profil' },
  'Personal Information': { zh: '个人资料信息', ms: 'Maklumat Peribadi' },
  'Click "Edit Profile" To Modify Your Account Details.': { zh: '点击“编辑资料”即可修改你的账号信息。', ms: 'Klik "Sunting Profil" untuk mengubah butiran akaun anda.' },
  'Edit Your Details Below And Click Update Profile.': { zh: '修改下方信息后点击“更新资料”即可保存。', ms: 'Sunting butiran di bawah dan klik Kemas Kini Profil.' },
  'Full Name': { zh: '姓名', ms: 'Nama Penuh' },
  'Full Name *': { zh: '姓名 *', ms: 'Nama Penuh *' },
  'Username *': { zh: '用户名 *', ms: 'Nama Pengguna *' },
  'Username (Optional)': { zh: '用户名（可选）', ms: 'Nama Pengguna (Pilihan)' },
  'Preferred Currency': { zh: '默认货币', ms: 'Mata Wang Pilihan' },
  'MYR — Malaysian Ringgit (RM)': { zh: 'MYR — 马来西亚林吉特 (RM)', ms: 'MYR — Ringgit Malaysia (RM)' },
  'USD — US Dollar ($)': { zh: 'USD — 美元 ($)', ms: 'USD — Dolar AS ($)' },
  'SGD — Singapore Dollar (S$)': { zh: 'SGD — 新加坡元 (S$)', ms: 'SGD — Dolar Singapura (S$)' },
  'Security & Password': { zh: '安全与密码设置', ms: 'Keselamatan & Kata Laluan' },
  'Auto Logout Triggers Automatically After 1 Hour Of Inactivity.': { zh: '超过 1 小时无任何操作时系统会自动安全登出。', ms: 'Log keluar automatik berlaku selepas 1 jam tidak aktif.' },
  'Current Password *': { zh: '当前密码 *', ms: 'Kata Laluan Semasa *' },
  'Update Password': { zh: '更新密码', ms: 'Kemas Kini Kata Laluan' },
  'Profile Refreshed': { zh: '个人资料已刷新', ms: 'Profil Dimuat Semula' },
  'Account Information Synced With Database.': { zh: '账号信息已与数据库同步。', ms: 'Maklumat Akaun Disegerakkan Dengan Pangkalan Data.' },
  'Profile Updated': { zh: '个人资料已更新', ms: 'Profil Dikemas Kini' },
  'Profile Update Failed': { zh: '资料更新失败', ms: 'Gagal Mengemas Kini Profil' },
  'Password Changed': { zh: '密码已修改', ms: 'Kata Laluan Ditukar' },
  'Password Update Failed': { zh: '密码修改失败', ms: 'Gagal Menukar Kata Laluan' },

  // === Admin 后台全部页面 ===
  'Total Users': { zh: '总用户数', ms: 'Jumlah Pengguna' },
  'Registered Accounts': { zh: '注册账号总数', ms: 'Akaun Berdaftar' },
  'Paid Subscribers': { zh: '付费订阅人数', ms: 'Pelanggan Berbayar' },
  'Subscription Revenue': { zh: '订阅总营收', ms: 'Hasil Langganan' },
  'Total Earned': { zh: '累计收益', ms: 'Jumlah Diperoleh' },
  'AI Calls': { zh: 'AI 调用次数', ms: 'Panggilan AI' },
  'All Platform Usage': { zh: '全平台总调用量', ms: 'Penggunaan Seluruh Platform' },
  'Platform Subscription Revenue Trend': { zh: '平台订阅营收趋势', ms: 'Trend Hasil Langganan Platform' },
  'Monthly Revenue Collected Across All User Subscriptions (MYR)': { zh: '全平台所有用户订阅的月度营收统计 (MYR)', ms: 'Hasil Bulanan Terkumpul Merentas Semua Langganan (MYR)' },
  'Subscription Plan Distribution': { zh: '订阅套餐分布', ms: 'Taburan Pelan Langganan' },
  'Active Subscribers By Plan Tier': { zh: '按套餐等级统计的活跃订阅者', ms: 'Pelanggan Aktif Mengikut Tahap Pelan' },
  'Users By Role': { zh: '按角色统计用户', ms: 'Pengguna Mengikut Peranan' },
  'Account Distribution Across All 5 Roles': { zh: '全部 5 个角色的账号数量分布', ms: 'Taburan Akaun Merentas Semua 5 Peranan' },
  'Overview Refreshed': { zh: '总览数据已刷新', ms: 'Gambaran Dimuat Semula' },
  'SaaS Analytics Synced With Database.': { zh: 'SaaS 统计数据已与数据库同步。', ms: 'Analitik SaaS Disegerakkan Dengan Pangkalan Data.' },
  'Overview Load Failed': { zh: '加载总览失败', ms: 'Gagal Memuatkan Gambaran' },

  // User Management
  'Add User': { zh: '新增用户', ms: 'Tambah Pengguna' },
  'Edit User': { zh: '编辑用户', ms: 'Sunting Pengguna' },
  'Delete User': { zh: '删除用户', ms: 'Padam Pengguna' },
  'Delete User Account': { zh: '删除用户账号', ms: 'Padam Akaun Pengguna' },
  'User Profile Details': { zh: '用户资料详情', ms: 'Butiran Profil Pengguna' },
  'Name': { zh: '姓名', ms: 'Nama' },
  'Name *': { zh: '姓名 *', ms: 'Nama *' },
  'Role': { zh: '角色', ms: 'Peranan' },
  'Active Plan': { zh: '当前套餐', ms: 'Pelan Aktif' },
  'Active Plans': { zh: '生效套餐', ms: 'Pelan Aktif' },
  'AI Used (Mo)': { zh: '本月 AI 已用', ms: 'AI Digunakan (Bln)' },
  'Joined': { zh: '加入日期', ms: 'Tarikh Daftar' },
  'User': { zh: '用户', ms: 'Pengguna' },
  'Role: All': { zh: '角色：全部', ms: 'Peranan: Semua' },
  'Loading Users...': { zh: '正在加载用户列表...', ms: 'Memuatkan Pengguna...' },
  'No User Accounts Found.': { zh: '未找到用户账号。', ms: 'Tiada Akaun Pengguna Ditemui.' },
  'Users Refreshed': { zh: '用户列表已刷新', ms: 'Senarai Pengguna Dimuat Semula' },
  'User Directory Synced With Database.': { zh: '用户目录已与数据库同步。', ms: 'Direktori Pengguna Disegerakkan Dengan Pangkalan Data.' },
  'User Created': { zh: '用户已创建', ms: 'Pengguna Dicipta' },
  'User Updated': { zh: '用户已更新', ms: 'Pengguna Dikemas Kini' },
  'User Deleted': { zh: '用户已删除', ms: 'Pengguna Dipadam' },
  'Failed To Load Users': { zh: '加载用户失败', ms: 'Gagal Memuatkan Pengguna' },

  // Plan & AI Quotas
  'Add Plan': { zh: '新增套餐', ms: 'Tambah Pelan' },
  'Delete Plan': { zh: '删除套餐', ms: 'Padam Pelan' },
  'Delete Subscription Plan': { zh: '删除订阅套餐', ms: 'Padam Pelan Langganan' },
  'Plan Name *': { zh: '套餐名称 *', ms: 'Nama Pelan *' },
  'Mapped Role': { zh: '对应角色', ms: 'Peranan Dipetakan' },
  'Monthly Price': { zh: '月付价格', ms: 'Harga Bulanan' },
  'Monthly Price (RM) *': { zh: '月付价格 (RM) *', ms: 'Harga Bulanan (RM) *' },
  'Annual Price': { zh: '年付价格', ms: 'Harga Tahunan' },
  'Annual Price (RM) *': { zh: '年付价格 (RM) *', ms: 'Harga Tahunan (RM) *' },
  'AI Monthly Quota': { zh: '每月 AI 额度', ms: 'Kuota AI Bulanan' },
  'Monthly AI Quota (-1 = Unlimited) *': { zh: '每月 AI 额度（-1 为无限）*', ms: 'Kuota AI Bulanan (-1 = Tanpa Had) *' },
  'Tagline': { zh: '套餐标语', ms: 'Slogan Pelan' },
  'Features (One Per Line)': { zh: '权益列表（每行一条）', ms: 'Ciri-Ciri (Satu Setiap Baris)' },
  'Recommended Badge': { zh: '推荐徽章', ms: 'Lencana Disyorkan' },
  'Loading Plans...': { zh: '正在加载套餐...', ms: 'Memuatkan Pelan...' },
  'No Plans Found': { zh: '暂无订阅套餐', ms: 'Tiada Pelan Ditemui' },
  'Plans Refreshed': { zh: '套餐列表已刷新', ms: 'Pelan Dimuat Semula' },
  'Plan & AI Quotas Synced With Database.': { zh: '套餐与 AI 额度已与数据库同步。', ms: 'Pelan & Kuota AI Disegerakkan Dengan Pangkalan Data.' },
  'Subscription Plans Synced With Database.': { zh: '订阅套餐已与数据库同步。', ms: 'Pelan Langganan Disegerakkan Dengan Pangkalan Data.' },
  'Plan Created': { zh: '套餐已创建', ms: 'Pelan Dicipta' },
  'Plan Updated': { zh: '套餐已更新', ms: 'Pelan Dikemas Kini' },
  'Plan Deleted': { zh: '套餐已删除', ms: 'Pelan Dipadam' },
  'Plan Access Updated': { zh: '套餐权限已更新', ms: 'Akses Pelan Dikemas Kini' },
  'AI Financial Analysis Locked': { zh: 'AI 财务分析未解锁', ms: 'Analisis Kewangan AI Dikunci' },
  'Upgrade Your Plan To Unlock AI Financial Analysis & Chatbot.': {
    zh: '升级您的订阅套餐即可解锁 AI 财务分析与智能对话助手。',
    ms: 'Naik Taraf Pelan Anda Untuk Membuka Analisis Kewangan AI & Chatbot.',
  },
  '/ Month': { zh: '/ 月', ms: '/ Bulan' },
  '/ Year': { zh: '/ 年', ms: '/ Tahun' },
  'Unlimited AI Credits': { zh: '无限 AI 额度', ms: 'Kredit AI Tanpa Had' },
  'Failed To Load Plans': { zh: '加载套餐失败', ms: 'Gagal Memuatkan Pelan' },
  'Role Access Mode': { zh: '角色关联模式', ms: 'Mod Akses Peranan' },
  'Custom Plan (No New Role Needed)': { zh: '自定义套餐（解耦，无需新建角色）', ms: 'Pelan Tersuai (Tiada Peranan Baharu Diperlukan)' },
  'Custom Plan (Decoupled)': { zh: '自定义套餐（角色解耦）', ms: 'Pelan Tersuai (Terasing)' },
  'Normal User (Default Tier)': { zh: '普通用户（默认层级）', ms: 'Pengguna Biasa (Tahap Lalai)' },
  'Premium User (Default Tier)': { zh: '高级用户（默认层级）', ms: 'Pengguna Premium (Tahap Lalai)' },
  'Luxury User (Default Tier)': { zh: '尊享用户（默认层级）', ms: 'Pengguna Luxury (Tahap Lalai)' },
  'Select All': { zh: '全选', ms: 'Pilih Semua' },
  'Basic Only': { zh: '仅基础页面', ms: 'Asas Sahaja' },
  'Included Workspace Pages': { zh: '包含的工作区页面', ms: 'Halaman Ruang Kerja Disertakan' },
  'No Workspace Pages Enabled': { zh: '未开启任何工作区页面', ms: 'Tiada Halaman Ruang Kerja Diaktifkan' },
  'System Roles Matrix': { zh: '系统角色矩阵', ms: 'Matriks Peranan Sistem' },
  'Plan Workspace Access (Unlimited Plans)': { zh: '套餐工作区权限（无限套餐）', ms: 'Akses Ruang Kerja Pelan (Pelan Tanpa Had)' },
  'Search Plan Name...': { zh: '搜索套餐名称...', ms: 'Cari Nama Pelan...' },
  'Search Plan Name Or Access Mode...': { zh: '搜索套餐名称或关联模式...', ms: 'Cari Nama Pelan Atau Mod Akses...' },
  'Assigned Plan (Optional)': { zh: '指派套餐（可选）', ms: 'Pelan Ditetapkan (Pilihan)' },
  'Keep Current / Default For Role': { zh: '保持当前 / 按角色默认套餐', ms: 'Kekalkan Semasa / Lalai Peranan' },
  'Manage Unlimited SaaS Plans, AI Monthly Quotas & Per-Plan Workspace Page Access': {
    zh: '无上限管理 SaaS 订阅套餐、每月 AI 额度及每个套餐独立的工作区页面权限',
    ms: 'Urus Pelan SaaS Tanpa Had, Kuota AI Bulanan & Akses Halaman Ruang Kerja Mengikut Pelan',
  },
  'Control System Role Permissions & Unlimited Plan Workspace Access Independently': {
    zh: '独立管理系统角色权限与无限自定义套餐的工作区页面访问权限',
    ms: 'Kawal Kebenaran Peranan Sistem & Akses Ruang Kerja Pelan Tanpa Had Secara Berasingan',
  },
  'Decoupled Architecture: Create Unlimited Plans Without Adding New Roles': {
    zh: '解耦架构：可无限创建新套餐，无需增加新角色',
    ms: 'Seni Bina Terasing: Cipta Pelan Tanpa Had Tanpa Menambah Peranan Baharu',
  },
  'Subscribers On This Plan Automatically Unlock Checked Workspace Modules.': {
    zh: '订阅此套餐的用户将自动解锁下方勾选的全部工作区模块。',
    ms: 'Pelanggan Pelan Ini Secara Automatik Membuka Modul Ruang Kerja Yang Ditandakan.',
  },
  'Toggle Which Workspace Pages Each Subscription Plan Unlocks — Works For Built-In & Unlimited Custom Plans Without Adding New Roles.': {
    zh: '勾选控制每个订阅套餐可解锁的工作区页面——支持内置及无限新增自定义套餐，无需新建角色。',
    ms: 'Togol Halaman Ruang Kerja Yang Dibuka Oleh Setiap Pelan Langganan — Berfungsi Untuk Pelan Terbina & Tersuai Tanpa Had.',
  },
  'Roles Stay Clean & Fixed For Administration & Global Guardrails. Unlimited Custom Plans Manage Workspace Modules In The Plan Workspace Access Tab.': {
    zh: '角色表保持简洁固定（用于后台管理与全局安全底线），无限自定义套餐的工作区页面请在「套餐工作区权限」标签页管理。',
    ms: 'Peranan Kekal Kemas & Tetap Untuk Pentadbiran. Pelan Tersuai Tanpa Had Mengurus Modul Ruang Kerja Di Tab Akses Ruang Kerja Pelan.',
  },

  // Subscriptions / Roles / Audit
  'Expires': { zh: '到期时间', ms: 'Tamat Tempoh' },
  'Expires At': { zh: '到期日期', ms: 'Tamat Pada' },
  'Subscription Record': { zh: '订阅记录', ms: 'Rekod Langganan' },
  'Loading Subscriptions...': { zh: '正在加载订阅记录...', ms: 'Memuatkan Langganan...' },
  'No Subscription Records Found.': { zh: '未找到订阅记录。', ms: 'Tiada Rekod Langganan Ditemui.' },
  'Subscriptions Refreshed': { zh: '订阅记录已刷新', ms: 'Langganan Dimuat Semula' },
  'Subscription Registry Synced.': { zh: '订阅列表已与数据库同步。', ms: 'Daftar Langganan Disegerakkan.' },
  'Platform Payment Ledger Synced.': { zh: '平台支付账本已同步。', ms: 'Lejar Pembayaran Platform Disegerakkan.' },
  'Failed To Load Subscriptions': { zh: '加载订阅失败', ms: 'Gagal Memuatkan Langganan' },
  'Role & Page Visibility Matrix': { zh: '角色与页面可见权限矩阵', ms: 'Matriks Keterlihatan Peranan & Halaman' },
  'System / Admin Page': { zh: '系统 / 管理员页面', ms: 'Halaman Sistem / Admin' },
  'Loading Access Matrix...': { zh: '正在加载权限矩阵...', ms: 'Memuatkan Matriks Akses...' },
  'Role Matrix Refreshed': { zh: '角色权限已刷新', ms: 'Matriks Peranan Dimuat Semula' },
  'Permissions Synced With Database.': { zh: '权限矩阵已与数据库同步。', ms: 'Kebenaran Disegerakkan Dengan Pangkalan Data.' },
  'Access Permission Updated': { zh: '访问权限已更新', ms: 'Kebenaran Akses Dikemas Kini' },
  'Permission Update Failed': { zh: '权限更新失败', ms: 'Kemas Kini Kebenaran Gagal' },
  'Failed To Load Role Matrix': { zh: '加载权限矩阵失败', ms: 'Gagal Memuatkan Matriks Peranan' },
  'Add Audit Note': { zh: '新增审计备注', ms: 'Tambah Nota Audit' },
  'Save Audit Note': { zh: '保存审计备注', ms: 'Simpan Nota Audit' },
  'Delete Audit Log': { zh: '删除审计日志', ms: 'Padam Log Audit' },
  'No': { zh: '序号', ms: 'Bil' },
  'Log Code': { zh: '日志编号', ms: 'Kod Log' },
  'Timestamp': { zh: '时间戳', ms: 'Cap Masa' },
  'Actor': { zh: '操作人', ms: 'Pelaku' },
  'Actor / Role': { zh: '操作人 / 角色', ms: 'Pelaku / Peranan' },
  'Module': { zh: '模块', ms: 'Modul' },
  'Module *': { zh: '模块 *', ms: 'Modul *' },
  'Target': { zh: '目标对象', ms: 'Sasaran' },
  'Target & Summary': { zh: '目标与摘要', ms: 'Sasaran & Ringkasan' },
  'Details *': { zh: '详细内容 *', ms: 'Butiran *' },
  'Full Details': { zh: '完整详情', ms: 'Butiran Penuh' },
  'Record UUID': { zh: '记录 UUID', ms: 'UUID Rekod' },
  'Loading Audit Logs...': { zh: '正在加载审计日志...', ms: 'Memuatkan Log Audit...' },
  'No Audit Logs Found.': { zh: '未找到审计日志。', ms: 'Tiada Log Audit Ditemui.' },
  'Audit Logs Refreshed': { zh: '审计日志已刷新', ms: 'Log Audit Dimuat Semula' },
  'Real-Time Audit Trail Updated.': { zh: '实时审计日志已更新。', ms: 'Jejak Audit Masa Nyata Dikemas Kini.' },
  'Audit Note Recorded': { zh: '审计备注已记录', ms: 'Nota Audit Direkodkan' },
  'Audit Log Deleted': { zh: '审计日志已删除', ms: 'Log Audit Dipadam' },
  'Failed To Load Audit Logs': { zh: '加载审计日志失败', ms: 'Gagal Memuatkan Log Audit' },
  'Create Note Failed': { zh: '新增备注失败', ms: 'Gagal Mencipta Nota' },

  // === 状态、角色、分类、来源、支付方式标签 ===
  'Super Admin': { zh: '超级管理员', ms: 'Super Admin' },
  'Luxury User': { zh: '尊享用户', ms: 'Pengguna Luxury' },
  'Premium User': { zh: '高级用户', ms: 'Pengguna Premium' },
  'Normal User': { zh: '普通用户', ms: 'Pengguna Biasa' },
  'Free Plan': { zh: '免费套餐', ms: 'Pelan Percuma' },
  'Premium Plan': { zh: '高级套餐', ms: 'Pelan Premium' },
  'Luxury Plan': { zh: '尊享套餐', ms: 'Pelan Luxury' },
  'Active': { zh: '启用', ms: 'Aktif' },
  'Inactive': { zh: '停用', ms: 'Tidak Aktif' },
  'Pending': { zh: '待处理', ms: 'Menunggu' },
  'Suspended': { zh: '已停权', ms: 'Digantung' },
  'Superseded': { zh: '已替换', ms: 'Digantikan' },
  'Off': { zh: '关闭', ms: 'Tutup' },
  'Yes': { zh: '是', ms: 'Ya' },
  'No ': { zh: '否', ms: 'Tidak' },
  'Manual': { zh: '手动录入', ms: 'Manual' },
  'AI Scan': { zh: 'AI 扫描', ms: 'Imbasan AI' },
  'Ai Chat': { zh: 'AI 对话录入', ms: 'Sembang AI' },
  'AI Chat': { zh: 'AI 对话录入', ms: 'Sembang AI' },
  'Credit / Debit Card': { zh: '信用卡 / 借记卡', ms: 'Kad Kredit / Debit' },
  'Bank Transfer': { zh: '银行转账', ms: 'Pindahan Bank' },
  'Cash': { zh: '现金', ms: 'Tunai' },
  'E-Wallet': { zh: '电子钱包', ms: 'E-Dompet' },
  'Dining': { zh: '餐饮', ms: 'Makanan' },
  'Groceries': { zh: '日用生鲜', ms: 'Barangan Runcit' },
  'Transport': { zh: '交通出行', ms: 'Pengangkutan' },
  'Utilities': { zh: '水电账单', ms: 'Utiliti' },
  'Shopping': { zh: '购物消费', ms: 'Membeli-belah' },
  'Health': { zh: '医疗健康', ms: 'Kesihatan' },
  'Entertainment': { zh: '休闲娱乐', ms: 'Hiburan' },
  'Travel': { zh: '差旅住宿', ms: 'Pelancongan' },
  'Education': { zh: '学习教育', ms: 'Pendidikan' },
  'Salary': { zh: '工资薪水', ms: 'Gaji' },
  'Sales': { zh: '商品销售', ms: 'Jualan' },
  'Freelance': { zh: '自由职业', ms: 'Pekerja Bebas' },
  'Business': { zh: '商业往来', ms: 'Perniagaan' },
  'Investment': { zh: '投资收益', ms: 'Pelaburan' },
  'Rental': { zh: '租金收入', ms: 'Sewaan' },
  'Bonus': { zh: '奖金提成', ms: 'Bonus' },
  'Refund': { zh: '退款返现', ms: 'Bayaran Balik' },
  'Friend': { zh: '朋友', ms: 'Rakan' },
  'Colleague': { zh: '同事', ms: 'Rakan Sekerja' },
  'Family': { zh: '家人', ms: 'Keluarga' },
  'Roommate': { zh: '室友', ms: 'Rakan Sebilik' },
  'Other': { zh: '其他', ms: 'Lain-lain' },
  'Type': { zh: '类型', ms: 'Jenis' },
  'Date & Time': { zh: '日期与时间', ms: 'Tarikh & Masa' },

  // === 搜索占位符与下拉提示 ===
  'Search Items Name, Payment Method, Notes...': { zh: '搜索项目名称、支付方式、备注...', ms: 'Cari Nama Item, Kaedah Bayaran, Nota...' },
  'Search Income Name Or Reference...': { zh: '搜索收入名称或参考编号...', ms: 'Cari Nama Pendapatan Atau Rujukan...' },
  'Search Friend Name, Items Name, Payment Method...': { zh: '搜索好友姓名、项目名称、支付方式...', ms: 'Cari Nama Rakan, Nama Item, Kaedah Bayaran...' },
  'Search Friend Name, Email, Or Phone...': { zh: '搜索好友姓名、邮箱或手机号...', ms: 'Cari Nama Rakan, E-mel Atau Telefon...' },
  'Search Notification Title Or Message...': { zh: '搜索通知标题或消息内容...', ms: 'Cari Tajuk Atau Mesej Notifikasi...' },
  'Search Cardholder Or Last 4 Digits...': { zh: '搜索持卡人姓名或卡号后四位...', ms: 'Cari Pemegang Kad Atau 4 Digit Terakhir...' },
  'Search Receipt No, Plan, Or Card...': { zh: '搜索收据号、套餐或卡片...', ms: 'Cari No. Resit, Pelan Atau Kad...' },
  'Search Name, @username, Or Email...': { zh: '搜索姓名、用户名或邮箱...', ms: 'Cari Nama, @username Atau E-mel...' },
  'Search Plan Name Or Mapped Role...': { zh: '搜索套餐名称或对应角色...', ms: 'Cari Nama Pelan Atau Peranan...' },
  'Search User, Email, Or Plan...': { zh: '搜索用户、邮箱或套餐...', ms: 'Cari Pengguna, E-mel Atau Pelan...' },
  'Search Receipt, User, Email, Or Plan...': { zh: '搜索收据、用户、邮箱或套餐...', ms: 'Cari Resit, Pengguna, E-mel Atau Pelan...' },
  'Search Actor, Target, Details, Log Code...': { zh: '搜索操作人、目标、详情或日志编号...', ms: 'Cari Pelaku, Sasaran, Butiran, Kod Log...' },
  'Search Records...': { zh: '搜索记录...', ms: 'Cari Rekod...' },
  'Enter User Name Or Email': { zh: '请输入用户名或邮箱', ms: 'Masukkan Nama Pengguna Atau E-mel' },
  'Enter Your Password (Min 8 Characters)': { zh: '请输入密码（至少 8 位）', ms: 'Masukkan Kata Laluan Anda (Min 8 Aksara)' },
  'Enter Your Registered Email': { zh: '请输入已注册邮箱', ms: 'Masukkan E-mel Berdaftar Anda' },
  'Enter 6-Digit Code': { zh: '请输入 6 位验证码', ms: 'Masukkan Kod 6 Digit' },
  'Enter Current Password': { zh: '请输入当前密码', ms: 'Masukkan Kata Laluan Semasa' },
  'Min 8 Characters': { zh: '至少 8 位字符', ms: 'Min 8 Aksara' },
  'Min 8 Chars (Upper, Lower, Number, Symbol)': { zh: '至少 8 位（含大小写、数字与符号）', ms: 'Min 8 Aksara (Besar, Kecil, Nombor, Simbol)' },
  'Min 8 Chars With Upper, Lower, Number & Symbol': { zh: '至少 8 位，需含大写、小写、数字及符号', ms: 'Min 8 Aksara Dengan Huruf Besar, Kecil, Nombor & Simbol' },
  'Optional Notes...': { zh: '可选备注信息...', ms: 'Nota Pilihan...' },
  'Enter Audit Note Details...': { zh: '请输入审计备注详细说明...', ms: 'Masukkan Butiran Nota Audit...' },
  'Auto-generated if empty': { zh: '留空将自动生成', ms: 'Dijana automatik jika kosong' },
  '— Choose Friend —': { zh: '— 请选择好友 —', ms: '— Pilih Rakan —' },
  '— Select Expense —': { zh: '— 请选择支出记录 —', ms: '— Pilih Perbelanjaan —' },
  '— Select Friend Account Or Friend Record —': { zh: '— 请选择好友账号或好友记录 —', ms: '— Pilih Akaun Rakan Atau Rekod Rakan —' },

  // === 表单校验错误提示 ===
  'User Name Or Email Is Required.': { zh: '请输入用户名或邮箱。', ms: 'Nama Pengguna Atau E-mel Diperlukan.' },
  'User Name Is Required.': { zh: '请输入用户名。', ms: 'Nama Pengguna Diperlukan.' },
  'User Name Must Be 3–24 Letters, Numbers, Or Underscores.': { zh: '用户名需为 3–24 位字母、数字或下划线。', ms: 'Nama Pengguna Mestilah 3–24 Huruf, Nombor Atau Garis Bawah.' },
  'Username Is Required.': { zh: '请输入用户名。', ms: 'Nama Pengguna Diperlukan.' },
  'Email Is Required.': { zh: '请输入邮箱。', ms: 'E-mel Diperlukan.' },
  'Please Enter A Valid Email.': { zh: '请输入有效的邮箱格式。', ms: 'Sila Masukkan E-mel Yang Sah.' },
  'Please Enter A Valid Email Address.': { zh: '请输入有效的邮箱格式。', ms: 'Sila Masukkan Alamat E-mel Yang Sah.' },
  'Password Is Required.': { zh: '请输入密码。', ms: 'Kata Laluan Diperlukan.' },
  'Password Must Be At Least 8 Characters.': { zh: '密码长度至少需要 8 位字符。', ms: 'Kata Laluan Mestilah Sekurang-Kurangnya 8 Aksara.' },
  'Password Must Include At Least 1 Uppercase Letter.': { zh: '密码至少需包含 1 个大写字母。', ms: 'Kata Laluan Mesti Mengandungi Sekurang-Kurangnya 1 Huruf Besar.' },
  'Password Must Include At Least 1 Lowercase Letter.': { zh: '密码至少需包含 1 个小写字母。', ms: 'Kata Laluan Mesti Mengandungi Sekurang-Kurangnya 1 Huruf Kecil.' },
  'Password Must Include At Least 1 Number.': { zh: '密码至少需包含 1 个数字。', ms: 'Kata Laluan Mesti Mengandungi Sekurang-Kurangnya 1 Nombor.' },
  'Password Must Include At Least 1 Special Character (e.g. @, #, !).': { zh: '密码至少需包含 1 个特殊符号（如 @, #, !）。', ms: 'Kata Laluan Mesti Mengandungi Sekurang-Kurangnya 1 Simbol Khas (cth. @, #, !).' },
  'Password Must Include Uppercase, Lowercase, Number, And Symbol.': { zh: '密码需包含大写、小写字母、数字和特殊符号。', ms: 'Kata Laluan Mesti Mengandungi Huruf Besar, Kecil, Nombor Dan Simbol.' },
  'Current Password Is Required.': { zh: '请输入当前密码。', ms: 'Kata Laluan Semasa Diperlukan.' },
  'New Password Must Be At Least 8 Characters.': { zh: '新密码长度至少需要 8 位。', ms: 'Kata Laluan Baharu Mestilah Sekurang-Kurangnya 8 Aksara.' },
  'New Password Must Include Uppercase, Lowercase, Number, And Symbol.': { zh: '新密码需包含大写、小写字母、数字和特殊符号。', ms: 'Kata Laluan Baharu Mesti Mengandungi Huruf Besar, Kecil, Nombor Dan Simbol.' },
  'Please Enter The 6-Digit Verification Code.': { zh: '请输入 6 位验证码。', ms: 'Sila Masukkan Kod Pengesahan 6 Digit.' },
  'Full Name Is Required.': { zh: '请输入姓名。', ms: 'Nama Penuh Diperlukan.' },
  'Name Is Required.': { zh: '请输入名称。', ms: 'Nama Diperlukan.' },
  'Items Name Is Required.': { zh: '请输入项目名称。', ms: 'Nama Item Diperlukan.' },
  'Income Name Is Required.': { zh: '请输入收入名称。', ms: 'Nama Pendapatan Diperlukan.' },
  'Friend Name Is Required.': { zh: '请输入好友姓名。', ms: 'Nama Rakan Diperlukan.' },
  'Plan Name Is Required.': { zh: '请输入套餐名称。', ms: 'Nama Pelan Diperlukan.' },
  'Category Is Required.': { zh: '请选择分类。', ms: 'Kategori Diperlukan.' },
  'Date Is Required.': { zh: '请选择日期。', ms: 'Tarikh Diperlukan.' },
  'Time Is Required.': { zh: '请选择时间。', ms: 'Masa Diperlukan.' },
  'Status Is Required.': { zh: '请选择状态。', ms: 'Status Diperlukan.' },
  'Payment Method Is Required.': { zh: '请选择支付方式。', ms: 'Kaedah Pembayaran Diperlukan.' },
  'Cardholder Name Is Required.': { zh: '请输入持卡人姓名。', ms: 'Nama Pemegang Kad Diperlukan.' },
  'Card Number Must Be 12 To 19 Digits.': { zh: '卡号必须为 12 至 19 位数字。', ms: 'Nombor Kad Mestilah 12 Hingga 19 Digit.' },
  'Replacement Card Number Must Be 12 To 19 Digits.': { zh: '新卡号必须为 12 至 19 位数字。', ms: 'Nombor Kad Gantian Mestilah 12 Hingga 19 Digit.' },
  'Please Enter A Valid 16-Digit Card Number.': { zh: '请输入有效的 16 位卡号。', ms: 'Sila Masukkan Nombor Kad 16 Digit Yang Sah.' },
  'Expiry Date Must Follow MM/YY Format (e.g. 09/29).': { zh: '有效期格式需为 MM/YY（例如 09/29）。', ms: 'Tarikh Luput Mesti Mengikut Format MM/YY (cth. 09/29).' },
  'Enter Valid Expiry (MM/YY).': { zh: '请输入有效日期 (MM/YY)。', ms: 'Masukkan Tarikh Luput Sah (MM/YY).' },
  'CVV Must Be 3 Or 4 Digits.': { zh: 'CVV 必须为 3 或 4 位数字。', ms: 'CVV Mestilah 3 Atau 4 Digit.' },
  'Enter Valid 3 Or 4-Digit CVV.': { zh: '请输入有效的 3 或 4 位 CVV。', ms: 'Masukkan CVV 3 Atau 4 Digit Yang Sah.' },
  'You Must Agree To The Payment Conditions.': { zh: '支付前请先勾选同意付款与自动续费条款。', ms: 'Anda Mesti Bersetuju Dengan Syarat Pembayaran.' },
  'Tax Cannot Be Negative.': { zh: '税额不能为负数。', ms: 'Cukai Tidak Boleh Negatif.' },
  'Each Line Item Must Have Quantity > 0 And Non-Negative Price/Tax.': { zh: '每条商品明细数量需大于 0 且价格与税额不可为负。', ms: 'Setiap Baris Item Mesti Mempunyai Kuantiti > 0 Dan Harga/Cukai Tidak Negatif.' },
  'Enter A Positive Original Total Price Or Add Line Items.': { zh: '请输入大于 0 的原价或添加商品明细行。', ms: 'Masukkan Harga Asal Positif Atau Tambah Baris Item.' },
  'Enter A Positive Total Amount Or Add At Least One Line Item.': { zh: '请输入大于 0 的总金额或至少添加一条商品明细。', ms: 'Masukkan Jumlah Amaun Positif Atau Tambah Sekurang-Kurangnya Satu Item.' },
  'Enter A Valid Non-Negative Monthly Price.': { zh: '请输入有效的非负月付价格。', ms: 'Masukkan Harga Bulanan Bukan Negatif Yang Sah.' },
  'Enter A Valid Non-Negative Annual Price.': { zh: '请输入有效的非负年付价格。', ms: 'Masukkan Harga Tahunan Bukan Negatif Yang Sah.' },
  'Enter An Integer (-1 For Unlimited).': { zh: '请输入整数（-1 代表无限次）。', ms: 'Masukkan Integer (-1 Untuk Tanpa Had).' },
  'Save Failed': { zh: '保存失败', ms: 'Gagal Menyimpan' },
  'Update Failed': { zh: '更新失败', ms: 'Gagal Mengemas Kini' },
  'Delete Failed': { zh: '删除失败', ms: 'Gagal Memadam' },
  'Deletion Failed': { zh: '删除失败', ms: 'Pemadaman Gagal' },
  'Refresh Failed': { zh: '刷新失败', ms: 'Gagal Memuat Semula' },
  'Please Enter A Message Before Sending.': { zh: '发送前请先输入内容。', ms: 'Sila Masukkan Mesej Sebelum Menghantar.' },
  'Helpful': { zh: '有帮助', ms: 'Membantu' },
  'Needs Work': { zh: '待改进', ms: 'Perlu Dibaiki' },
  'Feedback Saved': { zh: '反馈已记录', ms: 'Maklum Balas Disimpan' },
  'Feedback Failed': { zh: '反馈提交失败', ms: 'Maklum Balas Gagal' },
  'Feedback Recorded. Thank You For Helping Aria Improve!': {
    zh: '感谢你的反馈！已脱敏记录，帮助小追持续变聪明。',
    ms: 'Terima kasih atas maklum balas anda! Ia membantu Aria menjadi lebih pintar.',
  },
};

// 2. 构建不区分大小写的快速查找表
const LOWER_TRANSLATIONS: Record<string, TranslationEntry> = {};
for (const [k, v] of Object.entries(TRANSLATIONS)) {
  LOWER_TRANSLATIONS[k.toLowerCase()] = v;
}

// 3. 动态模板句子匹配规则（处理带数字、用户名、状态拼接的动态 UI 文案）
export function translateText(raw: string, lang: AppLanguage): string {
  if (!raw) return raw;
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  // 若选择英文，检查常见中文默认占位符反译为英文
  if (lang === 'en') {
    if (trimmed === '小追 (Aria) · AI Financial Assistant') return 'Aria · AI Financial Assistant';
    if (trimmed === '小追 (Aria) · Tracker System AI Assistant') return 'Aria · Tracker System AI Assistant';
    if (trimmed === '告诉我记账、批量存入 Expense、分析仪表盘、分账、支付卡或套餐建议...') {
      return 'Ask me to add expenses/income, analyze dashboard, split bills, manage cards or plans...';
    }
    return raw;
  }

  // 1) 精确匹配与忽略大小写匹配
  const exact = TRANSLATIONS[trimmed] || LOWER_TRANSLATIONS[trimmed.toLowerCase()];
  if (exact) {
    return raw.replace(trimmed, exact[lang]);
  }

  // 2) 动态带参数模板匹配
  let m: RegExpMatchArray | null;

  // "AI Credits: Unlimited"
  if (/^AI Credits:\s*Unlimited$/i.test(trimmed)) {
    return lang === 'zh' ? 'AI 额度：无限次' : 'Kredit AI: Tanpa Had';
  }
  // "AI Left: 5/5"
  if ((m = trimmed.match(/^AI Left:\s*(\d+)\s*\/\s*(\d+)$/i))) {
    return lang === 'zh' ? `AI 剩余：${m[1]}/${m[2]}` : `Baki AI: ${m[1]}/${m[2]}`;
  }
  // "Savings Rate: 82%"
  if ((m = trimmed.match(/^Savings Rate:\s*([\d.\-]+%)$/i))) {
    return lang === 'zh' ? `储蓄率：${m[1]}` : `Kadar Simpanan: ${m[1]}`;
  }
  // "Recent Ledger Activity (7)"
  if ((m = trimmed.match(/^Recent Ledger Activity\s*\((\d+)\)$/i))) {
    return lang === 'zh' ? `最近账本明细 (${m[1]})` : `Aktiviti Lejar Terkini (${m[1]})`;
  }
  // "Saved Conversations (3)"
  if ((m = trimmed.match(/^Saved Conversations\s*\((\d+)\)$/i))) {
    return lang === 'zh' ? `已保存对话 (${m[1]})` : `Perbualan Tersimpan (${m[1]})`;
  }
  // "Click Header To Collapse/Expand Table"
  if (/^Click Header To Collapse Table$/i.test(trimmed)) {
    return lang === 'zh' ? '点击标题栏可折叠表格' : 'Klik Tajuk Untuk Tutup Jadual';
  }
  if (/^Click Header To Expand Table$/i.test(trimmed)) {
    return lang === 'zh' ? '点击标题栏可展开表格' : 'Klik Tajuk Untuk Buka Jadual';
  }
  // "3 Line Items" / "1 Line Item"
  if ((m = trimmed.match(/^(\d+)\s+Line Items?$/i))) {
    return lang === 'zh' ? `${m[1]} 条商品明细` : `${m[1]} Baris Item`;
  }
  // "2 Unpaid (1 Overdue 7d+)" / "2 Unpaid"
  if ((m = trimmed.match(/^(\d+)\s+Unpaid(?:\s*\((\d+)\s+Overdue 7d\+\))?$/i))) {
    if (m[2]) {
      return lang === 'zh'
        ? `${m[1]} 笔未付（${m[2]} 笔逾期 7 天+）`
        : `${m[1]} Belum Dibayar (${m[2]} Tertunggak 7h+)`;
    }
    return lang === 'zh' ? `${m[1]} 笔未付` : `${m[1]} Belum Dibayar`;
  }
  // "Overdue 10d" / "Overdue 10 Days"
  if ((m = trimmed.match(/^Overdue\s+(\d+)\s*(?:d|days?)$/i))) {
    return lang === 'zh' ? `已逾期 ${m[1]} 天` : `Tertunggak ${m[1]} hari`;
  }
  // "Category: All" / "Status: Paid" / "Brand: Visa" / "Role: Admin"
  if ((m = trimmed.match(/^(Category|Status|Brand|Role|Source|Payment Method):\s*(.+)$/i))) {
    const k = translateText(m[1], lang);
    const v = translateText(m[2], lang);
    return lang === 'zh' ? `${k}：${v}` : `${k}: ${v}`;
  }
  // "Welcome Back, pin1."
  if ((m = trimmed.match(/^Welcome Back,\s*(.+?)\.?$/i))) {
    return lang === 'zh' ? `欢迎回来，${m[1]}。` : `Selamat kembali, ${m[1]}.`;
  }
  // "Showing 1–25 Of 100 Records · Page 1 / 4"
  if ((m = trimmed.match(/^Showing\s+(\d+[–-]\d+)\s+Of\s+(\d+)\s+Records\s*·\s*Page\s+(\d+)\s*\/\s*(\d+)$/i))) {
    return lang === 'zh'
      ? `显示第 ${m[1]} 条，共 ${m[2]} 条记录 · 第 ${m[3]} / ${m[4]} 页`
      : `Memaparkan ${m[1]} Daripada ${m[2]} Rekod · Halaman ${m[3]} / ${m[4]}`;
  }
  // "Of 100 Records · Page"
  if ((m = trimmed.match(/^Of\s+(\d+)\s+Records\s*·\s*Page$/i))) {
    return lang === 'zh' ? `共 ${m[1]} 条记录 · 第` : `Daripada ${m[1]} Rekod · Halaman`;
  }
  // "Owed To Me (3)" / "Tagged To Me (2)"
  if ((m = trimmed.match(/^Owed To Me\s*\((\d+)\)$/i))) {
    return lang === 'zh' ? `好友欠我 (${m[1]})` : `Hutang Kepada Saya (${m[1]})`;
  }
  if ((m = trimmed.match(/^Tagged To Me\s*\((\d+)\)$/i))) {
    return lang === 'zh' ? `标记我付款 (${m[1]})` : `Ditanda Kepada Saya (${m[1]})`;
  }
  // "All Notifications (6)" / "Unread (2)"
  if ((m = trimmed.match(/^All Notifications\s*\((\d+)\)$/i))) {
    return lang === 'zh' ? `全部通知 (${m[1]})` : `Semua Notifikasi (${m[1]})`;
  }
  if ((m = trimmed.match(/^Unread\s*\((\d+)\)$/i))) {
    return lang === 'zh' ? `未读 (${m[1]})` : `Belum Dibaca (${m[1]})`;
  }
  // "Mark All Read"
  if (/^Mark All Read$/i.test(trimmed)) {
    return lang === 'zh' ? '全部标为已读' : 'Tanda Semua Dibaca';
  }
  // "Overdue Friend Splits (1)" / "Overdue Unpaid Friend Splits (1)"
  if ((m = trimmed.match(/^Overdue(?: Unpaid)? Friend Splits(?:\s*\((\d+)\))?$/i))) {
    const suffix = m[1] ? ` (${m[1]})` : '';
    return lang === 'zh' ? `逾期超 7 天未还分账${suffix}` : `Kongsi Bil Rakan Tertunggak 7+ Hari${suffix}`;
  }
  // "15 / 15 Workspace Pages"
  if ((m = trimmed.match(/^(\d+)\s*\/\s*(\d+)\s+Workspace Pages$/i))) {
    return lang === 'zh' ? `${m[1]} / ${m[2]} 个工作区页面` : `${m[1]} / ${m[2]} Halaman Ruang Kerja`;
  }
  // "30 AI Scans / Mo"
  if ((m = trimmed.match(/^(\d+)\s+AI Scans\s*\/\s*Mo$/i))) {
    return lang === 'zh' ? `${m[1]} 次 AI 扫描 / 月` : `${m[1]} Imbasan AI / Bln`;
  }
  // "AI Quota: Unlimited / Month" or "AI Quota: 30 / Month"
  if ((m = trimmed.match(/^AI Quota:\s*(.+?)\s*\/\s*Month$/i))) {
    const val = /unlimited/i.test(m[1]) ? (lang === 'zh' ? '无限次' : 'Tanpa Had') : m[1];
    return lang === 'zh' ? `AI 额度：${val} / 月` : `Kuota AI: ${val} / Bln`;
  }
  // "Renew Free Plan" / "Choose Starter Manual Plan"
  if ((m = trimmed.match(/^Renew\s+(.+)$/i))) {
    const planLabel = translateText(m[1], lang);
    return lang === 'zh' ? `续订 ${planLabel}` : `Perbaharui ${planLabel}`;
  }
  if ((m = trimmed.match(/^Choose\s+(.+)$/i))) {
    const planLabel = translateText(m[1], lang);
    return lang === 'zh' ? `选择 ${planLabel}` : `Pilih ${planLabel}`;
  }
  // "Current Plan: Starter Manual Plan — Upgrade For More AI Credits & Modules"
  if ((m = trimmed.match(/^Current Plan:\s*(.+?)\s*—\s*Upgrade For More AI Credits & Modules$/i))) {
    const planLabel = translateText(m[1], lang);
    return lang === 'zh'
      ? `当前套餐：${planLabel} — 升级解锁更多 AI 额度与功能模块`
      : `Pelan Semasa: ${planLabel} — Naik Taraf Untuk Lebih Kredit AI & Modul`;
  }
  // "Included Workspace Pages (15/15)"
  if ((m = trimmed.match(/^Included Workspace Pages\s*\((\d+)\/(\d+)\)$/i))) {
    return lang === 'zh' ? `包含的工作区页面 (${m[1]}/${m[2]})` : `Halaman Ruang Kerja Disertakan (${m[1]}/${m[2]})`;
  }
  // "Plan Workspace Access (4)"
  if ((m = trimmed.match(/^Plan Workspace Access\s*\((\d+)\)$/i))) {
    return lang === 'zh' ? `套餐工作区权限 (${m[1]})` : `Akses Ruang Kerja Pelan (${m[1]})`;
  }
  // "Subscription Plan Distribution (4 Plans)"
  if ((m = trimmed.match(/^Subscription Plan Distribution\s*\((\d+)\s+Plans?\)$/i))) {
    return lang === 'zh' ? `订阅套餐分布 (${m[1]} 个套餐)` : `Agihan Pelan Langganan (${m[1]} Pelan)`;
  }
  // "Executed: expense_add" / "Blocked (RBAC): expense_add"
  if ((m = trimmed.match(/^Executed:\s*(.+)$/i))) {
    return lang === 'zh' ? `已执行工具：${m[1]}` : `Dilaksanakan: ${m[1]}`;
  }
  if ((m = trimmed.match(/^Blocked \(RBAC\):\s*(.+)$/i))) {
    return lang === 'zh' ? `权限已拦截：${m[1]}` : `Disekat (RBAC): ${m[1]}`;
  }

  return raw;
}
