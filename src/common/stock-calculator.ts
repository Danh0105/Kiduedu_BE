/**
 * Stock math for inventory issue flows.
 * Kept pure so unit tests can cover stock transitions without a DB.
 */

/** Resulting stock after issuing `issueQty` units from `beforeStock`. Throws when insufficient. */
export function calculateIssueStockAfter(beforeStock: number, issueQty: number): number {
  if (!Number.isFinite(beforeStock) || !Number.isFinite(issueQty)) {
    throw new Error('Invalid stock values');
  }
  if (issueQty < 0) {
    throw new Error('Issue quantity must be >= 0');
  }
  const after = beforeStock - issueQty;
  if (after < 0) {
    throw new Error(`Insufficient stock: requested ${issueQty}, available ${beforeStock}`);
  }
  return after;
}
