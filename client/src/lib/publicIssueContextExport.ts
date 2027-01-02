import type { PublicIssueContextResponse } from "../api/repoAtlas";

// Keep metadata on a single line and prevent Markdown punctuation from
// accidentally creating headings, links or emphasis in the export.
function inline(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/[\\*_{}\x5b\x5d<>\x60]/g, "\\$&");
}

function quote(value: string): string {
  return value.replace(/\r\n?/g, "\n").split("\n").map((line) => "> " + line).join("\n");
}

export function formatPublicIssueContextMarkdown({ repository, issue, architecture }: PublicIssueContextResponse): string {
  const lines = [
    "# " + inline(repository.fullName) + "#" + issue.number + ": " + inline(issue.title),
    "",
    "## GitHub issue (source information)",
    "GitHub URL: " + inline(issue.htmlUrl),
    "State: " + inline(issue.state),
    "Labels: " + (issue.labels.map((label) => inline(label.name)).join(", ") || "None"),
    "",
    "### Issue description (quoted GitHub content)",
    issue.body ? quote(issue.body) : "No description provided.",
    "",
    "## Repository-derived file candidates",
  ];

  if (!architecture.hasSnapshot) {
    lines.push("No Architecture snapshot available.");
  } else {
    lines.push(
      "Snapshot commit: " + (architecture.commitSha ? inline(architecture.commitSha) : "Not provided"),
      "These are heuristic matches from the snapshot, not verified fixes.",
      "",
    );
    if (architecture.suggestedModules.length === 0) {
      lines.push("No matching modules or files returned.");
    }
    for (const module of architecture.suggestedModules) {
      lines.push("### " + inline(module.label));
      if (module.matchedTerms.length) {
        lines.push("Matched terms: " + module.matchedTerms.map(inline).join(", "));
      }
      lines.push(...(module.relevantFiles.length ? module.relevantFiles.map((path) => "- " + inline(path)) : ["No files returned."]), "");
    }
    // The public API does not expose per-summary AI provenance. Do not
    // attribute these descriptions to repository source or assert AI authorship.
    lines.push(
      "## Snapshot summaries (may be AI-generated)",
      "These suggestions are supplied by the API and may be AI-enhanced. Verify them against the repository before making changes.",
    );
    if (architecture.overview) lines.push("", "### Overview", quote(architecture.overview));
    for (const module of architecture.suggestedModules) {
      if (module.description) lines.push("", "### " + inline(module.label), quote(module.description));
    }
    if (!architecture.overview && !architecture.suggestedModules.some((module) => module.description)) {
      lines.push("No summaries returned.");
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}
