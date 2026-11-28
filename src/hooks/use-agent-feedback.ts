"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { AgentTurnKey, AgentUiMessage } from "@/contracts/agent-session";
import type {
  AgentFeedbackRating,
  AgentFeedbackTag,
  AgentTurnFeedback,
} from "@/contracts/agent-feedback";
import { postAgentFeedback } from "@/services/agent";
import { computeTurnFeedbackSlots, turnKeyId } from "@/lib/agent/session/turn-feedback";
import { getErrorMessage } from "@/lib/error-utils";

export function useAgentFeedback(input: {
  messages: readonly AgentUiMessage[];
  running: boolean;
  seed: ReadonlyArray<AgentTurnFeedback & { sessionId: string }>;
}) {
  const { messages, running, seed } = input;
  const [values, setValues] = useState<Record<string, AgentTurnFeedback>>({});

  useEffect(() => {
    const next: Record<string, AgentTurnFeedback> = {};
    for (const f of seed) {
      next[turnKeyId({ sessionId: f.sessionId, userTurn: f.userTurn })] = {
        userTurn: f.userTurn,
        rating: f.rating,
        tags: f.tags,
        ...(f.comment ? { comment: f.comment } : {}),
      };
    }
    setValues(next);
  }, [seed]);

  const slots = useMemo(() => computeTurnFeedbackSlots(messages, running), [messages, running]);

  const rate = useCallback(
    async (
      key: AgentTurnKey,
      rating: AgentFeedbackRating | null,
      extra?: { tags?: AgentFeedbackTag[]; comment?: string },
    ) => {
      const id = turnKeyId(key);
      const prev = values[id];
      setValues((cur) => {
        const next = { ...cur };
        if (rating === null) delete next[id];
        else next[id] = { userTurn: key.userTurn, rating, tags: extra?.tags ?? [], ...(extra?.comment ? { comment: extra.comment } : {}) };
        return next;
      });
      try {
        await postAgentFeedback(key.sessionId, {
          userTurn: key.userTurn,
          rating,
          ...(extra?.tags ? { tags: extra.tags } : {}),
          ...(extra?.comment ? { comment: extra.comment } : {}),
        });
      } catch (error: unknown) {
        setValues((cur) => {
          const next = { ...cur };
          if (prev) next[id] = prev;
          else delete next[id];
          return next;
        });
        toast.error(getErrorMessage(error));
      }
    },
    [values],
  );

  const valueOf = useCallback((key: AgentTurnKey) => values[turnKeyId(key)] ?? null, [values]);
  const replyTextOf = useCallback(
    (key: AgentTurnKey) => slots.replyText.get(turnKeyId(key)) ?? "",
    [slots],
  );

  return { slots, valueOf, replyTextOf, rate };
}
