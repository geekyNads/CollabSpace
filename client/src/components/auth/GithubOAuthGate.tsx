import { useState, type ReactNode } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { PixelWindow } from "../layout/PixelPage";

interface GithubOAuthGateProps {
  title: string;
  description: string;
  children: ReactNode;
}

function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] fill-current" aria-hidden="true">
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.387.6.111.82-.258.82-.577 0-.285-.011-1.04-.016-2.04-3.338.726-4.042-1.61-4.042-1.61-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.73.083-.73 1.205.085 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.108-.775.418-1.305.762-1.604-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.469-2.381 1.236-3.221-.124-.303-.536-1.523.117-3.176 0 0 1.008-.322 3.3 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.29-1.552 3.296-1.23 3.296-1.23.655 1.653.243 2.873.12 3.176.77.84 1.235 1.911 1.235 3.221 0 4.61-2.807 5.625-5.479 5.921.43.372.823 1.102.823 2.222 0 1.604-.015 2.896-.015 3.29 0 .321.216.694.825.576C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

export default function GithubOAuthGate({ title, description, children }: GithubOAuthGateProps) {
  const { isAuthenticated, isInitializing, loginWithGithub } = useAuth();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");

  if (isInitializing) {
    return (
      <div className="gc-product-loading mx-auto flex max-w-xl flex-col items-center justify-center py-20 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[#C2410C]" />
        <p className="mt-3 text-sm text-[#6E6254]">Checking GitHub session…</p>
      </div>
    );
  }

  if (isAuthenticated) {
    return <>{children}</>;
  }

  const handleConnect = async () => {
    setConnecting(true);
    setError("");
    try {
      await loginWithGithub();
    } catch (err) {
      setError(err instanceof Error ? err.message : "GitHub connection failed. Please try again.");
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="gc-oauth-gate mx-auto max-w-3xl py-5">
      <PixelWindow title="GITHUB CONNECTION" className="text-center">
        <h2 className="mx-auto mt-7 max-w-xl text-2xl font-bold tracking-tight text-[#17213F]">{title}</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[#626b80]">{description}</p>

        {error && (
          <div role="alert" className="mx-auto mt-4 max-w-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="gc-oauth-actions">
          <button
            type="button"
            onClick={() => void handleConnect()}
            disabled={connecting}
            className="gc-oauth-button disabled:opacity-50"
          >
            {connecting ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <GitHubMark />}
            <span>{connecting ? "Connecting…" : "Continue with GitHub"}</span>
          </button>
          <p className="gc-oauth-public-note">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>Architecture and Context are available without signing in.</span>
          </p>
        </div>
      </PixelWindow>
    </div>
  );
}
