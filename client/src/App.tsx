import { Routes, Route, Navigate, useParams } from "react-router-dom";
import AppLayout from "./components/layout/AppLayout";
import HomePage from "./pages/HomePage";
import ArchitecturePage from "./pages/ArchitecturePage";
import RepoAtlasPage from "./pages/RepoAtlasPage";
import PublicIssueContextPage from "./pages/PublicIssueContextPage";
import ContextPage from "./pages/ContextPage";
import IssuesPage from "./pages/IssuesPage";
import ProfilePage from "./pages/ProfilePage";
import { isReservedAppSegment, isValidGithubSegment } from "./lib/repoRoute";

function PublicRepoRoute() {
  const { owner, repo } = useParams();
  if (isReservedAppSegment(owner) || !isValidGithubSegment(owner) || !isValidGithubSegment(repo)) {
    return <Navigate to="/" replace />;
  }
  return <RepoAtlasPage />;
}

function PublicIssueRoute() {
  const { owner, repo, number } = useParams();
  const issueNum = Number(number);
  if (
    isReservedAppSegment(owner) ||
    !isValidGithubSegment(owner) ||
    !isValidGithubSegment(repo) ||
    !Number.isSafeInteger(issueNum) ||
    issueNum < 1
  ) {
    return <Navigate to="/" replace />;
  }
  return <PublicIssueContextPage />;
}

const App = () => {
  return (
    <div className="min-h-screen">
      <Routes>
        <Route element={<AppLayout />}>
          {/* Public GitCollab routes — no login, OAuth, or workspace required */}
          <Route path="/" element={<HomePage />} />
          <Route path="/architecture" element={<ArchitecturePage />} />
          <Route path="/context" element={<ContextPage />} />
          <Route path="/repositories/public/:owner/:name/architecture" element={<RepoAtlasPage />} />
          <Route path="/:owner/:repo" element={<PublicRepoRoute />} />
          <Route path="/:owner/:repo/tree/:branch" element={<PublicRepoRoute />} />
          <Route path="/:owner/:repo/issues/:number" element={<PublicIssueRoute />} />

          {/* Personalized OAuth-gated experiences */}
          <Route path="/issues" element={<IssuesPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/connect/github" element={<Navigate to="/" replace />} />
          <Route path="/auth/callback" element={<Navigate to="/" replace />} />

          {/* Compatibility redirects */}
          <Route path="/tasks" element={<Navigate to="/issues" replace />} />
          <Route path="/tasks/*" element={<Navigate to="/issues" replace />} />
          <Route path="/repositories" element={<Navigate to="/" replace />} />
          <Route path="/repositories/:repositoryId" element={<Navigate to="/" replace />} />
          <Route path="/repositories/:repositoryId/architecture" element={<Navigate to="/" replace />} />
          <Route path="/codebase" element={<Navigate to="/" replace />} />
          <Route path="/pull-requests" element={<Navigate to="/" replace />} />
          <Route path="/contributors" element={<Navigate to="/" replace />} />
          <Route path="/contributors/*" element={<Navigate to="/" replace />} />
          <Route path="/activity" element={<Navigate to="/" replace />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/signup" element={<Navigate to="/" replace />} />
          <Route path="/onboarding" element={<Navigate to="/" replace />} />
          <Route path="/workspaces" element={<Navigate to="/" replace />} />
          <Route path="/projects" element={<Navigate to="/" replace />} />
          <Route path="/execution" element={<Navigate to="/" replace />} />
          <Route path="/delivery-health" element={<Navigate to="/" replace />} />
          <Route path="/insights" element={<Navigate to="/" replace />} />
        </Route>

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
};

export default App;
