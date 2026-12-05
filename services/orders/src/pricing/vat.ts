import type { Country } from '../domain/types.js';

/**
 * Standard VAT rates in basis points (plan D3). Every product is at the standard rate of the
 * delivery country (brief 7.1). The rate used is copied onto the order, so a change here
 * applies to new orders only.
 */
export const VAT_RATE_BP: Record<Country, number> = {
  GB: 2000,
  IE: 2300,
};
