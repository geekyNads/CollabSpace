import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowDownRight, ArrowRight, Braces, Check, Code2, FileCode2,
  FolderTree, GitBranch, ListChecks, Network, Search, Sparkles,
  UserRound,
} from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { parseGithubInput, targetToAppPath } from "../lib/repoRoute";

const EXAMPLES = [
  { label: "facebook/react", owner: "facebook", repo: "react" },
  { label: "vercel/next.js", owner: "vercel", repo: "next.js" },
  { label: "microsoft/vscode", owner: "microsoft", repo: "vscode" },
];

const features = [
  { title: "Architecture", copy: "See repository structure, entry points, and how modules connect.", icon: Network, to: "/architecture", chip: "OPEN REPOSITORIES", tone: "peach" },
  { title: "Context", copy: "Explore public issues alongside relevant modules and starting points.", icon: FileCode2, to: "/context", chip: "FOLLOW THE CODE", tone: "lavender" },
  { title: "Issues", copy: "Browse contribution opportunities through GitHub issues.", icon: ListChecks, to: "/issues", chip: "FIND A START", tone: "pink" },
  { title: "Profile", copy: "Review your technologies and contribution preferences.", icon: UserRound, to: "/profile", chip: "YOUR DEV JOURNEY", tone: "orange" },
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
      setError("Enter a public GitHub repository, such as facebook/react.");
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
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : "GitHub sign-in could not be completed.");
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="gc-universe mx-auto max-w-[1240px] pb-12 pt-3 sm:pt-7">
      <section className="gc-hero gc-window relative overflow-hidden" aria-labelledby="hero-title">
        <div className="gc-window-bar" aria-hidden="true"><i /><i /><i /><span>GITCOLLAB.EXE — REPOSITORY EXPLORER</span><span className="gc-window-branch">● ● ●</span></div>
        <div className="gc-hero-grid">
          <div className="relative z-10 max-w-[650px]">
            <div className="gc-eyebrow"><Sparkles size={14} /> GITHUB-NATIVE DEVELOPER INTELLIGENCE</div>
            <h1 id="hero-title" className="gc-display mt-6">THE INTELLIGENCE<br />BEHIND THE <span>CODE.</span></h1>
            <p className="gc-lead mt-5">Explore repositories, understand codebases, discover contribution opportunities and build together on open source.</p>
            <form id="repository-search" onSubmit={handleSubmit} className="gc-repo-search mt-7">
              <label className="relative block min-w-0 flex-1">
                <span className="sr-only">GitHub repository URL or owner/repository</span>
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68718b]" />
                <input value={input} onChange={(event) => { setInput(event.target.value); if (error) setError(""); }} placeholder="owner/repository or GitHub URL" aria-label="GitHub repository URL or owner/repository" />
              </label>
              <button className="gc-button gc-button-orange" type="submit">Explore repository <ArrowRight size={17} /></button>
            </form>
            {error && <p className="mt-2 text-sm font-semibold text-rose-700" role="alert">{error}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs font-semibold text-[#68718b]">TRY A PUBLIC REPO</span>
              {EXAMPLES.map((example) => <Link key={example.label} to={`/${example.owner}/${example.repo}`} className="gc-repo-chip"><GitBranch size={13} />{example.label}</Link>)}
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <Link to="/context" className="gc-text-link">Look up issue context <ArrowRight size={15} /></Link>
              {!isAuthenticated && <button onClick={() => void handleConnect()} disabled={connecting} className="gc-text-link" type="button"><Code2 size={15} />{connecting ? "Connecting…" : "Sign in with GitHub"}</button>}
            </div>
            {authError && <p role="alert" className="mt-3 text-sm text-rose-700">{authError}</p>}
          </div>

          <div className="gc-hero-art" aria-label="Illustrative GitCollab pixel workspace" role="img">
            <div className="gc-orbit gc-orbit-one" /><div className="gc-orbit gc-orbit-two" />
            <span className="gc-star gc-star-a">✦</span><span className="gc-star gc-star-b">✧</span><span className="gc-star gc-star-c">✦</span>
            <div className="gc-pixel-planet"><span /></div>
            <div className="gc-art-window gc-art-tree"><div className="gc-art-title"><i /><i /><i /><b>repo-tree</b></div><p>▾ src</p><p className="gc-tree-indent">▸ components</p><p className="gc-tree-indent">▸ routes</p><p>▸ tests</p><p>▸ package.json</p></div>
            <div className="gc-art-window gc-art-terminal"><div className="gc-art-title"><i /><i /><i /><b>context.log</b></div><code><em>01</em> import repository</code><code><em>02</em> map connections<span className="gc-cursor">_</span></code></div>
            <div className="gc-mascot-frame"><img src="/brand/gitcollab-mascot.png" alt="GitCollab’s curious white cat mascot" /></div>
            <div className="gc-art-label"><span>NOW EXPLORING</span><b>open source galaxy</b><ArrowDownRight size={17} /></div>
            <div className="gc-small-planet" />
          </div>
        </div>
        <div className="gc-hero-foot"><span><i /> PUBLIC REPOSITORIES READY TO EXPLORE</span><span>UNDERSTAND. DISCOVER. CONTRIBUTE.</span></div>
      </section>

      <section className="gc-section gc-feature-section" aria-labelledby="features-title">
        <div className="gc-section-heading"><div><p className="gc-kicker">YOUR OPEN SOURCE TOOLKIT</p><h2 id="features-title" className="gc-heading">A clearer path through the code.</h2></div><p>Four ways to get oriented, find your next step, and contribute with context.</p></div>
        <div className="gc-feature-grid">
          {features.map(({ title, copy, icon: Icon, to, chip, tone }, index) => <Link key={title} to={to} className={`gc-feature-card gc-tone-${tone}`}>
            <div className="gc-feature-top"><span className="gc-feature-icon"><Icon size={23} strokeWidth={2.25} /></span><span className="gc-feature-number">0{index + 1}</span></div>
            <div className="gc-feature-art" aria-hidden="true">{title === "Architecture" ? <div className="gc-file-stack"><i /><i /><i /><b><FolderTree size={22} /></b></div> : title === "Context" ? <div className="gc-code-bubble"><Braces size={33} /><span /><span /><span /></div> : title === "Issues" ? <div className="gc-checklist-art"><i><Check size={12} /></i><span /><i><Check size={12} /></i><span /><i /><span /></div> : <div className="gc-profile-art"><UserRound size={27} /><i /><i /><b>+</b></div>}</div>
            <p className="gc-card-kicker">{chip}</p><h3>{title}</h3><p className="gc-card-copy">{copy}</p><span className="gc-card-link">Explore <ArrowRight size={15} /></span>
          </Link>)}
        </div>
      </section>

    </div>
  );
}
