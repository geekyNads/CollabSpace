import { Routes, Route, Navigate, useParams } from "react-router-dom";
import Shell from "./components/layout/Shell";
import HomePage from "./pages/HomePage";
import GithubRepositoriesPage from "./pages/GithubRepositoriesPage";
import GithubTasksPage from "./pages/GithubTasksPage";
import GithubTaskDetailPage from "./pages/GithubTaskDetailPage";
import GithubPullRequestsPage from "./pages/GithubPullRequestsPage";
import GithubContributorsPage from "./pages/GithubContributorsPage";
import GithubContributorProfilePage from "./pages/GithubContributorProfilePage";
import RepoAtlasPage from "./pages/RepoAtlasPage";
import GithubActivityPage from "./pages/GithubActivityPage";
import CodebaseGuidePage from "./pages/CodebaseGuidePage";
import LoginPage from "./pages/LoginPage";
import SignUpPage from "./pages/SignUpPage";
import OnboardingPage from "./pages/OnboardingPage";
import ProtectedRoute from "./components/auth/ProtectedRoute";
import GuestRoute from "./components/auth/GuestRoute";
import OnboardingRoute from "./components/auth/OnboardingRoute";

function RepositoryMapRedirect() {
  const { repositoryId } = useParams();
  return <Navigate to={repositoryId ? "/repositories/" + encodeURIComponent(repositoryId) + "/architecture" : "/repositories"} replace />;
}

const App = () => {
  return (
    <div className="h-screen">
      <Routes>
        {/* Guest routes: accessible only to unauthenticated users */}
        <Route
          path="/login"
          element={
            <GuestRoute>
              <LoginPage />
            </GuestRoute>
          }
        />
        <Route
          path="/signup"
          element={
            <GuestRoute>
              <SignUpPage />
            </GuestRoute>
          }
        />

        {/* Protected routes: requires valid authenticated session */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Shell>
                <HomePage />
              </Shell>
            </ProtectedRoute>
          }
        />
        <Route path="/repositories" element={<ProtectedRoute><Shell><GithubRepositoriesPage /></Shell></ProtectedRoute>} />
        <Route path="/codebase" element={<ProtectedRoute><Shell><CodebaseGuidePage /></Shell></ProtectedRoute>} />
        <Route path="/repositories/:repositoryId" element={<RepositoryMapRedirect />} />
        <Route path="/repositories/:repositoryId/architecture" element={<ProtectedRoute><Shell><RepoAtlasPage /></Shell></ProtectedRoute>} />
        <Route path="/repositories/public/:owner/:name/architecture" element={<ProtectedRoute><Shell><RepoAtlasPage /></Shell></ProtectedRoute>} />
        <Route path="/tasks" element={<ProtectedRoute><Shell><GithubTasksPage /></Shell></ProtectedRoute>} />
        <Route path="/tasks/:taskId" element={<ProtectedRoute><Shell><GithubTaskDetailPage /></Shell></ProtectedRoute>} />
        <Route path="/pull-requests" element={<ProtectedRoute><Shell><GithubPullRequestsPage /></Shell></ProtectedRoute>} />
        <Route path="/contributors" element={<ProtectedRoute><Shell><GithubContributorsPage /></Shell></ProtectedRoute>} />
        <Route path="/contributors/:contributorId" element={<ProtectedRoute><Shell><GithubContributorProfilePage /></Shell></ProtectedRoute>} />
        <Route path="/activity" element={<ProtectedRoute><Shell><GithubActivityPage /></Shell></ProtectedRoute>} />
        <Route path="/workspaces" element={<Navigate to="/repositories" replace />} />
        <Route path="/projects" element={<Navigate to="/repositories" replace />} />
        <Route path="/execution" element={<Navigate to="/tasks" replace />} />
        <Route path="/delivery-health" element={<Navigate to="/activity" replace />} />
        <Route path="/insights" element={<Navigate to="/activity" replace />} />

        {/* Onboarding: authenticated users without a workspace land here */}
        <Route
          path="/onboarding"
          element={
            <OnboardingRoute>
              <OnboardingPage />
            </OnboardingRoute>
          }
        />

        {/* Catch-all redirect */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
};

export default App;
