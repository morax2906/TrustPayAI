import { Badge } from "@/components/ui/Badge";

export type RiskLevel = "safe" | "caution" | "high";

const LABELS: Record<RiskLevel, string> = {
  safe: "An toàn",
  caution: "Cần thận trọng",
  high: "Rủi ro cao",
};

// Reuses the shared Badge so risk colours always match the app (risk-safe / risk-caution / risk-high tokens).
export default function RiskBadge({ level }: { level: RiskLevel }) {
  return (
    <Badge variant={level} className="px-3 py-1 font-bold">
      {LABELS[level]}
    </Badge>
  );
}
