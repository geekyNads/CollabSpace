import { Suspense, lazy } from "react";
import GithubOAuthGate from "../components/auth/GithubOAuthGate";
import { Loader2 } from "lucide-react";
import { PixelPage } from "../components/layout/PixelPage";

const GithubTasksPage = lazy(() => import("./GithubTasksPage"));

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
        description="Sign in with GitHub OAuth to view personalized issue recommendations, saved issues, and your contribution profile."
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
