/**
 * Stock calculation helpers for inventory issue flows.
 * Kept pure (no side effects) so validation/rollback stays in the service transaction.
 */
export function calculateIssueStockAfter(beforeStock: number, quantity: number): number {
  return beforeStock - quantity;
}
