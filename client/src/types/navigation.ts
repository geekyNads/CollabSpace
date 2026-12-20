import {
  Home,
  ListChecks,
  FolderGit2,
  GitPullRequest,
  UsersRound,
  Radio,
  Network,
} from "lucide-react";

import type { LucideIcon } from "lucide-react";

export interface NavItem {
  label: string;
  icon: LucideIcon;
  path: string;
}

export const NavItems: NavItem[] = [
  { label: "Overview", icon: Home, path: "/" },
  { label: "Repositories", icon: FolderGit2, path: "/repositories" },
  { label: "Codebase guide", icon: Network, path: "/codebase" },
  { label: "Tasks", icon: ListChecks, path: "/tasks" },
  { label: "Pull Requests", icon: GitPullRequest, path: "/pull-requests" },
  { label: "Contributors", icon: UsersRound, path: "/contributors" },
  { label: "Activity", icon: Radio, path: "/activity" },
];
