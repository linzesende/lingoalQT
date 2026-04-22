import { useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, Users, FolderArchive, FileText, PenLine, AlertTriangle, BarChart3 } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { path: "/", label: "首页", icon: LayoutDashboard },
  { path: "/classes", label: "班级管理", icon: Users },
  { path: "/exams", label: "试卷备份", icon: FolderArchive },
  { path: "/docs", label: "Word 文档", icon: FileText },
  { path: "/answers", label: "答案录入", icon: PenLine },
  { path: "/mistakes", label: "错题库", icon: AlertTriangle },
  { path: "/reports", label: "报告系统", icon: BarChart3 },
];

export default function AppSidebar() {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <aside className="flex flex-col w-60 min-h-screen bg-sidebar border-r border-sidebar-border">
      {/* Brand */}
      <div className="flex items-center gap-3 px-5 py-6 border-b border-sidebar-border">
        <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-sidebar-primary">
          <span className="font-display text-sm font-bold text-sidebar-primary-foreground">R</span>
        </div>
        <div>
          <h1 className="font-display text-base font-bold text-sidebar-foreground tracking-tight">Rex错题宝</h1>
          <p className="text-xs text-sidebar-muted">教研智能助手</p>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map(item => {
          const isActive = item.path === "/" ? location.pathname === "/" : location.pathname.startsWith(item.path);
          return (
            <button
              key={item.path}
              onClick={() => navigate(item.path)}
              className={cn(
                "flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150",
                isActive
                  ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-sm"
                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
              )}
            >
              <item.icon className={cn("w-4.5 h-4.5", isActive && "text-sidebar-primary")} size={18} />
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="px-5 py-4 border-t border-sidebar-border">
        <p className="text-xs text-sidebar-muted">v3.2 · 本地版</p>
      </div>
    </aside>
  );
}
