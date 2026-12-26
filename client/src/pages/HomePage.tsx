import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Code2, FileCode2, GitBranch, ListChecks, Network, Search } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { parseGithubInput, targetToAppPath } from "../lib/repoRoute";
import { LogoWordmark } from "../components/Logo";

const EXAMPLES = [
  { label: "facebook/react", owner: "facebook", repo: "react" },
  { label: "vercel/next.js", owner: "vercel", repo: "next.js" },
  { label: "microsoft/vscode", owner: "microsoft", repo: "vscode" },
];

export default function HomePage() {
  const navigate = useNavigate();
  const { isAuthenticated, loginWithGithub } = useAuth();
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [authError, setAuthError] = useState("");
  const [connecting, setConnecting] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseGithubInput(input);
    if (!parsed) {
      setError("Enter a valid public GitHub repository (e.g. facebook/react or https://github.com/vercel/next.js).");
      return;
    }
    setError("");
    navigate(targetToAppPath(parsed));
  };

  const handleConnect = async () => {
    setConnecting(true);
    setAuthError("");
    try {
      await loginWithGithub();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "GitHub sign-in could not be completed.");
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-10 py-6 sm:py-12">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-[#F1DFBD] bg-gradient-to-br from-white via-[#FFFDF8] to-[#FFF1D5] p-7 shadow-lg shadow-[#C2410C]/[0.06] sm:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-gradient-to-br from-[#C2410C]/12 via-[#F97316]/10 to-[#F2B600]/12 blur-3xl"
        />
        <div className="relative grid items-center gap-6 xl:grid-cols-[minmax(0,1fr)_160px]">
        <div className="min-w-0">
          <LogoWordmark size="lg" />
          <h1 className="mt-6 max-w-3xl text-3xl font-bold tracking-tight text-[#21180F] sm:text-5xl sm:leading-[1.12]">
            Understand repositories.{" "}
            <span className="bg-gradient-to-r from-[#C2410C] via-[#F97316] to-[#F2B600] bg-clip-text text-transparent">
              Discover opportunities.
            </span>{" "}
            Contribute better.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-[#6E6254]">
            Explore any public GitHub repository’s Architecture and Context instantly without signing in—or connect GitHub for personalized Issues and Profile matching.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-3 sm:flex-row">
            <label className="relative flex-1">
              <span className="sr-only">GitHub repository URL or owner/repository</span>
              <Search className="pointer-events-none absolute left-4 top-3.5 h-4 w-4 text-[#6E6254]" />
              <input
                type="text"
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  if (error) setError("");
                }}
                placeholder="owner/repository or https://github.com/owner/repository"
                aria-label="GitHub repository URL or owner/repository"
                className="w-full rounded-xl border border-[#F1DFBD] bg-[#FFF9ED] py-3 pl-11 pr-4 text-sm text-[#21180F] outline-none transition placeholder:text-[#6E6254]/70 focus:border-[#C2410C] focus:bg-white focus:ring-4 focus:ring-[#C2410C]/10"
              />
            </label>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#C2410C] to-[#F2B600] px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-[#C2410C]/20 transition hover:-translate-y-0.5 hover:shadow-md hover:shadow-[#C2410C]/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C2410C]/40"
            >
              <span>Open Architecture</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {error && (
            <p role="alert" className="mt-2.5 text-xs font-medium text-rose-600">
              {error}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#6E6254]">Try an example:</span>
            {EXAMPLES.map((example) => (
              <Link
                key={example.label}
                to={`/${example.owner}/${example.repo}`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#F1DFBD] bg-[#FFF9ED] px-3 py-1.5 text-xs font-medium text-[#21180F] transition hover:border-[#C2410C]/40 hover:bg-white hover:text-[#C2410C]"
              >
                <GitBranch className="h-3 w-3 text-[#C2410C]" />
                <code>{example.label}</code>
              </Link>
            ))}
            <Link
              to="/context"
              className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-[#F1DFBD] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#21180F] transition hover:border-[#C2410C]/40 hover:text-[#C2410C]"
            >
              <FileCode2 className="h-3.5 w-3.5 text-[#F2B600]" />
              <span>Lookup issue context</span>
            </Link>
          </div>
        </div>
          <img
            src="/brand/gitcollab-mascot.png"
            alt="GitCollab cat mascot"
            className="hidden w-40 object-contain drop-shadow-sm xl:block"
          />
        </div>
      </section>

      {/* Core experiences */}
      <section className="grid gap-4 md:grid-cols-3">
        <article className="rounded-2xl border border-[#F1DFBD] bg-white p-6 shadow-sm shadow-[#21180F]/[0.02] transition hover:border-[#C2410C]/30">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#C2410C]/10 text-[#C2410C]">
            <Network className="h-5 w-5" />
          </span>
          <h2 className="mt-4 text-base font-semibold text-[#21180F]">Architecture</h2>
          <p className="mt-1.5 text-xs leading-5 text-[#6E6254]">
            Explore commit-pinned module diagrams, entry points, and verified import relationships for any branch.
          </p>
        </article>

        <article className="rounded-2xl border border-[#F1DFBD] bg-white p-6 shadow-sm shadow-[#21180F]/[0.02] transition hover:border-[#F2B600]/30">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#F2B600]/10 text-[#F2B600]">
            <FileCode2 className="h-5 w-5" />
          </span>
          <h2 className="mt-4 text-base font-semibold text-[#21180F]">Context</h2>
          <p className="mt-1.5 text-xs leading-5 text-[#6E6254]">
            Open any public GitHub issue to inspect relevant modules, starting-point files, and clean text exports.
          </p>
          <Link to="/context" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#C2410C] hover:underline">
            Open Context <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </article>

        <article className="rounded-2xl border border-[#F1DFBD] bg-white p-6 shadow-sm shadow-[#21180F]/[0.02] transition hover:border-[#D97706]/30">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#D97706]/10 text-[#D97706]">
            <ListChecks className="h-5 w-5" />
          </span>
          <h2 className="mt-4 text-base font-semibold text-[#21180F]">Issues &amp; Profile</h2>
          <p className="mt-1.5 text-xs leading-5 text-[#6E6254]">
            Connect GitHub to generate your editable Profile and find Issues matched to your technologies and interests.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Link to="/issues" className="inline-flex items-center gap-1 text-xs font-semibold text-[#C2410C] hover:underline">
              Browse Issues <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={connecting}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#21180F] hover:text-[#C2410C]"
              >
                <Code2 className="h-3.5 w-3.5" />
                Continue with GitHub
              </button>
            )}
          </div>
          {authError && <p role="alert" className="mt-3 text-xs text-rose-700">{authError}</p>}
        </article>
      </section>
    </div>
  );
}
