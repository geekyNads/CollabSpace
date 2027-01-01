import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Loader2, LogOut, Menu, Star, User, X } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { NavItems } from "../../types/navigation";
import { MascotLogo } from "../Logo";


interface TopBarProps {
  isDarkMode?: boolean;
  onToggleTheme?: () => void;
}

const GitHubMark = ({ className }: { className: string }) => (
  <svg viewBox="0 0 24 24" className={`fill-current ${className}`} aria-hidden="true">
    <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.387.6.111.82-.258.82-.577 0-.285-.011-1.04-.016-2.04-3.338.726-4.042-1.61-4.042-1.61-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.73.083-.73 1.205.085 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.108-.775.418-1.305.762-1.604-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.469-2.381 1.236-3.221-.124-.303-.536-1.523.117-3.176 0 0 1.008-.322 3.3 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.29-1.552 3.296-1.23 3.296-1.23.655 1.653.243 2.873.12 3.176.77.84 1.235 1.911 1.235 3.221 0 4.61-2.807 5.625-5.479 5.921.43.372.823 1.102.823 2.222 0 1.604-.015 2.896-.015 3.29 0 .321.216.694.825.576C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
  </svg>
);

const TopBar: React.FC<TopBarProps> = () => {
  const { pathname } = useLocation();
  const { user, isAuthenticated, loginWithGithub, connectGithub, logout } = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState("");
  const [starCount, setStarCount] = useState<number | null>(null);

  const accountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("https://api.github.com/repos/piyusshhjangid/CollabSpace", {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error("GitHub star count is unavailable.");
        return response.json() as Promise<{ stargazers_count?: unknown }>;
      })
      .then((repository) => {
        if (typeof repository.stargazers_count === "number") {
          setStarCount(repository.stargazers_count);
        }
      })
      .catch(() => {
        // Keep the compact loading state if GitHub is unavailable.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (accountRef.current && !accountRef.current.contains(target)) {
        setAccountOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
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

  const handleConnectGithub = async () => {
    setConnecting(true);
    setAuthError("");
    try {
      if (isAuthenticated) await connectGithub();
      else await loginWithGithub();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Could not connect GitHub.");
    } finally {
      setConnecting(false);
    }
  };

  const handleLogout = async () => {
    setAccountOpen(false);
    try {
      await logout();
    } catch {
      // Local session is always cleared
    }
  };

  return (
    <header className="sticky top-0 z-40 shrink-0 bg-[#FFE0CB]/95 px-3 backdrop-blur-sm sm:px-5">
      <div className="relative mx-auto flex min-h-[66px] max-w-[1240px] items-center justify-between gap-3 rounded-b-[12px] border-2 border-[#17213F] bg-[#FFF8F0] px-3 shadow-[3px_3px_0_#17213F] sm:gap-4 sm:px-5">
        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileNavOpen((open) => !open)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#17213F] bg-white text-[#17213F] transition hover:bg-[#F7EAFB] lg:hidden"
            aria-label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileNavOpen}
          >
            {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <NavLink
            to="/"
            className="group flex items-center gap-2.5 rounded-xl py-1 pr-1.5 transition hover:opacity-90"
            aria-label="GitCollab home"
          >
            <MascotLogo size="sm" />
            <span className="text-base font-extrabold tracking-tight text-[#17213F]">Git<span className="text-[#D65E16]">Collab</span></span>
          </NavLink>
        </div>

        {/* 4-item navigation */}
        <nav aria-label="Main navigation" className="hidden min-w-0 items-center gap-1 lg:flex">
          {NavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                end
                to={item.path}
                className={({ isActive }) =>
                  {
                    const active = isActive || (item.path === "/architecture" && /^\/[^/]+\/[^/]+(?:\/tree\/.*)?$/.test(pathname)) || (item.path === "/context" && /^\/[^/]+\/[^/]+\/issues\/\d+$/.test(pathname));
                    return `inline-flex shrink-0 items-center gap-2 rounded-sm px-3.5 py-2 text-[13px] font-medium transition-all ${
                      active
                        ? "bg-[#FFE0CB] font-semibold text-[#A84412] ring-1 ring-[#E9B28B]"
                        : "text-[#52607E] hover:bg-[#FFF2E7] hover:text-[#17213F]"
                    }`;
                  }
                }
              >
                {() => (
                  <>
                    <Icon size={15} strokeWidth={2} />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* GitHub connection / Account */}
        <div className="flex shrink-0 items-center gap-2.5">
          <a
            href="https://github.com/piyusshhjangid/CollabSpace"
            target="_blank"
            rel="noreferrer"
            aria-label={`GitCollab repository on GitHub${starCount === null ? "" : `, ${starCount.toLocaleString()} stars`}`}
            title="Open GitCollab on GitHub"
            className={`${isAuthenticated ? "inline-flex" : "hidden min-[400px]:inline-flex"} h-9 items-center gap-2 rounded-sm border-2 border-[#17213F] bg-white px-2.5 text-xs font-semibold tabular-nums text-[#17213F] shadow-[2px_2px_0_#17213F] transition hover:translate-x-px hover:translate-y-px hover:shadow-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9652D6] sm:px-3`}
          >
            <GitHubMark className="h-4 w-4" />
            <Star className="h-3.5 w-3.5 fill-[#FF9B16] text-[#17213F]" aria-hidden="true" />
            <span aria-live="polite">{starCount === null ? "…" : starCount.toLocaleString()}</span>
          </a>
          {isAuthenticated ? (
            <div ref={accountRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((open) => !open)}
                aria-label="Account menu"
                aria-expanded={accountOpen}
                className="flex h-9 w-9 items-center justify-center rounded-sm border-2 border-[#17213F] bg-[#F7EAFB] text-xs font-semibold text-[#734291] transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9652D6]"
              >
                {user?.name ? user.name.charAt(0).toUpperCase() : <User className="h-4 w-4" />}
              </button>
              {accountOpen && (
                <div className="absolute right-0 top-11 z-50 w-56 overflow-hidden rounded-2xl border border-[#F1DFBD] bg-white p-1.5 shadow-lg shadow-[#21180F]/5">
                  {user && (
                    <div className="border-b border-[#F1DFBD] px-3 py-2.5">
                      <p className="truncate text-sm font-semibold text-[#21180F]">{user.name}</p>
                      <p className="truncate text-xs text-[#6E6254]">{user.email}</p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => { setAccountOpen(false); void handleConnectGithub(); }}
                    disabled={connecting}
                    className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#68677A] transition hover:bg-violet-50 hover:text-violet-700 disabled:opacity-50"
                  >
                    {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitHubMark className="h-3.5 w-3.5" />}
                    <span>Continue with GitHub</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-[#6E6254] transition hover:bg-rose-50 hover:text-rose-700"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleConnectGithub()}
              disabled={connecting}
              className="inline-flex h-9 items-center gap-2 rounded-sm border-2 border-[#17213F] bg-[#FF9B16] px-3 text-xs font-bold text-[#17213F] shadow-[2px_2px_0_#17213F] transition hover:translate-x-px hover:translate-y-px hover:shadow-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9652D6] disabled:opacity-50 sm:px-4"
            >
              {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitHubMark className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Continue with GitHub</span>
              <span className="sm:hidden">Sign in</span>
            </button>
          )}
        </div>
      </div>

      {authError && (
        <div role="alert" className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-center text-xs text-rose-700">
          {authError}
        </div>
      )}

      {/* Mobile navigation drawer */}
      {mobileNavOpen && (
        <nav
          aria-label="Mobile navigation"
          className="mx-auto max-w-[1240px] rounded-b-xl border-2 border-t-0 border-[#17213F] bg-[#FFF8F0] px-4 py-3 shadow-[4px_4px_0_#DFA5F5] lg:hidden"
        >
          <div className="grid grid-cols-2 gap-1.5">
            {NavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  end
                  to={item.path}
                  onClick={() => setMobileNavOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2 rounded-sm px-3 py-2.5 text-xs font-medium transition-colors ${
                      isActive || (item.path === "/architecture" && /^\/[^/]+\/[^/]+(?:\/tree\/.*)?$/.test(pathname)) || (item.path === "/context" && /^\/[^/]+\/[^/]+\/issues\/\d+$/.test(pathname))
                        ? "bg-[#FFE0CB] font-semibold text-[#A84412]"
                        : "text-[#52607E] hover:bg-[#FFF2E7] hover:text-[#17213F]"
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
