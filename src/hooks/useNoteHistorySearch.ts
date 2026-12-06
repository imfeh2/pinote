import { useCallback, useEffect, useState } from "react";
import {
  type NoteHistorySearchResult,
  type NoteHistorySearchSnapshot,
  searchNoteHistory,
} from "@/lib/noteHistory";
import { openNoteWindow } from "@/lib/windowApi";

const HISTORY_SEARCH_DEBOUNCE_MS = 120;

export function useNoteHistorySearch({
  active,
  unknownErrorMessage,
}: {
  active: boolean;
  unknownErrorMessage: string;
}) {
  const [historyRequest, setHistoryRequest] = useState({ query: "" });
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState<NoteHistorySearchSnapshot>(
    {
      results: [],
      total: 0,
    },
  );
  const [historyOpeningPath, setHistoryOpeningPath] = useState<string | null>(
    null,
  );

  const setHistoryQuery = useCallback((query: string) => {
    setHistoryRequest({ query });
  }, []);

  const handleOpenHistoryItem = useCallback(
    async (item: NoteHistorySearchResult) => {
      const notePath = item.notePath.trim();
      if (!notePath) return;
      setHistoryOpeningPath(notePath);
      try {
        await openNoteWindow({
          notePath,
          visibility: "visible",
          focus: true,
        });
        setHistoryError(null);
        setHistoryRequest((current) => ({ ...current }));
      } catch {
        setHistoryError(unknownErrorMessage);
      } finally {
        setHistoryOpeningPath(null);
      }
    },
    [unknownErrorMessage],
  );

  const handleHistoryDeleted = useCallback((paths: string[]) => {
    const deleted = new Set(paths);
    setHistorySearch((current) => ({
      results: current.results.filter((item) => !deleted.has(item.notePath)),
      total: current.total - deleted.size,
    }));
    setHistoryRequest((current) => ({ ...current }));
  }, []);

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    setHistoryLoading(true);
    const timer = window.setTimeout(() => {
      searchNoteHistory(historyRequest.query)
        .then((snapshot) => {
          if (!mounted) return;
          setHistorySearch(snapshot);
          setHistoryError(null);
        })
        .catch(() => {
          if (!mounted) return;
          setHistoryError(unknownErrorMessage);
        })
        .finally(() => {
          if (!mounted) return;
          setHistoryLoading(false);
        });
    }, HISTORY_SEARCH_DEBOUNCE_MS);
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, [active, historyRequest, unknownErrorMessage]);

  return {
    historyQuery: historyRequest.query,
    historyLoading,
    historyError,
    historyResults: historySearch.results,
    historyTotal: historySearch.total,
    historyOpeningPath,
    setHistoryQuery,
    handleOpenHistoryItem,
    handleHistoryDeleted,
  };
}
