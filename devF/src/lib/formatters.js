const moneyFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const quantityFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

/**
 * Format monetary values strictly as numeric(14,2) in Algerian Dinars (DZD),
 * e.g. 18,400,000.00 DZD.
 */
export function formatMoney(value, currency = 'DZD') {
  const num = Number(value);
  if (!Number.isFinite(num)) return `0.00 ${currency}`;
  const sign = num < 0 ? '-' : '';
  return `${sign}${moneyFormatter.format(Math.abs(num))} ${currency}`;
}

/**
 * Format quantities strictly as numeric(14,3), e.g. 12,450.000.
 */
export function formatQuantity(value, unit = '') {
  const num = Number(value);
  const formatted = Number.isFinite(num) ? quantityFormatter.format(num) : '0.000';
  return unit ? `${formatted} ${unit}` : formatted;
}

export function getInitials(name = '') {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}
