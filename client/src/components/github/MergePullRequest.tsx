import { useId, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { GitMerge } from "lucide-react";
import { mergeGithubPullRequest, type GithubPullRequest } from "../../api/githubPlatform";
import { button, field, secondaryButton } from "./githubPageStyles";

type Method = NonNullable<Parameters<typeof mergeGithubPullRequest>[2]>;

export default function MergePullRequest({
  workspaceId,
  pull,
  onMerged,
}: {
  workspaceId: string;
  pull: GithubPullRequest;
  onMerged: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [method, setMethod] = useState<Method>("squash");
  const client = useQueryClient();
  const merge = useMutation({
    mutationFn: () => mergeGithubPullRequest(workspaceId, pull.id, method),
    onSuccess: async () => {
      onMerged(`Pull request #${pull.number} merged on GitHub.`);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["github-pull-requests", workspaceId] }),
        client.invalidateQueries({ queryKey: ["github-overview", workspaceId] }),
      ]);
      dialog.current?.close();
    },
  });

  return (
    <>
      <button
        className={secondaryButton}
        disabled={merge.isPending}
        aria-haspopup="dialog"
        onClick={() => {
          merge.reset();
          setMethod("squash");
          dialog.current?.showModal();
        }}
      >
        <GitMerge size={14} /> Merge
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onCancel={(event) => {
          if (merge.isPending) event.preventDefault();
        }}
        className="m-auto w-[min(28rem,92vw)] rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50"
      >
        <h2 id={titleId} className="text-lg font-bold">
          Merge pull request #{pull.number}?
        </h2>
        <p className="mt-2 break-words text-sm">{pull.title}</p>
        <p className="mt-1 break-words text-xs text-slate-500">
          {pull.repositories.full_name} · {pull.head_branch} → {pull.base_branch}
        </p>
        <label className="my-5 block space-y-2 text-sm font-semibold">
          <span>Merge strategy</span>
          <select
            className={field}
            value={method}
            disabled={merge.isPending}
            onChange={(event) => setMethod(event.target.value as Method)}
          >
            <option value="squash">Squash and merge</option>
            <option value="merge">Create a merge commit</option>
            <option value="rebase">Rebase and merge</option>
          </select>
        </label>
        <p className="text-sm text-slate-600">GitHub will enforce repository permissions and branch rules.</p>
        {merge.isError && (
          <p role="alert" className="mt-3 text-sm text-rose-700">
            {merge.error.message}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button className={secondaryButton} disabled={merge.isPending} onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button className={button} disabled={merge.isPending} onClick={() => merge.mutate()}>
            {merge.isPending ? "Merging…" : "Confirm merge"}
          </button>
        </div>
      </dialog>
    </>
  );
}
