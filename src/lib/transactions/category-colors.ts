const CATEGORY_COLORS: Record<string, string> = {
  food: "#0B7A75",
  transport: "#152946",
  shopping: "#D97706",
  bills: "#AE2070",
  entertainment: "#2563EB",
  health: "#059669",
  education: "#7C3AED",
  transfer: "#DC2626",
  income: "#15803D",
  other: "#64748B",
  uncategorized: "#475569",
};

const NEUTRAL_CATEGORY_COLOR = "#475569";

export function getCategoryColor(slug: string | null | undefined): string {
  if (!slug) return NEUTRAL_CATEGORY_COLOR;
  return CATEGORY_COLORS[slug] ?? NEUTRAL_CATEGORY_COLOR;
}
