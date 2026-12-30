import { useState, type FormEvent } from "react";
import { EMPTY_PLAN, isPlanEmpty, parseList, type ProjectPlan } from "../../lib/projectPlan";
import { button, field, secondaryButton } from "./githubPageStyles";

interface ProjectPlanPanelProps {
  plan: ProjectPlan;
  sort?: string;
  onChange: (plan: ProjectPlan) => void;
}

const labelStyle = "block text-xs font-semibold text-slate-600";

export function ProjectPlanPanel({ plan, sort, onChange }: ProjectPlanPanelProps) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const empty = isPlanEmpty(plan);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next: ProjectPlan = {
      enabled: true,
      goals: String(data.get("goals")).trim(),
      technologies: parseList(String(data.get("technologies"))),
      difficulty: String(data.get("difficulty")) as ProjectPlan["difficulty"],
      labels: parseList(String(data.get("labels"))),
    };
    if (isPlanEmpty(next)) {
      setError("Fill in at least one field.");
      return;
    }
    setError("");
    onChange(next);
    setEditing(false);
  };

  const status = empty
    ? "Add your project's goals and needs to see which issues fit it."
    : !plan.enabled
      ? "Your plan is saved but not used."
      : sort && sort !== "best-match"
        ? "Plan matches are shown on each issue. Sort by Best Match to put the closest first."
        : "The issues on each page are ordered by how well they fit your plan.";

  return (
    <section aria-labelledby="project-plan" className="gc-issue-filters">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 id="project-plan" className="text-sm font-bold text-slate-900">Project plan</h2>
          <p className="mt-1 text-xs leading-5 text-slate-600">{status}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {!empty && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-[#9652D6]" checked={plan.enabled} onChange={(event) => onChange({ ...plan, enabled: event.target.checked })} />
              Match issues to my plan
            </label>
          )}
          <button type="button" className={secondaryButton} aria-expanded={editing} aria-controls="project-plan-form" onClick={() => { setError(""); setEditing((open) => !open); }}>
            {editing ? "Close" : empty ? "Add plan" : "Edit plan"}
          </button>
        </div>
      </div>

      {editing && (
        <form id="project-plan-form" onSubmit={submit} className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <label className={`${labelStyle} sm:col-span-2`}>
            Goals
            <textarea name="goals" defaultValue={plan.goals} maxLength={500} rows={2} placeholder="Faster search and accessible forms" className={`${field} mt-1.5 resize-y font-normal`} />
          </label>
          <label className={labelStyle}>
            Required technologies
            <input name="technologies" defaultValue={plan.technologies.join(", ")} maxLength={200} placeholder="React, PostgreSQL" className={`${field} mt-1.5 font-normal`} />
          </label>
          <label className={labelStyle}>
            Project labels
            <input name="labels" defaultValue={plan.labels.join(", ")} maxLength={200} placeholder="frontend, bug" className={`${field} mt-1.5 font-normal`} />
          </label>
          <label className={labelStyle}>
            Expected difficulty
            <select name="difficulty" defaultValue={plan.difficulty} className={`${field} mt-1.5 font-normal`}>
              <option value="">Any difficulty</option>
              <option value="BEGINNER">Beginner</option>
              <option value="INTERMEDIATE">Intermediate</option>
              <option value="ADVANCED">Advanced</option>
            </select>
          </label>
          <p className="self-end text-xs leading-5 text-slate-500">Separate technologies and labels with commas. Your plan is saved only in this browser.</p>
          {error && <p role="alert" className="text-xs font-semibold text-rose-700 sm:col-span-2">{error}</p>}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" className={button}>Save plan</button>
            {!empty && <button type="button" className={secondaryButton} onClick={() => { onChange(EMPTY_PLAN); setEditing(false); }}>Remove plan</button>}
          </div>
        </form>
      )}
    </section>
  );
}
