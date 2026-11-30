export function deleteSelectedScanHistory<T extends { id: string }>(
  history: T[],
  selectedIds: ReadonlySet<string>,
  displayedId: string | null
): { items: T[]; clearsDisplayedResult: boolean } {
  const clearsDisplayedResult =
    displayedId !== null && history.some((item) => item.id === displayedId && selectedIds.has(item.id));

  return {
    items: history.filter((item) => !selectedIds.has(item.id)),
    clearsDisplayedResult,
  };
}
