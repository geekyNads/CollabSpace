import { useState } from "react";
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  MessageSquare,
  Sparkles,
  Tag,
  CheckCircle2,
  FolderGit2,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Flame,
  Award,
  BookOpen,
} from "lucide-react";
import type { DiscoveryIssue } from "../../api/githubDiscovery";
import type { PlanMatch } from "../../lib/projectPlan";

interface IssueCardProps {
  issue: DiscoveryIssue;
  planMatch?: PlanMatch;
  onSelect: (issue: DiscoveryIssue) => void;
  onToggleSave: (issue: DiscoveryIssue) => void;
  onHide?: (issue: DiscoveryIssue) => void;
  isSaving?: boolean;
}

export function IssueCard({
  issue,
  planMatch,
  onSelect,
  onToggleSave,
  onHide,
  isSaving = false,
}: IssueCardProps) {
  const [showFullWhy, setShowFullWhy] = useState(false);

  const getDifficultyBadge = (difficulty: DiscoveryIssue["estimatedDifficulty"]) => {
    switch (difficulty) {
      case "BEGINNER":
        return "bg-emerald-50 text-emerald-700 border-emerald-200/80";
      case "INTERMEDIATE":
        return "bg-amber-50 text-amber-700 border-amber-200/80";
      case "ADVANCED":
        return "bg-rose-50 text-rose-700 border-rose-200/80";
      default:
        return "bg-slate-50 text-slate-700 border-slate-200";
    }
  };

  const getCategoryBadge = (category: DiscoveryIssue["recommendationCategory"]) => {
    switch (category) {
      case "BEST_MATCH":
        return { label: "Best Match", color: "bg-orange-700 text-white", icon: Award };
      case "GOOD_FIRST_ISSUE":
        return { label: "Good First Issue", color: "bg-emerald-700 text-white", icon: CheckCircle2 };
      case "BEGINNER_FRIENDLY":
        return { label: "Beginner Friendly", color: "bg-teal-700 text-white", icon: Sparkles };
      case "STRETCH_GOAL":
        return { label: "Stretch Goal", color: "bg-indigo-600 text-white", icon: Flame };
      case "LEARN_NEW":
        return { label: "Learn Something New", color: "bg-amber-700 text-white", icon: BookOpen };
      default:
        return { label: "Recommended", color: "bg-slate-700 text-white", icon: Sparkles };
    }
  };

  const getRelationshipBadge = (relationship: DiscoveryIssue["repositoryRelationship"]) => {
    switch (relationship) {
      case "OWNED_BY_YOU":
        return { label: "Your Repository", className: "bg-amber-100 text-amber-800 border-amber-200" };
      case "COLLABSPACE_MEMBER":
        return { label: "You Contribute Here", className: "bg-orange-100 text-orange-800 border-orange-200" };
      case "CONTRIBUTED_PREVIOUSLY":
        return { label: "Prior Contributor", className: "bg-blue-100 text-blue-800 border-blue-200" };
      default:
        return null;
    }
  };

  const category = getCategoryBadge(issue.recommendationCategory);
  const CategoryIcon = category.icon;
  const relationshipBadge = getRelationshipBadge(issue.repositoryRelationship);

  const formattedDate = new Date(issue.updated_at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

  return (
    <article className="group relative rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm transition-all duration-200 hover:border-orange-300 hover:shadow-md">
      {/* Header bar: Repository info & Category/Match badges */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
            <FolderGit2 size={13} className="text-slate-400" />
            {issue.repository_full_name}
          </span>

          {relationshipBadge && (
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${relationshipBadge.className}`}
            >
              {relationshipBadge.label}
            </span>
          )}

          {issue.programs.map((program) => (
            <span key={program} title={`Tagged with the "${program}" label`} className="rounded-full border border-violet-200 bg-violet-100 px-2 py-0.5 text-[10px] font-bold tracking-wide text-violet-900">
              {program === "gsoc" ? "GSoC" : "SWoC"}
            </span>
          ))}

          {issue.language && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
              {issue.language}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Match Score */}
          <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-bold text-orange-800 border border-orange-200/60">
            <Sparkles size={11} className="text-orange-800" />
            {issue.matchScore}% Match
          </span>

          {/* Category Pill */}
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${category.color}`}
          >
            <CategoryIcon size={11} />
            {category.label}
          </span>
        </div>
      </div>

      {/* Title & Issue Number */}
      <div className="mt-3">
        <h3 className="text-base font-semibold text-slate-900 group-hover:text-orange-900 transition-colors">
          <button
            onClick={() => onSelect(issue)}
            className="text-left hover:underline focus:outline-none focus:ring-2 focus:ring-orange-500 rounded"
          >
            <span className="text-slate-400 font-mono mr-1.5 font-normal">#{issue.number}</span>
            {issue.title}
          </button>
        </h3>
      </div>

      {/* "Why This Matches You" Grounded Explainability Box */}
      <div className="mt-3.5 rounded-xl border border-orange-100/90 bg-orange-50/50 p-3 text-xs text-slate-700">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-orange-900">
            <Sparkles size={13} className="text-orange-800 shrink-0" />
            <span>Why this matches you</span>
          </div>

          <button
            onClick={() => setShowFullWhy((prev) => !prev)}
            className="text-[11px] font-medium text-orange-800 hover:text-orange-950 flex items-center gap-0.5"
            aria-label={showFullWhy ? "Collapse match reason" : "Expand match reason"}
          >
            {showFullWhy ? "Less" : "Details"}
            {showFullWhy ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>

        <p className="mt-1 leading-relaxed text-slate-600">
          {issue.whyItMatches}
        </p>

        {showFullWhy && (
          <div className="mt-2.5 pt-2.5 border-t border-orange-100 space-y-1.5 text-[11px]">
            {issue.learningValue && (
              <p>
                <strong className="text-orange-900">Learning Value:</strong> {issue.learningValue}
              </p>
            )}
            {issue.blockers && issue.blockers.length > 0 && (
              <p className="text-amber-800">
                <strong>Attention:</strong> {issue.blockers.join("; ")}
              </p>
            )}
          </div>
        )}
      </div>

      {planMatch && (
        <div className="mt-2.5 rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs text-slate-700">
          <p className="font-semibold text-violet-900">{planMatch.score}% project plan match</p>
          <p className="mt-1 leading-relaxed text-slate-600">
            {planMatch.reasons.length ? `${planMatch.reasons.join(". ")}.` : "Nothing in this issue matches your plan."}
          </p>
        </div>
      )}

      {/* Metadata Badges: Difficulty, Technologies, Labels, Assignment */}
      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        {/* Difficulty Pill */}
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getDifficultyBadge(
            issue.estimatedDifficulty
          )}`}
        >
          {issue.estimatedDifficulty.charAt(0) + issue.estimatedDifficulty.slice(1).toLowerCase()}
        </span>

        {/* Assignment Status */}
        {issue.isUnassigned ? (
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Unassigned
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            Assigned
          </span>
        )}

        {/* Technologies Pills */}
        {issue.technologiesInvolved.map((tech) => (
          <span
            key={tech}
            className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
          >
            {tech}
          </span>
        ))}

        {/* GitHub Labels */}
        {issue.labels.slice(0, 3).map((label) => (
          <span
            key={label.name}
            className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-600"
          >
            <Tag size={10} className="text-slate-400" />
            {label.name}
          </span>
        ))}
        {issue.labels.length > 3 && (
          <span className="text-[10px] text-slate-400 self-center">
            +{issue.labels.length - 3} more
          </span>
        )}
      </div>

      {/* Card Footer: Comments, Update date & Actions */}
      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 hover:text-slate-700">
            <MessageSquare size={13} />
            {issue.comments}
          </span>
          <span>Updated {formattedDate}</span>
        </div>

        <div className="flex items-center gap-2">
          {/* Not Relevant / Hide */}
          {onHide && (
            <button
              onClick={() => onHide(issue)}
              title="Not interested in this issue"
              className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
            >
              Hide
            </button>
          )}

          {/* Bookmark / Save */}
          <button
            onClick={() => onToggleSave(issue)}
            disabled={isSaving}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors ${
              issue.isSaved
                ? "bg-orange-100 text-orange-800 hover:bg-orange-200"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
            }`}
            title={issue.isSaved ? "Remove from saved" : "Save issue"}
          >
            {issue.isSaved ? <BookmarkCheck size={14} className="text-orange-800" /> : <Bookmark size={14} />}
            <span>{issue.isSaved ? "Saved" : "Save"}</span>
          </button>

          {/* Contribution Prep / Detail */}
          <button
            onClick={() => onSelect(issue)}
            className="inline-flex items-center gap-1 rounded-lg bg-orange-700 px-3 py-1 font-semibold text-white hover:bg-orange-800 active:scale-95 transition-all shadow-xs"
          >
            <SlidersHorizontal size={13} />
            <span>Prepare</span>
          </button>

          {/* GitHub Link */}
          <a
            href={issue.html_url}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
            title="Open on GitHub"
            aria-label={`Open issue #${issue.number} on GitHub`}
          >
            <ExternalLink size={14} />
          </a>
        </div>
      </div>
    </article>
  );
}
