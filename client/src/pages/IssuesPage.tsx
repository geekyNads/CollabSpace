import { Suspense, lazy } from "react";
import GithubOAuthGate from "../components/auth/GithubOAuthGate";
import { Bookmark, Loader2, SlidersHorizontal, Sparkles } from "lucide-react";
import { PixelPage } from "../components/layout/PixelPage";

const GithubTasksPage = lazy(() => import("./GithubTasksPage"));

const HIGHLIGHTS = [
  { icon: Sparkles, title: "See why an issue fits", detail: "Recommendations explain how each issue relates to your skills and learning goals." },
  { icon: SlidersHorizontal, title: "Narrow the list", detail: "Filter by language, label, difficulty, and whether an issue is already assigned." },
  { icon: Bookmark, title: "Keep a shortlist", detail: "Save promising issues and come back to them later." },
];

export default function IssuesPage() {
  return (
    <PixelPage
      className="gc-issues-page"
      eyebrow="OPPORTUNITY STATION"
      title="Find your next contribution."
      description="Discover potential open-source contribution opportunities through GitHub issues. Search, filter, save issues, and manage workspace tasks using the connected GitHub features."
    >
      <GithubOAuthGate
        title="Connect GitHub to discover issues"
        description="Sign in to search open-source issues and get recommendations based on your contributor profile."
        highlights={HIGHLIGHTS}
      >
        <Suspense
          fallback={
            <div className="gc-product-loading" role="status" aria-live="polite">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#9652D6]" />
              <p className="mt-2">Loading issue discovery…</p>
            </div>
          }
        >
          <GithubTasksPage />
        </Suspense>
      </GithubOAuthGate>
    </PixelPage>
  );
}
