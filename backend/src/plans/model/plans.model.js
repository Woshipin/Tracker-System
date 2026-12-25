/**
 * File: Plans Module Model Formatter
 */

function toPlanDto(row) {
  if (!row) return null;
  const aiLimit = Number(row.ai_monthly_limit);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    mappedRole: row.mapped_role,
    tagline: row.tagline,
    monthlyPrice: Number(row.monthly_price),
    annualPrice: Number(row.annual_price),
    aiMonthlyLimit: aiLimit,
    isUnlimitedAi: aiLimit < 0,
    recommended: Boolean(row.recommended),
    isActive: Boolean(row.is_active),
    features: Array.isArray(row.features) ? row.features : [],
    sortOrder: Number(row.sort_order),
    updatedAt: row.updated_at,
  };
}

module.exports = { toPlanDto };
