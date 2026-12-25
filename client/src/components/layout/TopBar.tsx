import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, LogOut, Menu, Moon, Sun, User, X } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import {
  getGithubNotifications,
  markAllGithubNotificationsRead,
  markGithubNotificationRead,
} from "../../api/githubPlatform";
import { NavItems } from "../../types/navigation";
import { LogoIcon } from "../Logo";

interface TopBarProps {
  isDarkMode: boolean;
  onToggleTheme: () => void;
}

const TopBar: React.FC<TopBarProps> = ({ isDarkMode, onToggleTheme }) => {
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const notificationsRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  const notifications = useQuery({
    queryKey: ["github-notifications"],
    queryFn: getGithubNotifications,
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });
  const refreshNotifications = () =>
    queryClient.invalidateQueries({ queryKey: ["github-notifications"] });
  const readNotification = useMutation({
    mutationFn: markGithubNotificationRead,
    onSuccess: refreshNotifications,
  });
  const readAll = useMutation({
    mutationFn: markAllGithubNotificationsRead,
    onSuccess: refreshNotifications,
  });

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (notificationsRef.current && !notificationsRef.current.contains(target)) {
        setNotificationsOpen(false);
      }
      if (accountRef.current && !accountRef.current.contains(target)) {
        setAccountOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotificationsOpen(false);
        setAccountOpen(false);
        setMobileNavOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleLogout = async () => {
    setAccountOpen(false);
    try {
      await logout();
    } catch {
      // Even if network error occurs, local logout already cleans up
    }
  };

  return (
    <header className="relative z-40 h-16 shrink-0 border-b border-slate-200/80 bg-white">
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6">
        {/* Brand */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((open) => !open)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50 lg:hidden"
            aria-label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileNavOpen}
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <NavLink
            to="/"
            className="group flex items-center gap-2.5 rounded-xl py-1 pr-1.5 transition hover:opacity-90"
            aria-label="CollabSpace home"
          >
            <LogoIcon size="sm" />
            <span className="text-[15px] font-bold tracking-tight text-slate-900">
              CollabSpace
            </span>
          </NavLink>
        </div>

        {/* Unified primary navigation */}
        <nav
          aria-label="Main navigation"
          className="hidden lg:flex min-w-0 items-center gap-1 overflow-x-auto"
        >
          {NavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                end={item.path === "/"}
                to={item.path}
                className={({ isActive }) =>
                  `inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors ${
                    isActive
                      ? "bg-violet-50 font-semibold text-violet-700"
                      : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon size={15} strokeWidth={isActive ? 2.25 : 1.9} />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Essential actions only: Notifications, Theme, Account */}
        <div className="flex shrink-0 items-center gap-2">
          <div ref={notificationsRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setAccountOpen(false);
                setNotificationsOpen((open) => !open);
              }}
              className="relative flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-violet-300 hover:text-violet-700"
              aria-label="Notifications"
              aria-expanded={notificationsOpen}
            >
              <Bell className="h-4 w-4" />
              {!!notifications.data?.unread && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[9px] font-bold text-white">
                  {notifications.data.unread > 9 ? "9+" : notifications.data.unread}
                </span>
              )}
            </button>
            {notificationsOpen && (
              <div className="absolute right-0 top-11 z-50 w-[min(92vw,360px)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Notifications</p>
                    <p className="text-[11px] text-slate-500">Contribution updates</p>
                  </div>
                  {notifications.data?.unread ? (
                    <button
                      type="button"
                      onClick={() => readAll.mutate()}
                      disabled={readAll.isPending}
                      className="text-xs font-semibold text-violet-700 hover:text-violet-900"
                    >
                      Mark all read
                    </button>
                  ) : null}
                </div>
                <div className="max-h-96 overflow-y-auto">
                  {notifications.isLoading ? (
                    <p className="p-4 text-sm text-slate-500">Loading updates…</p>
                  ) : notifications.data?.items.length ? (
                    notifications.data.items.map((item) => (
                      <Link
                        key={item.id}
                        to={item.href || "/activity"}
                        onClick={() => {
                          setNotificationsOpen(false);
                          if (!item.read_at) readNotification.mutate(item.id);
                        }}
                        className={`block border-b border-slate-100 px-4 py-3 transition hover:bg-violet-50 ${
                          item.read_at ? "bg-white" : "bg-violet-50/60"
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <span
                            className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                              item.read_at ? "bg-transparent" : "bg-violet-600"
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-800">{item.title}</p>
                            {item.body ? (
                              <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-500">
                                {item.body}
                              </p>
                            ) : null}
                            <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                              {item.type.replaceAll("_", " ")}
                            </p>
                          </div>
                        </div>
                      </Link>
                    ))
                  ) : (
                    <p className="p-5 text-sm text-slate-500">You’re up to date.</p>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            role="switch"
            aria-checked={isDarkMode}
            aria-label="Dark theme"
            title={`Turn ${isDarkMode ? "off" : "on"} dark theme`}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-violet-300 hover:text-violet-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            {isDarkMode ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>

          <div ref={accountRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen(false);
                setAccountOpen((open) => !open);
              }}
              aria-label="Account menu"
              aria-expanded={accountOpen}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-violet-50 text-xs font-semibold text-violet-700 transition hover:border-violet-300"
            >
              {user?.name ? user.name.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
            </button>
            {accountOpen && (
              <div className="absolute right-0 top-11 z-50 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                {user && (
                  <div className="border-b border-slate-100 px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
                    <p className="truncate text-xs text-slate-500">{user.email}</p>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-rose-50 hover:text-rose-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Responsive mobile navigation drawer */}
      {mobileNavOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-b border-slate-200 bg-white px-4 py-3 shadow-lg lg:hidden"
        >
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {NavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  end={item.path === "/"}
                  to={item.path}
                  onClick={() => setMobileNavOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-medium transition-colors ${
                      isActive
                        ? "bg-violet-50 font-semibold text-violet-700"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`
                  }
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
};

export default TopBar;
