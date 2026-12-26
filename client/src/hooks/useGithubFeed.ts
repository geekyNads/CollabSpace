import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";

type Page<T> = { items: T[]; page: number; limit: number; total: number };

export function useGithubFeed<T>(
  key: string,
  workspaceId: string,
  filters: Record<string, string>,
  input: string,
  load: (page: number, search: string) => Promise<Page<T>>,
) {
  const [search, setSearch] = useState(input);
  useEffect(() => {
    if (input === search) return;
    const timer = setTimeout(() => setSearch(input), 300);
    return () => clearTimeout(timer);
  }, [input, search]);

  const query = useInfiniteQuery({
    queryKey: [key, workspaceId, filters, search],
    enabled: Boolean(workspaceId),
    initialPageParam: 1,
    queryFn: ({ pageParam }) => load(pageParam, search),
    getNextPageParam: ({ page, limit, total, items }) =>
      items.length && page * limit < total ? page + 1 : undefined,
    select: ({ pages }) => ({ items: pages.flatMap((page) => page.items) }),
  });

  return {
    ...query,
    filtering: input !== search,
    // Keep previously loaded results visible when only the next page failed.
    isError: query.isError && !query.data,
  };
}
