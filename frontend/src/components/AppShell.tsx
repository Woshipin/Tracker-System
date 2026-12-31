/**
 * 文件说明：应用全局布局框架（Sidebar 导航与页面 Header 名称完全一致、已移除 Invoice Manager、新增 Friend Records、左下账号区仅显示 Name / Role / Plan、零文字省略截断）
 */
'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Receipt,
  Crown,
  Wallet,
  Users,
  UserPlus,
  Bell,
  CreditCard,
  ShieldCheck,
  UserCircle2,
  LogOut,
  Menu,
  X,
  Lock,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  Activity,
  LayoutGrid,
  UsersRound,
  ReceiptText,
  Layers,
  Target,
  Repeat,
  Plane,
  FileSpreadsheet,
  Tags,
  Coins,
  Globe2,
  Landmark,
  WalletCards,
  Settings,
  ChevronDown,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from './AuthProvider';
import { useAlert } from './AlertProvider';
import { BrandLoader } from './BrandLoader';
import { Modal } from './Modal';
import { RobotChatbot3D, Robot3DAvatar } from './RobotChatbot3D';
import { PreferenceControls } from './PreferenceControls';
import {
  APP_VERSION,
  checkWebVersion,
  performWebHardRefresh,
  WebVersionStatus,
} from '@/lib/version';

interface NavItem {
  href: string;
  label: string;
  pageKey: string;
  icon: React.ComponentType<{ className?: string }>;
  isReminder?: boolean;
}

const PUBLIC_PATHS = new Set(['/', '/login', '/register', '/reset-password', '/plans']);

// 1. 清晰的侧边栏分区导航（Overview / Finance / Social & Trips / Account & System）
const OVERVIEW_NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', pageKey: 'dashboard', icon: LayoutDashboard },
  {
    href: '/notifications',
    label: 'Notifications',
    pageKey: 'notifications',
    icon: Bell,
    isReminder: true,
  },
];

const FINANCE_NAV: NavItem[] = [
  { href: '/expenses', label: 'Expense Tracker', pageKey: 'expenses', icon: Receipt },
  { href: '/income', label: 'Income Records', pageKey: 'income', icon: Wallet },
  { href: '/budgets', label: 'Budgets & Alerts', pageKey: 'budgets', icon: Target },
  { href: '/reports', label: 'Tax & Reports', pageKey: 'reports', icon: FileSpreadsheet },
];

const SOCIAL_TRIPS_NAV: NavItem[] = [
  { href: '/groups', label: 'Group Trips', pageKey: 'groups', icon: Plane },
];

// 1a. Friends 下拉分组（包含 Friend Splits & Tags 与 Friend Records）
const FRIENDS_NAV: NavItem[] = [
  { href: '/splits', label: 'Friend Splits & Tags', pageKey: 'splits', icon: Users },
  { href: '/friends', label: 'Friend Records', pageKey: 'friends', icon: UserPlus },
];

// 1b. Billing & Plans 下拉分组（位于 Setting 上方、Profile & Security 上方）
const BILLING_DROPDOWN_NAV: NavItem[] = [
  { href: '/billing', label: 'My Subscription Plans', pageKey: 'billing', icon: Layers },
  { href: '/payment-cards', label: 'My Payment Cards', pageKey: 'payment_cards', icon: CreditCard },
  { href: '/transactions', label: 'Transactions', pageKey: 'transactions', icon: ReceiptText },
];

// 1c. Profile & Security（位于 Billing & Plans 下方、Setting 上方）
const PROFILE_NAV_ITEM: NavItem = {
  href: '/profile',
  label: 'Profile & Security',
  pageKey: 'profile',
  icon: UserCircle2,
};

// 1d. Setting 下拉菜单项（位于 Profile & Security 下方）
const SETTING_NAV: NavItem[] = [
  { href: '/categories', label: 'Category', pageKey: 'categories', icon: Tags },
  { href: '/payment-methods', label: 'Payment Method', pageKey: 'payment_methods', icon: WalletCards },
  { href: '/currencies', label: 'Currency (Live FX)', pageKey: 'currencies', icon: Coins },
  { href: '/exchange-rates', label: 'Live Exchange Rates', pageKey: 'exchange_rates', icon: Globe2 },
  { href: '/lhdn-tags', label: 'Malaysia LHDN Tax Relief Tag', pageKey: 'lhdn_tags', icon: Landmark },
];

// 2. 管理员后台导航（label 与后台页面的 Header title 保持 100% 一致）
const ADMIN_NAV: NavItem[] = [
  { href: '/admin/overview', label: 'SaaS Overview', pageKey: 'admin_overview', icon: LayoutGrid },
  { href: '/admin/users', label: 'User Management', pageKey: 'admin_users', icon: UsersRound },
  { href: '/admin/plans', label: 'Plan & AI Quotas', pageKey: 'admin_plans', icon: SlidersHorizontal },
  {
    href: '/admin/subscriptions',
    label: 'All Subscriptions',
    pageKey: 'admin_subscriptions',
    icon: Layers,
  },
  {
    href: '/admin/transactions',
    label: 'All Transactions',
    pageKey: 'admin_transactions',
    icon: ReceiptText,
  },
  { href: '/admin/roles', label: 'Role & Access Settings', pageKey: 'admin_roles', icon: ShieldCheck },
  { href: '/admin/audit', label: 'System Audit Logs', pageKey: 'admin_audit', icon: Activity },
];

interface HeaderMeta {
  title: string;
  subtitle?: string;
}

const ShellHeaderContext = createContext<{
  setHeader: (meta: HeaderMeta) => void;
} | null>(null);

export function PersistentAppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    user,
    loading,
    effectivePlan,
    aiQuota,
    activeSubscription,
    unreadNotifications,
    sidebarCounts,
    canAccessPage,
    logout,
  } = useAuth();
  const { showError, showSuccess } = useAlert();

  const [header, setHeaderState] = useState<HeaderMeta>({
    title: 'Tracker System App',
    subtitle: '',
  });
  const setHeader = useCallback((meta: HeaderMeta) => {
    setHeaderState((prev) =>
      prev.title === meta.title && prev.subtitle === meta.subtitle ? prev : meta
    );
  }, []);
  const headerContextValue = useMemo(() => ({ setHeader }), [setHeader]);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [redBorderEnabled, setRedBorderEnabled] = useState(true);
  const [friendsOpen, setFriendsOpen] = useState(() =>
    FRIENDS_NAV.some((item) => pathname === item.href)
  );
  const [settingOpen, setSettingOpen] = useState(() =>
    SETTING_NAV.some((item) => pathname === item.href)
  );
  const [billingOpen, setBillingOpen] = useState(() =>
    BILLING_DROPDOWN_NAV.some((item) => pathname === item.href)
  );
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [versionInfo, setVersionInfo] = useState<WebVersionStatus>({
    currentVersion: APP_VERSION,
    latestVersion: APP_VERSION,
    hasUpdate: false,
    releaseNotes: '',
    updatedAt: '',
  });
  const [checkingVersion, setCheckingVersion] = useState(false);

  useEffect(() => {
    checkWebVersion().then(setVersionInfo).catch(() => {});
  }, []);

  const handleVersionUpdateClick = async () => {
    if (versionInfo.hasUpdate) {
      await performWebHardRefresh(versionInfo.latestVersion);
      return;
    }
    if (checkingVersion) return;
    setCheckingVersion(true);
    try {
      const latest = await checkWebVersion();
      setVersionInfo(latest);
      if (latest.hasUpdate) {
        showSuccess(
          'New Version Available',
          `Version ${latest.latestVersion} is ready. Click the update icon again to refresh.`
        );
      } else {
        showSuccess('Up To Date', `You are running the latest Version ${latest.currentVersion}.`);
      }
    } finally {
      setCheckingVersion(false);
    }
  };
  const navScrollRef = useRef<HTMLElement | null>(null);

  const isPublic = PUBLIC_PATHS.has(pathname) || pathname.startsWith('/pay/');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setCollapsed(localStorage.getItem('tracker_sidebar_collapsed') === '1');
      setRedBorderEnabled(localStorage.getItem('tracker_notif_red_border') !== '0');
    }
    const onToggleBorder = () => {
      if (typeof window !== 'undefined') {
        setRedBorderEnabled(localStorage.getItem('tracker_notif_red_border') !== '0');
      }
    };
    window.addEventListener('tracker:notif-border-toggle', onToggleBorder);
    return () => window.removeEventListener('tracker:notif-border-toggle', onToggleBorder);
  }, []);

  // 3. 路由守卫：未登录自动跳转至登录页
  useEffect(() => {
    if (!isPublic && !loading && !user) {
      router.replace('/login');
    }
  }, [isPublic, loading, user, router]);

  if (isPublic) {
    return <div className="page-enter-3d">{children}</div>;
  }

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('tracker_sidebar_collapsed', next ? '1' : '0');
      }
      return next;
    });
  };

  const handleLogout = async () => {
    await logout('manual');
    showSuccess('Signed Out', 'You Have Been Safely Signed Out Of Tracker System App.');
    router.push('/login');
  };

  if (loading || !user) {
    return <BrandLoader label="Preparing Your Workspace..." />;
  }

  const isAdminRole = user.role === 'superadmin' || user.role === 'admin';
  const visibleAdminItems = ADMIN_NAV.filter((item) => {
    if (user.role === 'superadmin') return true;
    if (!isAdminRole) return false;
    return canAccessPage(item.pageKey);
  });

  const currentPlanLabel =
    activeSubscription?.planName ||
    effectivePlan?.name ||
    aiQuota?.planName ||
    (user.role === 'luxury_user'
      ? 'Luxury Plan'
      : user.role === 'premium_user'
      ? 'Premium Plan'
      : user.role === 'normal_user'
      ? 'Free Plan'
      : user.roleLabel);

  const initials = user.fullName
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderCountBadge = (item: NavItem, active: boolean) => {
    const count = sidebarCounts[item.pageKey];
    if (count === undefined || count <= 0) return null;
    const isAlert = item.isReminder && count > 0;
    return (
      <span
        className={`inline-flex items-center justify-center min-w-[20px] h-[18px] px-1.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 ${
          active
            ? isAlert
              ? 'bg-[#EF4444] text-white'
              : 'bg-white text-[#0F172A]'
            : isAlert
            ? 'bg-[#EF4444] text-white'
            : 'bg-[#EEF2F6] text-[#334155]'
        }`}
      >
        {count > 99 ? '99+' : count}
      </span>
    );
  };

  const getNavItemClasses = (item: NavItem, active: boolean) => {
    const notifCount = Math.max(unreadNotifications, Number(sidebarCounts[item.pageKey] || 0));
    const hasAlert = item.isReminder && redBorderEnabled && notifCount > 0;
    if (active) {
      return hasAlert
        ? 'bg-gradient-to-r from-[#111827] to-[#334155] text-white border border-[#EF4444] shadow-sm'
        : 'bg-gradient-to-r from-[#111827] to-[#334155] text-white border border-transparent shadow-sm';
    }
    if (hasAlert) {
      return 'bg-[#FEF2F2]/60 dark:bg-red-950/30 text-[#991B1B] dark:text-red-300 border border-[#F87171] dark:border-red-500/80 hover:bg-[#FEF2F2] dark:hover:bg-red-950/50 hover:border-[#EF4444] hover:text-[#7F1D1D] dark:hover:text-red-200';
    }
    return 'text-[#475569] dark:text-[#94A3B8] border border-transparent hover:bg-white/90 dark:hover:bg-[#1E293B]/70 hover:text-[#0F172A] dark:hover:text-white hover:border-[#E2E8F0]/80 dark:hover:border-[#334155]/80';
  };

  // 统一渲染单个侧边栏菜单项（桌面端与移动端共用，保持风格 100% 整齐一致）
  const renderNavItem = (item: NavItem, isMobile = false, isSubItem = false) => {
    const Icon = item.icon;
    const active = pathname === item.href;
    const allowed = canAccessPage(item.pageKey);
    const isCollapsedDesktop = !isMobile && collapsed;

    if (!allowed) {
      return (
        <button
          key={item.href}
          type="button"
          onClick={() => {
            if (isMobile) setMobileMenuOpen(false);
            showError(
              'Page Access Restricted',
              `${item.label} Is Not Included In Your Current Plan (${currentPlanLabel}) Or Role. Upgrade Your Plan Or Contact Admin.`
            );
          }}
          title={`${item.label} (Locked)`}
          className={`w-full flex items-center ${
            isCollapsedDesktop ? 'justify-center px-2' : 'justify-between px-2.5'
          } ${isSubItem ? 'py-1.5 text-[12px]' : 'py-2 text-[13px]'} rounded-xl font-medium text-[#94A3B8] hover:bg-[#F1F5F9]/70 dark:hover:bg-[#1E293B]/50 transition`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Icon className={`${isSubItem ? 'w-3.5 h-3.5' : 'w-4 h-4'} shrink-0`} />
            {!isCollapsedDesktop && <span className="break-words text-left">{item.label}</span>}
          </span>
          {!isCollapsedDesktop && <Lock className="w-3 h-3 shrink-0" />}
        </button>
      );
    }

    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch={false}
        onClick={isMobile ? () => setMobileMenuOpen(false) : undefined}
        title={item.label}
        className={`flex items-center ${
          isCollapsedDesktop ? 'justify-center px-2' : 'justify-between px-2.5'
        } ${isSubItem ? 'py-1.5 text-[12px]' : 'py-2 text-[13px]'} rounded-xl font-medium transition-all duration-150 ${getNavItemClasses(
          item,
          active
        )}`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className={`${isSubItem ? 'w-3.5 h-3.5' : 'w-4 h-4'} shrink-0`} />
          {!isCollapsedDesktop && <span className="break-words">{item.label}</span>}
        </span>
        {!isCollapsedDesktop && renderCountBadge(item, active)}
      </Link>
    );
  };

  // 统一渲染可展开/收起的下拉导航分组
  const renderDropdownGroup = (
    label: string,
    Icon: React.ComponentType<{ className?: string }>,
    items: NavItem[],
    isOpen: boolean,
    toggle: () => void,
    isMobile = false
  ) => {
    const isCollapsedDesktop = !isMobile && collapsed;
    const hasActiveChild = items.some((child) => pathname === child.href);
    return (
      <div className="space-y-0.5">
        <button
          type="button"
          onClick={toggle}
          title={label}
          className={`w-full flex items-center ${
            isCollapsedDesktop ? 'justify-center px-2' : 'justify-between px-2.5'
          } py-2 rounded-xl text-[13px] font-medium transition-all duration-150 ${
            hasActiveChild
              ? 'text-[#0F172A] dark:text-white bg-[#F1F5F9] dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155]'
              : 'text-[#475569] dark:text-[#94A3B8] border border-transparent hover:bg-white/90 dark:hover:bg-[#1E293B]/70 hover:text-[#0F172A] dark:hover:text-white'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Icon className="w-4 h-4 shrink-0" />
            {!isCollapsedDesktop && <span className="break-words">{label}</span>}
          </span>
          {!isCollapsedDesktop && (
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 text-[#94A3B8] transition-transform duration-200 ${
                isOpen ? 'rotate-180' : ''
              }`}
            />
          )}
        </button>
        {isOpen && (
          <div
            className={
              isCollapsedDesktop
                ? 'mt-1 space-y-0.5'
                : 'mt-1 ml-3.5 pl-2.5 border-l-2 border-[#E2E8F0] dark:border-[#243045] space-y-0.5'
            }
          >
            {items.map((child) => renderNavItem(child, isMobile, true))}
          </div>
        )}
      </div>
    );
  };

  // 渲染完整的分区侧边栏主体（桌面端与移动端共享同一套整齐结构）
  const renderSidebarSections = (isMobile = false) => {
    const showHeader = isMobile || !collapsed;
    return (
      <div className="space-y-4">
        {/* Section 1: Overview */}
        <div className="space-y-1">
          {showHeader && (
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8] dark:text-[#64748B]">
              Overview
            </div>
          )}
          <div className="space-y-0.5">
            {OVERVIEW_NAV.map((item) => renderNavItem(item, isMobile))}
          </div>
        </div>

        {/* Section 2: Finance */}
        <div className="space-y-1 pt-3 border-t border-[#E5E7EB]/80 dark:border-[#1E293B]">
          {showHeader && (
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8] dark:text-[#64748B]">
              Finance
            </div>
          )}
          <div className="space-y-0.5">
            {FINANCE_NAV.map((item) => renderNavItem(item, isMobile))}
          </div>
        </div>

        {/* Section 3: Social & Trips */}
        <div className="space-y-1 pt-3 border-t border-[#E5E7EB]/80 dark:border-[#1E293B]">
          {showHeader && (
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8] dark:text-[#64748B]">
              Social &amp; Trips
            </div>
          )}
          <div className="space-y-0.5">
            {SOCIAL_TRIPS_NAV.map((item) => renderNavItem(item, isMobile))}
            {renderDropdownGroup('Friends', Users, FRIENDS_NAV, friendsOpen, () => setFriendsOpen((p) => !p), isMobile)}
          </div>
        </div>

        {/* Section 4: Preferences & System（严格按顺序：Billing & Plans -> Profile & Security -> Setting） */}
        <div className="space-y-1 pt-3 border-t border-[#E5E7EB]/80 dark:border-[#1E293B]">
          {showHeader && (
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8] dark:text-[#64748B]">
              Preferences &amp; System
            </div>
          )}
          <div className="space-y-0.5">
            {renderDropdownGroup(
              'Billing & Plans',
              CreditCard,
              BILLING_DROPDOWN_NAV,
              billingOpen,
              () => setBillingOpen((p) => !p),
              isMobile
            )}
            {renderNavItem(PROFILE_NAV_ITEM, isMobile)}
            {renderDropdownGroup('Setting', Settings, SETTING_NAV, settingOpen, () => setSettingOpen((p) => !p), isMobile)}
          </div>
        </div>

        {/* Section 5: Administration（仅管理员可见） */}
        {visibleAdminItems.length > 0 && (
          <div className="space-y-1 pt-3 border-t border-[#E5E7EB]/80 dark:border-[#1E293B]">
            {showHeader && (
              <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#94A3B8] dark:text-[#64748B]">
                Administration
              </div>
            )}
            <div className="space-y-0.5">
              {visibleAdminItems.map((item) => renderNavItem(item, isMobile))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <ShellHeaderContext.Provider value={headerContextValue}>
      <div className="min-h-screen md:h-screen md:overflow-hidden flex flex-col md:flex-row">
        {/* 4. 桌面端固定全高可折叠侧边栏（右侧滚动时左侧始终完整贴合视口，不会出现留白错位） */}
        <aside
          className={`hidden md:flex shrink-0 flex-col justify-between h-full z-20 border-r border-[#E4E7EC] bg-gradient-to-b from-white via-[#FCFDFE] to-[#F4F6F9] transition-[width] duration-200 ease-out ${
            collapsed ? 'w-[76px]' : 'md:w-[224px] lg:w-[268px]'
          }`}
        >
          {/* 顶部品牌栏 */}
          <div className="h-14 px-3 border-b border-[#E5E7EB]/80 flex items-center justify-between gap-2 shrink-0">
            <Link
              href="/dashboard"
              className={`flex items-center gap-2.5 min-w-0 ${collapsed ? 'mx-auto' : ''}`}
            >
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#111827] via-[#27272A] to-[#52525B] text-white font-bold text-[11px] flex items-center justify-center shrink-0 shadow-xs">
                TS
              </div>
              {!collapsed && (
                <div className="min-w-0">
                  <div className="font-display font-bold text-[13px] text-[#0F172A] leading-tight">
                    Tracker System App
                  </div>
                  <div className="text-[10px] font-medium text-[#64748B]">
                    Financial Control Studio
                  </div>
                </div>
              )}
            </Link>

            {!collapsed && (
              <button
                type="button"
                onClick={toggleCollapsed}
                title="Collapse Sidebar"
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#EEF2F6] transition shrink-0"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {collapsed && (
            <div className="px-2.5 pt-2.5 flex justify-center shrink-0">
              <button
                type="button"
                onClick={toggleCollapsed}
                title="Expand Sidebar"
                className="p-2 rounded-xl border border-[#E5E7EB] bg-white text-[#475569] hover:text-[#0F172A] transition"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* 中间菜单列表 */}
          <nav
            ref={navScrollRef}
            className="flex-1 overflow-y-auto sidebar-scroll px-2.5 py-3"
          >
            {renderSidebarSections(false)}
          </nav>

          {/* 5. 底部账号卡片（展示 Account Name、Email 与 Role Name） */}
          <div className="p-3 border-t border-[#E5E7EB]/90 dark:border-[#1E293B] bg-gradient-to-b from-[#FAFBFD] to-[#F1F3F6] dark:from-[#0F172A] dark:to-[#0B1220] shrink-0">
            {collapsed ? (
              <div className="flex flex-col items-center gap-2.5">
                <Link
                  href="/profile"
                  title={`${user.fullName} (${user.email}) · ${user.roleLabel}`}
                  className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#111827] to-[#3F3F46] text-white text-[11px] font-bold flex items-center justify-center"
                >
                  {initials}
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Sign Out"
                  className="w-9 h-8 rounded-lg border border-[#D5DAE2] bg-white text-[#64748B] hover:text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] flex items-center justify-center transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] shadow-2xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <Link href="/profile" className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] break-words leading-snug">
                      {user.fullName}
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] break-all leading-snug">
                      {user.email}
                    </div>
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    title="Sign Out"
                    aria-label="Sign Out"
                    className="p-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#64748B] hover:text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] transition shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#F1F5F9] dark:border-[#1E293B]">
                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#111827] dark:bg-[#1E293B] text-white dark:text-[#E2E8F0] border border-transparent dark:border-[#334155]">
                    {user.roleLabel}
                  </span>
                </div>
              </div>
            )}

            {/* Version 1.0.1 分区与更新图标按钮 */}
            {!collapsed && (
              <div className="mt-2 px-3 py-2 rounded-xl bg-white/90 dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono font-bold text-[#334155] dark:text-[#E2E8F0]">
                    Version {versionInfo.currentVersion}
                  </div>
                  {versionInfo.hasUpdate && (
                    <div className="text-[10px] font-semibold text-[#D97706] dark:text-amber-400">
                      v{versionInfo.latestVersion} Available
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleVersionUpdateClick}
                  disabled={checkingVersion}
                  title={
                    versionInfo.hasUpdate
                      ? `Update to Version ${versionInfo.latestVersion}`
                      : 'Check for updates'
                  }
                  className={`p-1.5 rounded-lg border transition shrink-0 ${
                    versionInfo.hasUpdate
                      ? 'bg-[#059669] border-[#10B981] text-white hover:opacity-90'
                      : 'bg-[#F8FAFC] dark:bg-[#1E293B] border-[#E2E8F0] dark:border-[#334155] text-[#64748B] hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingVersion ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* 6. 右侧主内容区（独立垂直滚动容器，确保顶部栏与左侧栏始终固定不漂移） */}
        <div className="flex-1 min-w-0 flex flex-col md:h-full md:overflow-hidden pb-20 md:pb-0">
          <header className="sticky top-0 md:static shrink-0 z-10 min-h-14 py-2.5 bg-white/95 border-b border-[#E5E7EB]/90 px-4 sm:px-6 lg:px-7 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-[140px] flex-1">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open Navigation Menu"
                className="md:hidden p-2 -ml-2 rounded-xl text-[#475569] hover:bg-[#F1F5F9] shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="font-display font-bold text-[15px] sm:text-base text-[#0F172A] leading-tight break-words">
                  {header.title}
                </h1>
                {header.subtitle && (
                  <p className="hidden lg:block text-[11px] text-[#64748B] break-words">
                    {header.subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end max-w-full">
              {/* 顶部工具栏：三语切换（EN/中文/BM）与 Light/Dark 切换 */}
              <div className="hidden sm:flex items-center">
                <PreferenceControls compact />
              </div>

              {/* 顶部栏：Subscription Plans 入口 */}
              <Link
                href="/plans"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-semibold bg-gradient-to-b from-white to-[#F3F4F6] text-[#111827] border border-[#D5DAE2] hover:border-[#94A3B8] transition whitespace-nowrap"
              >
                <Crown className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FBBF24]" />
                <span>Subscription Plans</span>
              </Link>

              {/* 顶部栏内嵌 3D 动态 AI Assistant 快捷入口（带呼吸光环与交互动画，绝不遮挡页面底部任何按钮） */}
              {canAccessPage('ai_analysis') && (
                <button
                  type="button"
                  onClick={() => setChatDrawerOpen(true)}
                  aria-label="Open AI Assistant"
                  title="Open 小追 (Aria) AI Assistant"
                  className="group relative inline-flex items-center gap-1.5 pl-1.5 pr-3 py-1 rounded-full text-[11px] font-semibold bg-gradient-to-r from-[#111827] to-[#334155] text-white border border-[#1E293B] dark:from-[#F8FAFC] dark:to-[#CBD5E1] dark:text-[#0F172A] dark:border-[#E2E8F0] hover:scale-105 active:scale-95 transition-all duration-200 whitespace-nowrap shadow-md"
                >
                  <span className="absolute -inset-0.5 rounded-full bg-gradient-to-r from-teal-400/35 via-sky-400/25 to-emerald-400/35 blur-[3px] opacity-60 group-hover:opacity-100 transition-opacity -z-10" />
                  <span className="relative flex items-center justify-center group-hover:animate-bounce">
                    <span className="absolute inset-0 rounded-full bg-teal-400/30 animate-ping" />
                    <Robot3DAvatar size={24} />
                  </span>
                  <span>AI Assistant</span>
                </button>
              )}

              {aiQuota && (
                <Link
                  href="/billing"
                  className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-semibold tabular-nums bg-gradient-to-b from-white to-[#F3F4F6] text-[#111827] border border-[#D5DAE2] hover:border-[#94A3B8] transition whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3 text-[#334155]" />
                  <span>
                    {aiQuota.isUnlimited
                      ? 'AI Credits: Unlimited'
                      : `AI Left: ${aiQuota.remaining}/${aiQuota.limit}`}
                  </span>
                </Link>
              )}

              <Link
                href="/notifications"
                className={`relative p-2 rounded-xl border transition ${
                  unreadNotifications > 0
                    ? 'border-[#F87171] bg-[#FEF2F2]/70 text-[#991B1B] hover:bg-[#FEF2F2]'
                    : 'border-[#E2E8F0] bg-gradient-to-b from-white to-[#F8FAFC] text-[#475569] hover:text-[#0F172A] hover:border-[#CBD5E1]'
                }`}
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#EF4444] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifications > 9 ? '9+' : unreadNotifications}
                  </span>
                )}
              </Link>
            </div>
          </header>

          <main className="flex-1 md:overflow-y-auto sidebar-scroll w-full">
            <div className="w-full max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-7 py-4 sm:py-5">
              {children}
            </div>
          </main>
        </div>

        {/* 6b. 居中打开的大尺寸 AI 聊天助手弹窗（每次打开自动触发热情问候语） */}
        {canAccessPage('ai_analysis') && (
          <Modal
            open={chatDrawerOpen}
            onClose={() => setChatDrawerOpen(false)}
            title="小追 (Aria) · Tracker System AI Assistant"
            maxWidthClass="max-w-4xl"
          >
            {chatDrawerOpen && <RobotChatbot3D compact />}
          </Modal>
        )}

        {/* 7. 移动端侧边抽屉菜单 */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-[75] md:hidden flex">
            <div className="fixed inset-0 bg-black/45" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative w-72 max-w-[85vw] bg-gradient-to-b from-white to-[#F4F6F9] h-full shadow-2xl flex flex-col justify-between p-4 z-10">
              <div className="overflow-y-auto space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#111827] to-[#3F3F46] text-white font-bold text-xs flex items-center justify-center">
                      TS
                    </div>
                    <span className="font-display font-bold text-sm text-[#0F172A]">
                      Tracker System App
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9]"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* 移动端抽屉内语言与亮暗模式快捷切换 */}
                <div className="pt-1">
                  <PreferenceControls compact />
                </div>

                {renderSidebarSections(true)}
              </div>

              {/* 移动端账号区同样展示 Name、Email 与 Role Name */}
              <div className="pt-3 border-t border-[#E5E7EB] dark:border-[#1E293B] space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-xs font-bold text-[#0F172A] dark:text-[#F8FAFC] break-words">{user.fullName}</div>
                    <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] break-all">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="p-2 rounded-xl bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] shrink-0"
                    aria-label="Sign Out"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#111827] dark:bg-[#1E293B] text-white dark:text-[#E2E8F0]">
                    {user.roleLabel}
                  </span>
                </div>
              </div>
              <div className="mt-2 px-3 py-2 rounded-xl bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono font-bold text-[#334155] dark:text-[#E2E8F0]">
                    Version {versionInfo.currentVersion}
                  </div>
                  {versionInfo.hasUpdate && (
                    <div className="text-[10px] font-semibold text-[#D97706] dark:text-amber-400">
                      v{versionInfo.latestVersion} Available
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleVersionUpdateClick}
                  disabled={checkingVersion}
                  title={
                    versionInfo.hasUpdate
                      ? `Update to Version ${versionInfo.latestVersion}`
                      : 'Check for updates'
                  }
                  className={`p-1.5 rounded-lg border transition shrink-0 ${
                    versionInfo.hasUpdate
                      ? 'bg-[#059669] border-[#10B981] text-white hover:opacity-90'
                      : 'bg-[#F8FAFC] dark:bg-[#1E293B] border-[#E2E8F0] dark:border-[#334155] text-[#64748B] hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingVersion ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 8. 移动端底部快捷导航栏 */}
        <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-[#E5E7EB] px-1.5 py-1.5 grid grid-cols-5 gap-1">
          {[
            { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { href: '/expenses', label: 'Expense', icon: Receipt },
            { href: '/income', label: 'Income', icon: Wallet },
            { href: '/splits', label: 'Splits', icon: Users },
            {
              href: visibleAdminItems.length > 0 ? '/admin/overview' : '/friends',
              label: visibleAdminItems.length > 0 ? 'Admin' : 'Friends',
              icon: visibleAdminItems.length > 0 ? ShieldCheck : UserPlus,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active =
              pathname === tab.href ||
              (tab.href === '/admin/overview' && pathname.startsWith('/admin'));
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`flex flex-col items-center justify-center py-1 rounded-xl text-[10px] font-semibold transition ${
                  active ? 'text-white bg-[#111827]' : 'text-[#64748B]'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5" />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </ShellHeaderContext.Provider>
  );
}

// 9. 页面外壳（注入 Header 标题与角色页面访问保护）
export function AppShell({
  title,
  subtitle,
  requiredPageKey,
  children,
}: {
  title: string;
  subtitle?: string;
  requiredPageKey?: string;
  children: React.ReactNode;
}) {
  const ctx = useContext(ShellHeaderContext);
  const setHeader = ctx?.setHeader;
  const { user, canAccessPage } = useAuth();

  useEffect(() => {
    setHeader?.({ title, subtitle });
  }, [setHeader, title, subtitle]);

  const isCurrentPageBlocked =
    requiredPageKey &&
    user &&
    !canAccessPage(requiredPageKey) &&
    user.role !== 'superadmin';

  if (isCurrentPageBlocked) {
    return (
      <div className="ledger-card p-8 sm:p-12 max-w-lg mx-auto text-center space-y-4 mt-8">
        <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] text-[#EF4444] flex items-center justify-center mx-auto border border-[#FECACA]">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="font-display font-bold text-xl text-[#0F172A]">Page Access Restricted</h2>
        <p className="text-sm text-[#64748B] leading-relaxed">
          Your Current Plan Or Role ({user?.roleLabel}) Does Not Include Access To This Page. Upgrade Your Plan Or Contact An Administrator.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link href="/billing" className="btn-primary">
            View Subscription Plans
          </Link>
          <Link href="/dashboard" className="btn-secondary">
            Back To Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return <div className="page-enter-3d">{children}</div>;
}
