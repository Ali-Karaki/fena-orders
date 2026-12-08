/** Business limits decided in the plan. */

/** The 3rd failed payment cancels the order (plan A2). */
export const MAX_FAILED_PAYMENTS = 3;

/** Refunds within 14 days of payment (plan A4: UK Consumer Contracts Regulations, payment standing in for delivery). */
export const REFUND_WINDOW_DAYS = 14;

export function refundDeadline(paidAt: Date): Date {
  return new Date(paidAt.getTime() + REFUND_WINDOW_DAYS * 24 * 60 * 60 * 1000);
}

/** Money columns are PostgreSQL `int`: an order whose amounts would not fit is refused. */
export const MAX_MINOR = 2_147_483_647;
