import { Navigate } from "react-router-dom";
import GithubOAuthGate from "../components/auth/GithubOAuthGate";
import { useAuth } from "../hooks/useAuth";

export default function ConnectGithubPage() {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) return <Navigate to="/issues" replace />;

  return (
    <GithubOAuthGate
      title="Connect your GitHub account"
      description="GitCollab uses GitHub OAuth to personalize Issues and generate your editable developer Profile. Public Architecture and Context never require sign-in."
    >
      <Navigate to="/issues" replace />
    </GithubOAuthGate>
  );
}
