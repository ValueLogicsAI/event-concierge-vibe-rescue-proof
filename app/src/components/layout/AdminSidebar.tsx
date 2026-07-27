import {
  LayoutDashboard,
  Users,
  UsersRound,
  Calendar,
  MessageSquare,
  Upload,
  Settings,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useState } from "react";

const navigation = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "Users", href: "/users", icon: Users },
  { name: "Groups", href: "/groups", icon: UsersRound },
  { name: "Activities", href: "/activities", icon: Calendar },
  { name: "Messages", href: "/messages", icon: MessageSquare },
  { name: "Import/Export", href: "/import-export", icon: Upload },
];

const adminNavigation = [
  { name: "Administrators", href: "/administrators", icon: Settings },
];

interface AdminSidebarProps {
  onNavigate?: () => void;
}

export const AdminSidebar = ({ onNavigate }: AdminSidebarProps = {}) => {
  const [collapsed, setCollapsed] = useState(false);

  const linkClass = (isActive: boolean) =>
    cn(
      "group relative flex items-center rounded-lg px-3 py-2.5 text-sm font-medium transition-smooth",
      isActive
        ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-sm"
        : "text-sidebar-foreground/80 hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground"
    );

  return (
    <aside
      className={cn(
        "h-full bg-gradient-sidebar border-r border-sidebar-border transition-all duration-300 ease-out",
        collapsed ? "w-16" : "w-64"
      )}
    >
      <div className="flex h-full flex-col">
        <div className="flex h-16 items-center justify-between px-4 border-b border-sidebar-border/50">
          {!collapsed && (
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg bg-gradient-gold flex items-center justify-center shadow-sm">
                <Sparkles className="h-4 w-4 text-gold-foreground" />
              </div>
              <div className="flex flex-col leading-tight">
                <span className="font-display font-semibold text-sidebar-accent-foreground text-sm">Event Concierge</span>
                <span className="text-[10px] uppercase tracking-wider text-sidebar-foreground/60">Admin</span>
              </div>
            </div>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCollapsed(!collapsed)}
            className="hidden lg:flex h-8 w-8 p-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </Button>
        </div>

        <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
          <div className="space-y-1">
            {navigation.map((item) => (
              <NavLink key={item.name} to={item.href} onClick={onNavigate} className={({ isActive }) => linkClass(isActive)}>
                <item.icon className={cn("flex-shrink-0 h-[18px] w-[18px]", collapsed ? "mx-auto" : "mr-3")} />
                {!collapsed && <span>{item.name}</span>}
              </NavLink>
            ))}
          </div>

          <div className="pt-6">
            {!collapsed && (
              <h3 className="px-3 pb-2 text-[10px] font-semibold text-sidebar-foreground/50 uppercase tracking-widest">
                Admin
              </h3>
            )}
            <div className="space-y-1">
              {adminNavigation.map((item) => (
                <NavLink key={item.name} to={item.href} onClick={onNavigate} className={({ isActive }) => linkClass(isActive)}>
                  <item.icon className={cn("flex-shrink-0 h-[18px] w-[18px]", collapsed ? "mx-auto" : "mr-3")} />
                  {!collapsed && <span>{item.name}</span>}
                </NavLink>
              ))}
            </div>
          </div>
        </nav>

        {!collapsed && (
          <div className="p-3 border-t border-sidebar-border/50">
            <a
              href="https://imransite.com"
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded-lg bg-sidebar-accent/40 p-3 hover:bg-sidebar-accent/60 transition-smooth"
            >
              <p className="text-xs text-sidebar-foreground/70">Need help?</p>
              <p className="text-xs font-medium text-sidebar-accent-foreground mt-0.5">Contact support →</p>
            </a>
          </div>
        )}
      </div>
    </aside>
  );
};
