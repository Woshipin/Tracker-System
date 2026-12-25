/**
 * 文件说明：马来西亚 LHDN 个人所得税扣税类别与年度官方上限配置（YA 2025/2026）
 */

const LHDN_RELIEF_CATEGORIES = [
  { key: 'lifestyle', label: 'Lifestyle (Books, Devices, Internet)', annual_cap_myr: 2500 },
  { key: 'sports_equipment', label: 'Sports Equipment & Gym Fees', annual_cap_myr: 1000 },
  { key: 'medical', label: 'Medical & Health Checkup', annual_cap_myr: 10000 },
  { key: 'education', label: 'Self Education & Upskilling Fees', annual_cap_myr: 7000 },
  { key: 'ev_charging', label: 'EV Charging Facilities', annual_cap_myr: 2500 },
  { key: 'childcare', label: 'Childcare / Kindergarten Fees', annual_cap_myr: 3000 },
  { key: 'insurance_epf', label: 'Life Insurance & EPF Contributions', annual_cap_myr: 7000 },
  { key: 'parents_medical', label: 'Parents Medical & Care Expenses', annual_cap_myr: 8000 },
  { key: 'domestic_tourism', label: 'Domestic Tourism & Local Travel', annual_cap_myr: 1000 },
  { key: 'sspn_savings', label: 'SSPN Net Education Savings', annual_cap_myr: 8000 },
];

const LHDN_VALID_KEYS = new Set(['none', ...LHDN_RELIEF_CATEGORIES.map((c) => c.key)]);

module.exports = { LHDN_RELIEF_CATEGORIES, LHDN_VALID_KEYS };
