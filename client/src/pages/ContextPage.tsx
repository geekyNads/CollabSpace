import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FileCode2, Search } from "lucide-react";
import { parseGithubInput, targetToAppPath } from "../lib/repoRoute";

export default function ContextPage() {
  const navigate = useNavigate();
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseGithubInput(input);
    if (!parsed) {
      setError("Enter owner/repository#number, a GitHub issue URL, or owner/repository.");
      return;
    }
    setError("");
    navigate(targetToAppPath(parsed));
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 py-8">
      <section className="rounded-2xl border border-[#F1DFBD] bg-white p-6 shadow-sm shadow-[#21180F]/[0.03] sm:p-8">
        <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#C2410C]/10 text-[#C2410C]">
          <FileCode2 className="h-5 w-5" />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-[#21180F]">Context</h1>
        <p className="mt-2 text-sm leading-6 text-[#6E6254]">
          Inspect code relationships, relevant files, and suggested starting points for any public GitHub issue or repository—no sign-in required.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-3 sm:flex-row">
          <label className="relative flex-1">
            <span className="sr-only">GitHub issue URL or owner/repository#number</span>
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[#6E6254]" />
            <input
              type="text"
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                if (error) setError("");
              }}
              placeholder="owner/repository#42 or https://github.com/owner/repo/issues/42"
              className="w-full rounded-xl border border-[#F1DFBD] bg-[#FFF9ED] py-3 pl-10 pr-4 text-sm text-[#21180F] outline-none transition placeholder:text-[#6E6254]/70 focus:border-[#C2410C] focus:bg-white focus:ring-4 focus:ring-[#C2410C]/10"
            />
          </label>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#C2410C] to-[#F2B600] px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-[#C2410C]/20 transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <span>Open Context</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {error && (
          <p role="alert" className="mt-2.5 text-xs font-medium text-rose-600">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
