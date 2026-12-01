export function resolvePageInput(value: string, totalPages: number): number | null {
  if (value.trim() === "" || !Number.isInteger(totalPages) || totalPages < 1) {
    return null;
  }

  const page = Number(value);
  if (!Number.isInteger(page) || page < 1 || page > totalPages) {
    return null;
  }

  return page;
}
