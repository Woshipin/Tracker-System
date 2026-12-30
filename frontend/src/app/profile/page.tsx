/**
 * 文件说明：个人资料与安全页面（支持点击 Edit 编辑并 Update 更新资料与密码、附带 Refresh 按钮与红框表单验证）
 */
'use client';

import React, { useEffect, useState } from 'react';
import { Save, Shield, UserCheck, Mail, Phone, Globe, Pencil, RefreshCw, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiRequest, withMinDelay } from '@/lib/api';
import { useAuth } from '@/components/AuthProvider';
import { useAlert } from '@/components/AlertProvider';
import { LoadingButton } from '@/components/LoadingButton';
import { PasswordInput } from '@/components/PasswordInput';
import { PhoneInput, splitPhoneValue, validateGlobalPhone } from '@/components/PhoneInput';

export default function ProfilePage() {
  const { user, canAccessPage, aiQuota, activeSubscription, setSessionFromPayload, refreshUser } = useAuth();
  const { showSuccess, showError } = useAlert();

  // 1. 个人资料编辑状态（支持查看/编辑切换）
  const [editingProfile, setEditingProfile] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phoneCode, setPhoneCode] = useState('+60');
  const [phoneLocal, setPhoneLocal] = useState('');
  const [duitnowId, setDuitnowId] = useState('');
  const [currency, setCurrency] = useState('MYR');
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [savingProfile, setSavingProfile] = useState(false);

  // 2. 修改密码状态
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passErrors, setPassErrors] = useState<Record<string, string>>({});
  const [savingPass, setSavingPass] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setUsername(user.username);
      setEmail(user.email);
      const parsed = splitPhoneValue(user.phone || '');
      setPhoneCode(parsed.code);
      setPhoneLocal(parsed.local);
      setDuitnowId(user.duitnowId || '');
      setCurrency(user.currency || 'MYR');
    }
  }, [user]);

  const handleRefresh = async () => {
    if (!canAccessPage('profile')) return;
    setRefreshing(true);
    try {
      await refreshUser();
      showSuccess('Profile Refreshed', 'Account Information Synced With Database.');
    } catch (err: any) {
      showError('Refresh Failed', err.message);
    } finally {
      setRefreshing(false);
    }
  };

  const handleCancelEdit = () => {
    if (user) {
      setFullName(user.fullName);
      setUsername(user.username);
      setEmail(user.email);
      const parsed = splitPhoneValue(user.phone || '');
      setPhoneCode(parsed.code);
      setPhoneLocal(parsed.local);
      setDuitnowId(user.duitnowId || '');
      setCurrency(user.currency || 'MYR');
    }
    setProfileErrors({});
    setEditingProfile(false);
  };

  // 3. 验证并保存个人资料更新
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    const next: Record<string, string> = {};
    if (!fullName.trim()) next.fullName = 'Full Name Is Required.';
    if (!username.trim()) next.username = 'Username Is Required.';
    if (!email.trim()) next.email = 'Email Is Required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = 'Please Enter A Valid Email.';
    }
    const phoneErr = validateGlobalPhone(phoneCode, phoneLocal);
    if (phoneErr) next.phone = phoneErr;
    setProfileErrors(next);
    if (Object.keys(next).length > 0) return;

    const combinedPhone = phoneLocal.trim() ? `${phoneCode} ${phoneLocal.trim()}` : '';
    setSavingProfile(true);
    try {
      const res = await withMinDelay(
        apiRequest('/auth/profile', {
          method: 'PATCH',
          body: {
            fullName: fullName.trim(),
            username: username.trim(),
            email: email.trim(),
            phone: combinedPhone,
            duitnowId: duitnowId.trim(),
            currency,
          },
        }),
        320
      );
      setSessionFromPayload(res);
      setEditingProfile(false);
      showSuccess('Profile Updated', res.message);
    } catch (err: any) {
      showError('Profile Update Failed', err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  // 4. 修改密码
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPass) return;
    const next: Record<string, string> = {};
    if (!currentPassword) next.currentPassword = 'Current Password Is Required.';
    if (!newPassword || newPassword.length < 8) {
      next.newPassword = 'New Password Must Be At Least 8 Characters.';
    } else if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword)) {
      next.newPassword = 'New Password Must Include Uppercase, Lowercase, Number, And Symbol.';
    }
    setPassErrors(next);
    if (Object.keys(next).length > 0) return;

    setSavingPass(true);
    try {
      const res = await withMinDelay(
        apiRequest('/auth/change-password', {
          method: 'PATCH',
          body: { currentPassword, newPassword },
        }),
        320
      );
      showSuccess('Password Changed', res.message);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err: any) {
      showError('Password Update Failed', err.message);
    } finally {
      setSavingPass(false);
    }
  };

  const initials = (user?.fullName || 'TS')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const planLabel = activeSubscription?.planName || aiQuota?.planName || user?.roleLabel || 'Free Plan';

  return (
    <AppShell
      title="Profile & Security"
      subtitle="View, Edit & Update Your Personal Identity, Currency & Account Security"
      requiredPageKey="profile"
    >
      <div className="space-y-5 max-w-5xl">
        {/* 账号头部卡片 + Refresh 与 Edit 按钮 */}
        <div className="ledger-card p-5 sm:p-6 bg-gradient-to-r from-white via-[#FAFBFD] to-[#EEF2F6]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#111827] via-[#27272A] to-[#52525B] text-white font-display font-bold text-xl flex items-center justify-center shadow-md shrink-0">
                {initials}
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-display font-bold text-xl text-[#0F172A] break-words">
                    {user?.fullName}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F1F5F9] text-[#334155] border border-[#E2E8F0]">
                    {user?.roleLabel}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#111827] text-white">
                    {planLabel}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
                  <span className="inline-flex items-center gap-1.5 break-all">
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    {user?.email}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 shrink-0" />@{user?.username}
                  </span>
                  {user?.phone && (
                    <span className="inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 shrink-0" />
                      {user.phone}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    {user?.currency}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                className="btn-secondary py-2 px-3 text-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              {!editingProfile && (
                <button
                  type="button"
                  onClick={() => setEditingProfile(true)}
                  className="btn-primary py-2 px-3.5 text-xs"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Profile</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 左右两栏设置面板 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleSaveProfile}
            noValidate
            className="ledger-card lg:col-span-7 p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="font-display font-bold text-base text-[#0F172A]">
                  Personal Information
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  {editingProfile
                    ? 'Edit Your Details Below And Click Update Profile.'
                    : 'Click "Edit Profile" To Modify Your Account Details.'}
                </p>
              </div>
              {!editingProfile && (
                <button
                  type="button"
                  onClick={() => setEditingProfile(true)}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">Full Name *</label>
                <input
                  type="text"
                  disabled={!editingProfile}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setProfileErrors((p) => ({ ...p, fullName: '' }));
                  }}
                  className={`ledger-input ${!editingProfile ? 'bg-[#F8FAFC] text-[#475569]' : ''} ${
                    profileErrors.fullName ? 'ledger-input-error' : ''
                  }`}
                />
                {profileErrors.fullName && (
                  <span className="field-error-text">{profileErrors.fullName}</span>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">Username *</label>
                <input
                  type="text"
                  disabled={!editingProfile}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setProfileErrors((p) => ({ ...p, username: '' }));
                  }}
                  className={`ledger-input font-mono ${!editingProfile ? 'bg-[#F8FAFC] text-[#475569]' : ''} ${
                    profileErrors.username ? 'ledger-input-error' : ''
                  }`}
                />
                {profileErrors.username && (
                  <span className="field-error-text">{profileErrors.username}</span>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">Email *</label>
                <input
                  type="email"
                  disabled={!editingProfile}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setProfileErrors((p) => ({ ...p, email: '' }));
                  }}
                  className={`ledger-input ${!editingProfile ? 'bg-[#F8FAFC] text-[#475569]' : ''} ${
                    profileErrors.email ? 'ledger-input-error' : ''
                  }`}
                />
                {profileErrors.email && <span className="field-error-text">{profileErrors.email}</span>}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">Phone Number</label>
                <PhoneInput
                  code={phoneCode}
                  local={phoneLocal}
                  disabled={!editingProfile}
                  onCodeChange={(code) => {
                    setPhoneCode(code);
                    if (profileErrors.phone) setProfileErrors((p) => ({ ...p, phone: '' }));
                  }}
                  onLocalChange={(local) => {
                    setPhoneLocal(local);
                    if (profileErrors.phone) setProfileErrors((p) => ({ ...p, phone: '' }));
                  }}
                  error={profileErrors.phone}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  DuitNow ID (Phone / Proxy For QR Splits)
                </label>
                <input
                  type="text"
                  disabled={!editingProfile}
                  value={duitnowId}
                  onChange={(e) => setDuitnowId(e.target.value)}
                  placeholder="+60 12-776 2531"
                  className={`ledger-input font-mono ${!editingProfile ? 'bg-[#F8FAFC] text-[#475569]' : ''}`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">Preferred Currency</label>
                <select
                  disabled={!editingProfile}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className={`ledger-input ${!editingProfile ? 'bg-[#F8FAFC] text-[#475569]' : ''}`}
                >
                  <option value="MYR">MYR — Malaysian Ringgit (RM)</option>
                  <option value="USD">USD — US Dollar ($)</option>
                  <option value="SGD">SGD — Singapore Dollar (S$)</option>
                  <option value="EUR">EUR — Euro (€)</option>
                  <option value="GBP">GBP — British Pound (£)</option>
                  <option value="JPY">JPY — Japanese Yen (¥)</option>
                </select>
              </div>
            </div>

            {editingProfile && (
              <div className="pt-2 flex flex-wrap justify-end gap-2">
                <button type="button" onClick={handleCancelEdit} className="btn-secondary text-xs py-2">
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
                <LoadingButton type="submit" loading={savingProfile} loadingText="Updating...">
                  <Save className="w-4 h-4" />
                  <span>Update Profile</span>
                </LoadingButton>
              </div>
            )}
          </form>

          {/* 修改密码面板 */}
          <form
            onSubmit={handleChangePassword}
            noValidate
            className="ledger-card lg:col-span-5 p-5 sm:p-6 space-y-4"
          >
            <div className="border-b border-[#E5E7EB] pb-3">
              <h3 className="font-display font-bold text-base text-[#0F172A] flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#111827]" />
                <span>Security &amp; Password</span>
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                Auto Logout Triggers Automatically After 1 Hour Of Inactivity.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">Current Password *</label>
              <PasswordInput
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  setPassErrors((p) => ({ ...p, currentPassword: '' }));
                }}
                placeholder="Enter Current Password"
                error={Boolean(passErrors.currentPassword)}
              />
              {passErrors.currentPassword && (
                <span className="field-error-text">{passErrors.currentPassword}</span>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">New Password *</label>
              <PasswordInput
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setPassErrors((p) => ({ ...p, newPassword: '' }));
                }}
                placeholder="Min 8 Chars (Upper, Lower, Number, Symbol)"
                error={Boolean(passErrors.newPassword)}
              />
              {passErrors.newPassword && (
                <span className="field-error-text">{passErrors.newPassword}</span>
              )}
            </div>

            <div className="pt-2">
              <LoadingButton
                type="submit"
                loading={savingPass}
                loadingText="Updating Password..."
                className="w-full"
              >
                Update Password
              </LoadingButton>
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
}
