import { secondaryButton } from "./githubPageStyles";

type Props = {
  query: {
    hasNextPage: boolean;
    isFetching: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => Promise<unknown>;
  };
  filtering: boolean;
};

export function LoadMore({ query, filtering }: Props) {
  if (filtering) return <p role="status">Updating results…</p>;
  if (!query.hasNextPage) return null;

  return (
    <div className="space-y-2 text-center">
      {query.isFetchNextPageError && (
        <p role="alert" className="text-sm text-rose-700">
          Couldn’t load more results.
        </p>
      )}
      <button className={secondaryButton} disabled={query.isFetching} onClick={() => void query.fetchNextPage()}>
        {query.isFetchingNextPage ? "Loading…" : query.isFetchNextPageError ? "Try again" : "Load more"}
      </button>
    </div>
  );
}
