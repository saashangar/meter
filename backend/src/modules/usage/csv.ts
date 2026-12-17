/** Quotes every field and defuses spreadsheet formulas. */
export function toCsv(rows: unknown[][]): string {
  const field = (value: unknown) => {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return rows.map((row) => row.map(field).join(',')).join('\n') + '\n';
}
