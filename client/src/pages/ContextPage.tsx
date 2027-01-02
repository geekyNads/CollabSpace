import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, CircleDot, GitBranch, Search } from "lucide-react";
import { PixelPage, PixelWindow } from "../components/layout/PixelPage";
import { parseGithubInput, targetToAppPath } from "../lib/repoRoute";

const examples = ["facebook/react", "vercel/next.js", "microsoft/vscode#10121"];

export default function ContextPage() {
  const navigate = useNavigate();
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  const openContext = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = parseGithubInput(input);
    if (!target) {
      setError("Enter owner/repository, owner/repository#42, or a GitHub repository or issue URL.");
      return;
    }
    setError("");
    navigate(targetToAppPath(target));
  };

  return (
    <PixelPage
      className="gc-context-page"
      eyebrow="CODE OBSERVATORY"
      title="Understand code in its context."
      description="Inspect repository relationships, relevant files, and available starting points for public GitHub issues. Architecture and Context are open to explore without signing in."
    >
      <PixelWindow title="LOOK UP A REPOSITORY OR ISSUE" className="gc-context-search-window">
        <form onSubmit={openContext} className="gc-product-search">
          <label className="gc-product-input-wrap">
            <span className="sr-only">GitHub issue URL or owner/repository#number</span>
            <Search size={17} aria-hidden="true" />
            <input
              value={input}
              onChange={(event) => { setInput(event.target.value); if (error) setError(""); }}
              placeholder="owner/repository#42 or GitHub issue URL"
              autoComplete="url"
            />
          </label>
          <button type="submit" className="gc-button gc-button-orange">Open Context <ArrowRight size={16} /></button>
        </form>
        {error && <p className="gc-form-error" role="alert">{error}</p>}
        <p className="gc-input-help">Supported formats: <code>owner/repository#42</code>, <code>owner/repository</code>, or a public GitHub URL.</p>
        <div className="gc-architecture-examples">
          <span>TRY A REPOSITORY OR ISSUE</span>
          {examples.map((example) => {
            const target = parseGithubInput(example);
            if (!target) return null;
            const Icon = target.kind === "issue" ? CircleDot : GitBranch;
            return (
              <Link key={example} to={targetToAppPath(target)}>
                <Icon size={13} aria-hidden="true" />
                {example}
              </Link>
            );
          })}
        </div>
      </PixelWindow>

    </PixelPage>
  );
}
