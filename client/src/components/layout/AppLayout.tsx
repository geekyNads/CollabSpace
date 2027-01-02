import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { Link, Outlet, useLocation } from "react-router-dom";
import ErrorBoundary from "./ErrorBoundary";
import TopBar from "./TopBar";
import { MascotLogo } from "../Logo";

const GitHubMark = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
    <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.387.6.111.82-.258.82-.577 0-.285-.011-1.04-.016-2.04-3.338.726-4.042-1.61-4.042-1.61-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.73.083-.73 1.205.085 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.108-.775.418-1.305.762-1.604-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.469-2.381 1.236-3.221-.124-.303-.536-1.523.117-3.176 0 0 1.008-.322 3.3 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.29-1.552 3.296-1.23 3.296-1.23.655 1.653.243 2.873.12 3.176.77.84 1.235 1.911 1.235 3.221 0 4.61-2.807 5.625-5.479 5.921.43.372.823 1.102.823 2.222 0 1.604-.015 2.896-.015 3.29 0 .321.216.694.825.576C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
  </svg>
);

export default function AppLayout({ children }: { children?: ReactNode }) {
  const { key: locationKey } = useLocation();
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "light";
  }, []);

  const focusMain = () => mainRef.current?.focus();

  const handleSkipToContent = (event: MouseEvent<HTMLAnchorElement>) => {
    // Move focus directly so #main-content does not end up in shared URLs.
    event.preventDefault();
    focusMain();
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#FFE0CB] text-[#17213F]">
      <a
        href="#main-content"
        onClick={handleSkipToContent}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:border-2 focus:border-[#17213F] focus:bg-white focus:px-4 focus:py-2.5 focus:text-sm focus:font-bold focus:text-[#17213F] focus:shadow-[3px_3px_0_#17213F] focus:outline-3 focus:outline-offset-3 focus:outline-[#9652D6]"
      >
        Skip to main content
      </a>
      <TopBar />
      <main
        id="main-content"
        ref={mainRef}
        tabIndex={-1}
        className="min-w-0 flex-1 scroll-mt-[66px] px-4 py-6 outline-none sm:px-6 sm:py-8"
      >
        <ErrorBoundary resetKey={locationKey} onRetry={focusMain}>
          {children ?? <Outlet />}
        </ErrorBoundary>
      </main>
      <footer className="gc-footer-wrap px-4 pb-5 sm:px-6 sm:pb-7">
        <div className="gc-footer mx-auto max-w-[1240px]">
          <div className="gc-footer-windowbar" aria-hidden="true"><span /><span /><span /><b>GITCOLLAB — END OF TRANSMISSION</b></div>
          <div className="gc-footer-content">
            <div className="gc-footer-brand">
              <Link to="/" className="inline-flex items-center gap-2.5 rounded-sm font-bold text-[#17213F] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#9652D6]">
                <MascotLogo size="md" />
                <span className="text-lg tracking-tight">Git<span className="text-[#d65e16]">Collab</span></span>
              </Link>
              <p>Understand repositories.<br />Discover opportunities. Contribute better.</p>
              <a className="gc-footer-maintainer" href="https://github.com/piyusshhjangid" target="_blank" rel="noreferrer">
                <span className="gc-footer-maintainer-icon"><GitHubMark /></span>
                <span><small>MAINTAINED BY</small><b>@piyusshhjangid</b></span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>
            <nav className="gc-footer-links" aria-label="Footer navigation">
              <div><b>EXPLORE</b><Link to="/">Explore repositories</Link><Link to="/architecture">Architecture</Link><Link to="/context">Context</Link></div>
              <div><b>CONTRIBUTE</b><Link to="/issues">Issues</Link><Link to="/profile">Profile</Link></div>
              <div><b>PROJECT</b><a href="https://github.com/piyusshhjangid/CollabSpace" target="_blank" rel="noreferrer"><GitHubMark /> GitHub repository</a><a href="https://github.com/piyusshhjangid/CollabSpace/tree/main/docs" target="_blank" rel="noreferrer">Documentation <ExternalLink size={12} /></a></div>
            </nav>
          </div>
          <div className="gc-footer-bottom"><span>© {new Date().getFullYear()} GitCollab · Built for the open-source community</span><span className="gc-footer-status"><i /> PUBLIC ARCHITECTURE &amp; CONTEXT</span></div>
        </div>
      </footer>
    </div>
  );
}
