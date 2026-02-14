import { cn } from "@/lib/utils";

const statusStyles: Record<string, string> = {
  running: "status-running",
  completed: "status-completed",
  failed: "status-failed",
  pending: "status-pending",
  draft: "status-draft",
  active: "status-completed",
  archived: "status-draft",
  approved: "status-completed",
  rejected: "status-failed",
  pass: "status-completed",
  fail: "status-failed",
  cancelled: "status-draft",
};

export default function StatusBadge({ status }: { status: string }) {
  return (
    <span className={cn("status-badge", statusStyles[status] || "status-draft")}>
      <span className={cn(
        "w-1.5 h-1.5 rounded-full",
        status === "running" && "bg-primary animate-pulse-glow",
        status === "completed" && "bg-success",
        status === "failed" && "bg-destructive",
        status === "pending" && "bg-warning",
        status === "approved" && "bg-success",
        status === "rejected" && "bg-destructive",
        status === "active" && "bg-success",
        status === "pass" && "bg-success",
        status === "fail" && "bg-destructive",
        !["running", "completed", "failed", "pending", "approved", "rejected", "active", "pass", "fail"].includes(status) && "bg-muted-foreground",
      )} />
      {status}
    </span>
  );
}
