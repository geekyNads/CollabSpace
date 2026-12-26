import { useState, type ReactNode } from "react";
import { Code2, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { LogoWordmark } from "../Logo";

interface GithubOAuthGateProps {
  title: string;
  description: string;
  children: ReactNode;
}

export default function GithubOAuthGate({ title, description, children }: GithubOAuthGateProps) {
  const { isAuthenticated, isInitializing, loginWithGithub } = useAuth();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");

  if (isInitializing) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-20 text-center">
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
    <div className="mx-auto max-w-xl py-10">
      <section className="rounded-2xl border border-[#F1DFBD] bg-white p-8 text-center shadow-sm shadow-[#21180F]/[0.03]">
        <div className="mx-auto flex justify-center">
          <LogoWordmark size="md" />
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-[#21180F]">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-[#6E6254]">{description}</p>

        {error && (
          <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleConnect()}
          disabled={connecting}
          className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#C2410C] to-[#F2B600] px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-[#C2410C]/20 transition hover:-translate-y-0.5 hover:shadow-md disabled:opacity-50"
        >
          {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Code2 className="h-4 w-4" />}
          <span>Connect GitHub to continue</span>
        </button>

        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-[#6E6254]">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          Public Architecture &amp; Context work without signing in.
        </p>
      </section>
    </div>
  );
}
