class UserProfile {
  final String id;
  final String fullName;
  final String username;
  final String email;
  final String role;
  final String roleLabel;
  final String phone;
  final String duitnowId;
  final String currency;
  final String status;

  const UserProfile({
    required this.id,
    required this.fullName,
    required this.username,
    required this.email,
    required this.role,
    required this.roleLabel,
    required this.phone,
    required this.duitnowId,
    required this.currency,
    required this.status,
  });

  factory UserProfile.fromJson(Map<String, dynamic> j) {
    return UserProfile(
      id: (j['id'] ?? '').toString(),
      fullName: (j['fullName'] ?? j['full_name'] ?? '').toString(),
      username: (j['username'] ?? '').toString(),
      email: (j['email'] ?? '').toString(),
      role: (j['role'] ?? 'normal_user').toString(),
      roleLabel: (j['roleLabel'] ?? j['role_label'] ?? j['role'] ?? 'User').toString(),
      phone: (j['phone'] ?? '').toString(),
      duitnowId: (j['duitnowId'] ?? j['duitnow_id'] ?? '').toString(),
      currency: (j['currency'] ?? 'MYR').toString(),
      status: (j['status'] ?? 'Active').toString(),
    );
  }

  String get initials {
    final parts = fullName.trim().split(RegExp(r'\s+')).where((e) => e.isNotEmpty).toList();
    if (parts.isEmpty) return 'TS';
    return parts.map((p) => p[0]).take(2).join().toUpperCase();
  }

  bool get isAdminRole => role == 'superadmin' || role == 'admin';
  bool get isSuperAdmin => role == 'superadmin';
}

class PagePermission {
  final String pageKey;
  final String pageLabel;
  final bool isAdminPage;
  final bool canAccess;

  const PagePermission({
    required this.pageKey,
    required this.pageLabel,
    required this.isAdminPage,
    required this.canAccess,
  });

  factory PagePermission.fromJson(Map<String, dynamic> j) {
    return PagePermission(
      pageKey: (j['pageKey'] ?? '').toString(),
      pageLabel: (j['pageLabel'] ?? '').toString(),
      isAdminPage: j['isAdminPage'] == true,
      canAccess: j['canAccess'] == true,
    );
  }
}

class AiQuotaStatus {
  final String billingMonth;
  final int used;
  final int limit;
  final int remaining;
  final bool isUnlimited;
  final String planName;

  const AiQuotaStatus({
    required this.billingMonth,
    required this.used,
    required this.limit,
    required this.remaining,
    required this.isUnlimited,
    required this.planName,
  });

  factory AiQuotaStatus.fromJson(Map<String, dynamic> j) {
    return AiQuotaStatus(
      billingMonth: (j['billingMonth'] ?? '').toString(),
      used: (j['used'] as num?)?.toInt() ?? 0,
      limit: (j['limit'] as num?)?.toInt() ?? 0,
      remaining: (j['remaining'] as num?)?.toInt() ?? 0,
      isUnlimited: j['isUnlimited'] == true,
      planName: (j['planName'] ?? '').toString(),
    );
  }
}

class ActiveSubscription {
  final String id;
  final String planId;
  final String planName;
  final String billingCycle;
  final double amount;
  final String status;
  final bool autoRenew;
  final String startedAt;
  final String expiresAt;
  final String? nextBillingAt;

  const ActiveSubscription({
    required this.id,
    required this.planId,
    required this.planName,
    required this.billingCycle,
    required this.amount,
    required this.status,
    required this.autoRenew,
    required this.startedAt,
    required this.expiresAt,
    this.nextBillingAt,
  });

  factory ActiveSubscription.fromJson(Map<String, dynamic> j) {
    return ActiveSubscription(
      id: (j['id'] ?? '').toString(),
      planId: (j['planId'] ?? '').toString(),
      planName: (j['planName'] ?? '').toString(),
      billingCycle: (j['billingCycle'] ?? '').toString(),
      amount: (j['amount'] as num?)?.toDouble() ?? 0,
      status: (j['status'] ?? '').toString(),
      autoRenew: j['autoRenew'] == true,
      startedAt: (j['startedAt'] ?? '').toString(),
      expiresAt: (j['expiresAt'] ?? '').toString(),
      nextBillingAt: j['nextBillingAt']?.toString(),
    );
  }
}

class EffectivePlan {
  final String? id;
  final String slug;
  final String name;
  final String mappedRole;
  final int aiMonthlyLimit;
  final List<String> allowedPages;
  final bool fromSubscription;

  const EffectivePlan({
    this.id,
    required this.slug,
    required this.name,
    required this.mappedRole,
    required this.aiMonthlyLimit,
    required this.allowedPages,
    required this.fromSubscription,
  });

  factory EffectivePlan.fromJson(Map<String, dynamic> j) {
    return EffectivePlan(
      id: j['id']?.toString(),
      slug: (j['slug'] ?? '').toString(),
      name: (j['name'] ?? '').toString(),
      mappedRole: (j['mappedRole'] ?? '').toString(),
      aiMonthlyLimit: (j['aiMonthlyLimit'] as num?)?.toInt() ?? 0,
      allowedPages: (j['allowedPages'] as List?)?.map((e) => e.toString()).toList() ?? const [],
      fromSubscription: j['fromSubscription'] == true,
    );
  }
}
