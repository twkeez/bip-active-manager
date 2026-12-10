/**
 * The name to print on a practice's review cards when it has no public name:
 * the account name without internal labels, such as a group prefix
 * ("RPVH - ") or a location note in brackets ("(Naples, FL)").
 */
export function printName(accountName: string): string {
  const cleaned = accountName
    .replace(/^[A-Z]{2,6}\s+-\s+/, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
  return cleaned || accountName.trim();
}
