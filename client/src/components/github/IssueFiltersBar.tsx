import { useState } from "react";
import {
  Search,
  SlidersHorizontal,
  X,
  Sparkles,
  Compass,
  CheckCircle2,
  FolderGit2,
  GitPullRequest,
  UserCheck,
  Bookmark,
  ListTodo,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { DiscoveryTab, SearchIssuesParams } from "../../api/githubDiscovery";

interface IssueFiltersBarProps {
  currentTab: DiscoveryTab;
  onSelectTab: (tab: DiscoveryTab) => void;
  filters: SearchIssuesParams;
  onChangeFilters: (newFilters: Partial<SearchIssuesParams>) => void;
  onResetFilters: () => void;
  savedCount?: number;
}

const LANGUAGES = [
  "TypeScript", "JavaScript", "Python", "Go", "Rust",
  "Java", "C++", "C#", "React", "Node.js", "Docker",
];

const LABELS = [
  { value: "good first issue", label: "Good first issue" },
  { value: "help wanted", label: "Help wanted" },
  { value: "bug", label: "Bug" },
  { value: "documentation", label: "Documentation" },
  { value: "enhancement", label: "Enhancement" },
];

const PROGRAMS: Array<{ value: NonNullable<SearchIssuesParams["program"]>; label: string }> = [
  { value: "all", label: "All programs" },
  { value: "gsoc", label: "GSoC" },
  { value: "swoc", label: "SWoC" },
  { value: "untagged", label: "No program" },
];

const SORTS = [
  { value: "best-match", label: "Best Match" },
  { value: "updated", label: "Recently Updated" },
  { value: "recent", label: "Recently Created" },
  { value: "oldest", label: "Oldest Created" },
  { value: "comments", label: "Most Discussed" },
  { value: "reactions", label: "Most Reactions" },
  { value: "easiest", label: "Easiest First" },
  { value: "hardest", label: "Hardest First" },
  { value: "learning-value", label: "Highest Learning Value" },
];

export function IssueFiltersBar({
  currentTab,
  onSelectTab,
  filters,
  onChangeFilters,
  onResetFilters,
  savedCount,
}: IssueFiltersBarProps) {
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [searchInput, setSearchInput] = useState(filters.query || "");

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onChangeFilters({ query: searchInput, page: 1 });
  };

  const hasActiveFilters = Boolean(
    filters.query ||
      filters.language ||
      filters.label ||
      (filters.difficulty && filters.difficulty !== "ALL") ||
      (filters.assignment && filters.assignment !== "all") ||
      (filters.relationship && filters.relationship !== "all") ||
      (filters.program && filters.program !== "all") ||
      (filters.sort && filters.sort !== "best-match")
  );

  const tabs: Array<{ id: DiscoveryTab; label: string; icon: React.ComponentType<{ size?: number; className?: string }>; count?: number }> = [
    { id: "for-you", label: "For You", icon: Sparkles },
    { id: "explore", label: "Explore", icon: Compass },
    { id: "unassigned", label: "Unassigned", icon: CheckCircle2 },
    { id: "my-repositories", label: "My Repositories", icon: FolderGit2 },
    { id: "contributing", label: "Contributing", icon: GitPullRequest },
    { id: "assigned-to-me", label: "Assigned to Me", icon: UserCheck },
    { id: "saved", label: "Saved", icon: Bookmark, count: savedCount },
    { id: "workspace-tasks", label: "Workspace Tasks", icon: ListTodo },
  ];

  return (
    <div className="gc-issue-filters space-y-4">
      {/* Main Navigation Tabs */}
      <div className="flex overflow-x-auto border-b border-slate-200/80 pb-px scrollbar-none gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = currentTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => {
                onSelectTab(tab.id);
                onChangeFilters({ page: 1 });
              }}
              className={`group flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-all ${
                isActive
                  ? "border-orange-700 text-orange-800 font-bold"
                  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
              }`}
            >
              <Icon
                size={15}
                className={isActive ? "text-orange-800" : "text-slate-400 group-hover:text-slate-600"}
              />
              <span>{tab.label}</span>
              {typeof tab.count === "number" && tab.count > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                    isActive ? "bg-orange-100 text-orange-800" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Discovery Filters (only visible for discovery tabs) */}
      {currentTab !== "workspace-tasks" && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
          {/* Top row: Search, Language, Difficulty, Sort */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
            {/* Search Input */}
            <form onSubmit={handleSearchSubmit} className="relative sm:col-span-2 lg:col-span-3">
              <Search size={15} className="absolute left-3.5 top-3 text-slate-400" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onBlur={() => onChangeFilters({ query: searchInput, page: 1 })}
                placeholder="Search issues across GitHub by keyword, topic, label..."
                className="w-full rounded-xl border border-slate-200/90 bg-slate-50/50 pl-10 pr-4 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-orange-700 focus:bg-white focus:outline-none transition-all"
              />
            </form>

            {/* Language Dropdown */}
            <select
              value={filters.language || ""}
              onChange={(e) => onChangeFilters({ language: e.target.value, page: 1 })}
              className="rounded-xl border border-slate-200/90 bg-slate-50/50 px-3 py-2 text-xs text-slate-700 focus:border-orange-700 focus:bg-white focus:outline-none lg:col-span-2 cursor-pointer"
            >
              <option value="">All Languages</option>
              {LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>

            {/* Difficulty Dropdown */}
            <select
              value={filters.difficulty || "ALL"}
              onChange={(e) => onChangeFilters({ difficulty: e.target.value as NonNullable<SearchIssuesParams["difficulty"]>, page: 1 })}
              className="rounded-xl border border-slate-200/90 bg-slate-50/50 px-3 py-2 text-xs text-slate-700 focus:border-orange-700 focus:bg-white focus:outline-none lg:col-span-2 cursor-pointer"
            >
              <option value="ALL">All Difficulties</option>
              <option value="BEGINNER">Beginner Friendly</option>
              <option value="INTERMEDIATE">Intermediate</option>
              <option value="ADVANCED">Advanced</option>
            </select>

            {/* Program Dropdown */}
            <select
              aria-label="Program"
              value={filters.program || "all"}
              onChange={(e) => onChangeFilters({ program: e.target.value as NonNullable<SearchIssuesParams["program"]>, page: 1 })}
              className="rounded-xl border border-slate-200/90 bg-slate-50/50 px-3 py-2 text-xs text-slate-700 focus:border-orange-700 focus:bg-white focus:outline-none lg:col-span-2 cursor-pointer"
            >
              {PROGRAMS.map((program) => (
                <option key={program.value} value={program.value}>
                  {program.label}
                </option>
              ))}
            </select>

            {/* Sort Dropdown */}
            <select
              value={filters.sort || "best-match"}
              onChange={(e) => onChangeFilters({ sort: e.target.value as NonNullable<SearchIssuesParams["sort"]>, page: 1 })}
              className="rounded-xl border border-slate-200/90 bg-slate-50/50 px-3 py-2 text-xs text-slate-700 focus:border-orange-700 focus:bg-white focus:outline-none lg:col-span-2 cursor-pointer"
            >
              {SORTS.map((sort) => (
                <option key={sort.value} value={sort.value}>
                  {sort.label}
                </option>
              ))}
            </select>

            {/* More Filters Button */}
            <button
              type="button"
              onClick={() => setShowMoreFilters((prev) => !prev)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors lg:col-span-1 ${
                showMoreFilters
                  ? "border-orange-300 bg-orange-50 text-orange-800"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
              title="More filter options"
            >
              <SlidersHorizontal size={13} />
              {showMoreFilters ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          </div>

          {/* Expandable Advanced Filters */}
          {showMoreFilters && (
            <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              {/* Assignment Filter */}
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Assignment State
                </label>
                <select
                  value={filters.assignment || "all"}
                  onChange={(e) => onChangeFilters({ assignment: e.target.value as NonNullable<SearchIssuesParams["assignment"]>, page: 1 })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-700 bg-slate-50 focus:outline-none focus:border-orange-700"
                >
                  <option value="all">All Issues</option>
                  <option value="unassigned">Unassigned Only (Available)</option>
                  <option value="assigned-me">Assigned to Me</option>
                </select>
              </div>

              {/* Repository Relationship Filter */}
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Repository Relationship
                </label>
                <select
                  value={filters.relationship || "all"}
                  onChange={(e) => onChangeFilters({ relationship: e.target.value as NonNullable<SearchIssuesParams["relationship"]>, page: 1 })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-700 bg-slate-50 focus:outline-none focus:border-orange-700"
                >
                  <option value="all">All GitHub Repositories</option>
                  <option value="my-repos">My Repositories</option>
                  <option value="contributing">Repositories I Contribute To</option>
                  <option value="external">External Repositories</option>
                </select>
              </div>

              {/* Specific Label Filter */}
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Quick Issue Label
                </label>
                <select
                  value={filters.label || ""}
                  onChange={(e) => onChangeFilters({ label: e.target.value, page: 1 })}
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-700 bg-slate-50 focus:outline-none focus:border-orange-700"
                >
                  <option value="">Any Label</option>
                  {LABELS.map((label) => (
                    <option key={label.value} value={label.value}>
                      {label.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Active Filter Chips & Reset All */}
          {hasActiveFilters && (
            <div className="pt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span className="font-semibold text-slate-600 mr-1">Active:</span>

              {filters.query && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                  query: "{filters.query}"
                  <button onClick={() => { setSearchInput(""); onChangeFilters({ query: "", page: 1 }); }} className="hover:text-slate-900">
                    <X size={11} />
                  </button>
                </span>
              )}

              {filters.language && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                  {filters.language}
                  <button onClick={() => onChangeFilters({ language: "", page: 1 })} className="hover:text-slate-900">
                    <X size={11} />
                  </button>
                </span>
              )}

              {filters.difficulty && filters.difficulty !== "ALL" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                  {filters.difficulty.toLowerCase()}
                  <button onClick={() => onChangeFilters({ difficulty: "ALL", page: 1 })} className="hover:text-slate-900">
                    <X size={11} />
                  </button>
                </span>
              )}

              {filters.label && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                  label: {filters.label}
                  <button onClick={() => onChangeFilters({ label: "", page: 1 })} className="hover:text-slate-900">
                    <X size={11} />
                  </button>
                </span>
              )}

              {filters.program && filters.program !== "all" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                  program: {PROGRAMS.find((program) => program.value === filters.program)?.label}
                  <button aria-label="Clear program filter" onClick={() => onChangeFilters({ program: "all", page: 1 })} className="hover:text-slate-900">
                    <X size={11} />
                  </button>
                </span>
              )}

              {filters.assignment && filters.assignment !== "all" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                  {filters.assignment}
                  <button onClick={() => onChangeFilters({ assignment: "all", page: 1 })} className="hover:text-slate-900">
                    <X size={11} />
                  </button>
                </span>
              )}

              {filters.relationship && filters.relationship !== "all" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                  {filters.relationship}
                  <button onClick={() => onChangeFilters({ relationship: "all", page: 1 })} className="hover:text-slate-900">
                    <X size={11} />
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  onResetFilters();
                }}
                className="ml-auto text-[11px] font-semibold text-orange-800 hover:text-orange-800 hover:underline"
              >
                Reset filters
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
