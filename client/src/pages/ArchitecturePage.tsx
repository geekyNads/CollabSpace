import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, GitBranch, Search } from "lucide-react";
import { PixelPage, PixelWindow } from "../components/layout/PixelPage";
import { parseGithubInput, targetToAppPath } from "../lib/repoRoute";

const examples = [
  { name: "facebook/react", owner: "facebook", repo: "react" },
  { name: "vercel/next.js", owner: "vercel", repo: "next.js" },
  { name: "microsoft/vscode", owner: "microsoft", repo: "vscode" },
];

export default function ArchitecturePage() {
  const navigate = useNavigate();
  const [repository, setRepository] = useState("");
  const [error, setError] = useState("");

  const openRepository = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = parseGithubInput(repository);
    if (!target || target.kind !== "repo") {
      setError("Enter a repository as owner/repository or paste its GitHub URL.");
      return;
    }
    setError("");
    navigate(targetToAppPath(target));
  };

  return (
    <PixelPage
      className="gc-architecture-page"
      eyebrow="REPOSITORY EXPLORER"
      title="Understand the architecture."
      description="Explore repository structures and understand how different parts of a codebase fit together. Start with a public GitHub repository; no sign-in is required."
    >
      <PixelWindow title="OPEN A REPOSITORY" className="gc-architecture-search-window">
        <form onSubmit={openRepository} className="gc-product-search">
          <label className="gc-product-input-wrap">
            <span className="sr-only">GitHub repository URL or owner/repository</span>
            <Search size={17} aria-hidden="true" />
            <input
              value={repository}
              onChange={(event) => { setRepository(event.target.value); if (error) setError(""); }}
              placeholder="owner/repository or GitHub URL"
              autoComplete="url"
            />
          </label>
          <button type="submit" className="gc-button gc-button-orange">Explore Repository <ArrowRight size={16} /></button>
        </form>
        {error && <p className="gc-form-error" role="alert">{error}</p>}
        <div className="gc-architecture-examples">
          <span>TRY A PUBLIC REPOSITORY</span>
          {examples.map((example) => <Link key={example.name} to={`/${example.owner}/${example.repo}`}><GitBranch size={13} />{example.name}</Link>)}
        </div>
      </PixelWindow>

    </PixelPage>
  );
}
