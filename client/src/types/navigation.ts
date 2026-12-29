import {
  FileCode2,
  ListChecks,
  Network,
  UserRound,
} from "lucide-react";

import type { LucideIcon } from "lucide-react";

export interface NavItem {
  label: string;
  icon: LucideIcon;
  path: string;
}

export const NavItems: NavItem[] = [
  { label: "Architecture", icon: Network, path: "/architecture" },
  { label: "Context", icon: FileCode2, path: "/context" },
  { label: "Issues", icon: ListChecks, path: "/issues" },
  { label: "Profile", icon: UserRound, path: "/profile" },
];
