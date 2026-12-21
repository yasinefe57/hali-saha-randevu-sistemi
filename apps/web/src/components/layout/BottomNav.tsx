"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarIcon,
  CompassIcon,
  DashboardIcon,
  RadarIcon,
  UserIcon,
} from "@/components/ui";

const BOTTOM_NAV_ITEMS = [
  { href: "/sahalar", label: "Keşfet", icon: CompassIcon },
  { href: "/rezervasyonlarim", label: "Maçlarım", icon: CalendarIcon },
  { href: "/adam-lazim", label: "Adam Lazım", icon: RadarIcon },
  { href: "/profil", label: "Profil", icon: UserIcon },
  { href: "/yonetim/isletme", label: "Panel", icon: DashboardIcon },
];

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav className="bottom-nav" aria-label="Mobil alt menü">
      <div className="bottom-nav-inner">
        {BOTTOM_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.href ||
            (item.href !== "/" && pathname.startsWith(`${item.href}/`));

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`bottom-nav-item${isActive ? " bottom-nav-item-active" : ""}`}
              aria-current={isActive ? "page" : undefined}
            >
              <Icon size={20} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
