import { Suspense, lazy } from "react";
import GithubOAuthGate from "../components/auth/GithubOAuthGate";
import { Loader2 } from "lucide-react";

const GithubTasksPage = lazy(() => import("./GithubTasksPage"));

export default function IssuesPage() {
  return (
    <GithubOAuthGate
      title="Connect GitHub to discover Issues"
      description="Sign in with GitHub OAuth to view personalized issue recommendations matched to your skills, saved issues, and contribution profile."
    >
      <Suspense
        fallback={
          <div className="py-16 text-center text-sm text-slate-500">
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-violet-600" />
            <p className="mt-2">Loading Issues…</p>
          </div>
        }
      >
        <GithubTasksPage />
      </Suspense>
    </GithubOAuthGate>
  );
}
