import { Building2, CalendarCheck2, CheckSquare, FileText, FlaskConical, Menu, Phone, UserCheck, Users } from "lucide-react";
import { useLocation, Link } from "wouter";
import { cn } from "@/lib/utils";
import { useTenant } from "@/lib/tenant";
import { useActiveProgramConfig } from "@/lib/programConfig";
import { mobileBottomNavItems, programNavVisible } from "@shared/programs";

type MobileBottomNavProps = {
  onMore: () => void;
};

const ICON_BY_HREF: Record<string, any> = {
  "/leads": Users,
  "/opportunities": Building2,
  "/dialer-workspace": Phone,
  "/today": CalendarCheck2,
  "/buyers": UserCheck,
  "/contracts": FileText,
  "/tasks": CheckSquare,
  "/playground": FlaskConical,
};

/** Program-aware bottom nav (P0 slice 6): doors + labels come from the
 *  active program's modules, intersected with tenant visibility — no more
 *  four hardcoded Wholesaling doors on every program. */
export function MobileBottomNav({ onMore }: MobileBottomNavProps) {
  const [location] = useLocation();
  const tenant = useTenant();
  const { program, tier } = useActiveProgramConfig();

  // Program-aware doors (ours) + Research Lab door (theirs), the latter
  // gated by the same tenant + program-module visibility as every door.
  const programItems = mobileBottomNavItems(program, tier)
    .filter((i) => tenant.navVisible(i.href))
    .map((i) => ({ ...i, icon: ICON_BY_HREF[i.href] || Users }));
  const items = [
    ...programItems,
    ...(tenant.navVisible("/playground") &&
    programNavVisible(program, tier, "/playground") &&
    !programItems.some((i) => i.href === "/playground")
      ? [{ label: "Lab", href: "/playground", icon: FlaskConical }]
      : []),
  ];

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/70 lg:hidden lg-bottomnav"
      aria-label="Primary navigation"
      data-testid="mobile-bottom-nav"
    >
      <div className="mx-auto flex h-16 w-full max-w-7xl items-stretch px-2 pb-[env(safe-area-inset-bottom)]">
        {items.map((item) => {
          const active = location === item.href || location.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} className="flex flex-1 min-w-0">
              <div
                className={cn(
                  "flex flex-1 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-1 text-[10px] font-medium",
                  active ? "text-primary" : "text-muted-foreground"
                )}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="max-w-full truncate leading-none">{item.label}</span>
              </div>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={onMore}
          className="flex flex-1 flex-col items-center justify-center gap-1 rounded-md px-2 text-[10px] font-medium text-muted-foreground"
          aria-label="More"
          data-testid="mobile-bottom-nav-more"
        >
          <Menu className="h-5 w-5" />
          <span className="leading-none">More</span>
        </button>
      </div>
    </nav>
  );
}
