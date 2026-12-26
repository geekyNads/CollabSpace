import { useEffect, type ReactNode } from "react";
import { Link, Outlet } from "react-router-dom";
import TopBar from "./TopBar";
import { LogoWordmark } from "../Logo";

export default function AppLayout({ children }: { children?: ReactNode }) {
  useEffect(() => {
    document.documentElement.classList.remove("dark");
    document.documentElement.style.colorScheme = "light";
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[#FFF9ED] text-[#21180F]">
      <TopBar />
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children ?? <Outlet />}
      </main>
      <footer className="border-t border-[#F1DFBD] bg-white px-4 py-5 text-xs text-[#6E6254] sm:px-6">
        <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-3 sm:flex-row">
          <div className="flex items-center gap-3">
            <LogoWordmark size="sm" />
            <span>Understand repositories. Discover opportunities. Contribute better.</span>
          </div>
          <nav aria-label="Footer navigation" className="flex items-center gap-5">
            <Link to="/" className="transition hover:text-[#C2410C]">Architecture</Link>
            <Link to="/context" className="transition hover:text-[#C2410C]">Context</Link>
            <Link to="/issues" className="transition hover:text-[#C2410C]">Issues</Link>
            <Link to="/profile" className="transition hover:text-[#C2410C]">Profile</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
