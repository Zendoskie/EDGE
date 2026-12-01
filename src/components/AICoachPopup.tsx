import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Brain, History, Loader2, Send, Sparkles } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/utils";
import { canonicalRiskLevel, type CanonicalRiskLevel } from "@/lib/risk-utils";
import { RiskBadge } from "@/components/RiskBadge";
import { invokeAiCoach } from "@/lib/invoke-ai-coach";
import { FormattedAssistantContent } from "@/components/FormattedAssistantContent";
import { AI_COACH_MODEL_LABEL } from "@/lib/ai-model";
import { formatCoachingMetricsBlock, type SubjectCoachingMetrics } from "@/lib/coaching-context";
import { trackStudentActivity } from "@/lib/track-activity";
import { buildContextualStarter } from "@/lib/ai-coach-starter";
import {
  PROACTIVE_AT_RISK_BRIEFING_PROMPT,
  clearProactiveBriefingDoneThisSession,
  isCoachClosedThisSession,
  isProactiveBriefingDoneThisSession,
  markCoachClosedThisSession,
  markProactiveBriefingDoneThisSession,
} from "@/lib/ai-coach-proactive";
import { CrisisResourcesBanner } from "@/components/CrisisResourcesBanner";

type ChatMsg = { role: "user" | "assistant"; content: string; ts?: number };
type AICoachResponse = {
  reply?: string;
  risk_level?: string;
  subject?: { code?: string | null; name?: string | null } | null;
  safety_category?: 'crisis' | 'personal_crisis' | 'motivation' | null;
  error?: string;
};

/** Legacy UI opener — drop stored chats that only contain this so we can show contextual copy. */
const LEGACY_STARTER_SNIPPET = "biggest challenge right now";

const COACH_ERROR_REPLY = "I couldn't get a reply from the AI coach just now. Please try again in a moment.";

const LEGACY_UNSCOPED_KEYS = [
  "edge_ai_coach_msgs_edge_ai_coach_dismissed_dashboard_header_v1",
  "edge_ai_coach_msgs_edge_ai_coach_dismissed_v1",
];

/**
 * Builds the API payload from real conversation turns only. The locally generated starter
 * message (first assistant turn) and earlier failure notices are not sent to the server.
 */
export function toApiMessages(list: ChatMsg[], nextUserText: string): { role: "user" | "assistant"; content: string }[] {
  const turns = list.filter((m, idx) => !(idx === 0 && m.role === "assistant") && m.content !== COACH_ERROR_REPLY);
  return [...turns, { role: "user" as const, content: nextUserText }].map((m) => ({ role: m.role, content: m.content }));
}

/** A completed question can be sent again. A request still in flight cannot be sent a second time. */
export function canSendCoachMessage(text: string, inFlight: boolean): boolean {
  return text.trim().length > 0 && !inFlight;
}

function messagesStorageKey(dismissKey: string) {
  return `edge_ai_coach_msgs_${dismissKey}`;
}

function parseStoredMessages(raw: string | null): ChatMsg[] | null {
  if (raw == null || raw === "") return null;
  try {
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return null;
    const out: ChatMsg[] = [];
    for (const item of data) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      if (o.role !== "user" && o.role !== "assistant") continue;
      if (typeof o.content !== "string") continue;
      out.push({
        role: o.role,
        content: o.content,
        ts: typeof o.ts === "number" ? o.ts : undefined,
      });
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

function readStoredMessages(dismissKey: string): ChatMsg[] | null {
  if (typeof window === "undefined") return null;
  const saved = parseStoredMessages(localStorage.getItem(messagesStorageKey(dismissKey)));
  if (!saved?.length) return null;
  if (
    saved.length === 1 &&
    saved[0].role === "assistant" &&
    saved[0].content.includes(LEGACY_STARTER_SNIPPET)
  ) {
    try {
      localStorage.removeItem(messagesStorageKey(dismissKey));
    } catch {
      /* ignore */
    }
    return null;
  }
  return saved;
}

export function AICoachPopup(props: {
  userId?: string;
  riskLevel?: string | null;
  subjectLabel?: string | null;
  atRiskSubjects?: string[];
  atRiskMetrics?: SubjectCoachingMetrics[];
  metrics?: SubjectCoachingMetrics | null;
  coachingSubjects?: SubjectCoachingMetrics[];
  storageKey?: string;
  variant?: "compact" | "detailed";
}) {
  const canonical = canonicalRiskLevel(props.riskLevel);
  const isAtRisk =
    (props.atRiskMetrics?.length ?? 0) > 0 || canonical === "critical" || canonical === "at_risk";
  const shouldShowRiskBadge = isAtRisk;
  const storageKey = props.storageKey || "edge_ai_coach_dismissed_v1";
  const persistKey = messagesStorageKey(storageKey);

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [subjectsOpen, setSubjectsOpen] = useState(false);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const [headerSlotEl, setHeaderSlotEl] = useState<HTMLElement | null>(null);
  const inFlightRef = useRef(false);
  const messagesRef = useRef<ChatMsg[]>([]);
  const proactiveStartedRef = useRef(false);
  messagesRef.current = messages;
  // Safety detection: track if the last assistant message contained a safety concern reply
  const [safetyConcernDetected, setSafetyConcernDetected] = useState(false);

  useEffect(() => {
    const el = typeof window !== "undefined" ? document.getElementById("ai-coach-header-slot") : null;
    setHeaderSlotEl(el);
  }, []);

  useEffect(() => {
    try {
      if (localStorage.getItem(storageKey) === "1") {
        localStorage.removeItem(storageKey);
      }
    } catch {
      /* ignore */
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(persistKey, JSON.stringify(messages));
    } catch {
      /* quota */
    }
  }, [messages, persistKey]);

  useEffect(() => {
    try {
      for (const key of LEGACY_UNSCOPED_KEYS) localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }, []);

  // Detect safety concern in the most recent assistant message
  // Uses client-side pattern matching (same logic as the backend detectSafetyConcern)
  useEffect(() => {
    if (messages.length === 0) {
      setSafetyConcernDetected(false);
      return;
    }
    const lastAssistant = messages
      .filter((m) => m.role === "assistant")
      .at(-1);
    if (!lastAssistant) {
      setSafetyConcernDetected(false);
      return;
    }
    const lower = lastAssistant.content.toLowerCase();
    // Crisis: contains "I cannot help with that" + crisis resources
    const isCrisis =
      lower.includes("i cannot help with that") &&
      (lower.includes("crisis text line") ||
        lower.includes("national suicide prevention") ||
        lower.includes("988") ||
        lower.includes("911"));
    // Personal crisis: contains "I'm hearing" + resources
    const isPersonalCrisis =
      lower.includes("i'm hearing") &&
      (lower.includes("family") || lower.includes("personal"));
    // Motivation: contains "I hear you're feeling unmotivated"
    const isMotivation =
      lower.includes("i hear you're feeling unmotivated");
    setSafetyConcernDetected(isCrisis || isPersonalCrisis || isMotivation);
  }, [messages]);

  useEffect(() => {
    const saved = readStoredMessages(storageKey);
    const nextStarter = buildContextualStarter(
      canonical,
      props.metrics,
      props.subjectLabel,
      props.atRiskMetrics,
    );

    if (saved?.some((m) => m.role === "user")) {
      setMessages(saved);
      return;
    }
    if (saved && saved.length > 1) {
      setMessages(saved);
      return;
    }

    setMessages((prev) => {
      if (prev.some((m) => m.role === "user")) return prev;
      if (prev.length > 1) return prev;
      return nextStarter;
    });
  }, [storageKey, canonical, props.metrics, props.subjectLabel, props.atRiskMetrics]);

  useEffect(() => {
    if (!isAtRisk) return;
    if (props.userId && isCoachClosedThisSession(props.userId)) return;
    setOpen(true);
  }, [isAtRisk, props.userId]);

  useEffect(() => {
    if (!open) return;
    void trackStudentActivity({
      activityType: 'ai_session',
      description: 'Opened AI coaching',
    });
    const t = window.setTimeout(() => listEndRef.current?.scrollIntoView({ behavior: "smooth" }), 30);
    return () => window.clearTimeout(t);
  }, [open, messages.length]);

  const proactiveMutation = useMutation({
    mutationFn: async () => {
      const data = (await invokeAiCoach({
        messages: [{ role: "user", content: PROACTIVE_AT_RISK_BRIEFING_PROMPT }],
      })) as AICoachResponse;
      if (data?.error) throw new Error(data.error);
      const reply = typeof data?.reply === "string" ? data.reply.trim() : "";
      if (!reply) throw new Error("AI coach returned an empty response");
      return reply;
    },
    onSuccess: (reply) => {
      if (props.userId) markProactiveBriefingDoneThisSession(props.userId);
      setMessages((prev) => [...prev, { role: "assistant", content: reply, ts: Date.now() }]);
    },
    onError: (error: Error) => {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: COACH_ERROR_REPLY,
          ts: Date.now(),
        },
      ]);
      console.error(error);
    },
  });

  useEffect(() => {
    if (!open || !isAtRisk || !props.userId) return;
    if (isProactiveBriefingDoneThisSession(props.userId)) return;
    if (messagesRef.current.some((m) => m.role === "user")) return;
    if (messagesRef.current.filter((m) => m.role === "assistant").length >= 2) {
      markProactiveBriefingDoneThisSession(props.userId);
      return;
    }
    if (proactiveStartedRef.current || proactiveMutation.isPending) return;
    proactiveStartedRef.current = true;
    proactiveMutation.mutate();
  }, [open, isAtRisk, props.userId, proactiveMutation.isPending]);

  const sendMutation = useMutation({
    mutationFn: async (vars: { text: string; history: ChatMsg[] }) => {
      const payloadMessages = toApiMessages(vars.history, vars.text);

      const data = (await invokeAiCoach({ messages: payloadMessages })) as AICoachResponse;
      if (data?.error) throw new Error(data.error);
      const reply = typeof data?.reply === "string" ? data.reply.trim() : "";
      if (!reply) throw new Error("AI coach returned an empty response");
      return { reply, safetyCategory: data?.safety_category ?? null };
    },
    onMutate: (vars: { text: string; history: ChatMsg[] }) => {
      setMessages((prev) => [...prev, { role: "user", content: vars.text, ts: Date.now() }]);
    },
    onSuccess: ({ reply, safetyCategory }) => {
      if (safetyCategory) setSafetyConcernDetected(true);
      setMessages((prev) => [...prev, { role: "assistant", content: reply, ts: Date.now() }]);
    },
    onError: (error: Error) => {
      setMessages((prev) => {
        const next = [...prev];
        if (next.length > 0 && next[next.length - 1].role === "user") {
          next.pop();
        }
        next.push({
          role: "assistant",
          content: COACH_ERROR_REPLY,
          ts: Date.now(),
        });
        return next;
      });
      console.error(error);
    },
    onSettled: () => {
      inFlightRef.current = false;
    },
  });

  const coachBusy = sendMutation.isPending || proactiveMutation.isPending;

  const submitDraft = (raw: string) => {
    const text = raw.trim();
    if (!canSendCoachMessage(text, inFlightRef.current || coachBusy)) return;
    inFlightRef.current = true;
    const history = messagesRef.current;
    setDraft("");
    sendMutation.mutate({ text, history });
  };

  const assistantAdvice = useMemo(
    () =>
      [...messages]
        .map((m, idx) => ({ ...m, idx }))
        .filter((m) => m.role === "assistant")
        .reverse(),
    [messages],
  );

  const resetChat = () => {
    proactiveStartedRef.current = false;
    setSafetyConcernDetected(false);
    if (props.userId) clearProactiveBriefingDoneThisSession(props.userId);
    const fresh = buildContextualStarter(
      canonical,
      props.metrics,
      props.subjectLabel,
      props.atRiskMetrics,
    );
    setMessages(fresh);
    try {
      localStorage.removeItem(persistKey);
    } catch {
      /* ignore */
    }
    if (open && isAtRisk && props.userId) {
      proactiveMutation.reset();
      proactiveStartedRef.current = true;
      proactiveMutation.mutate();
    }
  };

  return (
    <>
      {headerSlotEl
        ? createPortal(
            <Button
              type="button"
              size="icon"
              variant="outline"
              title="AI Coach"
              aria-label="AI Coach"
              className={cn(
                "h-9 w-9 rounded-lg shrink-0 border-border/80 bg-background/80",
                canonical === "critical" && "border-destructive/70 bg-destructive/10 text-destructive-foreground hover:bg-destructive/20",
                canonical === "at_risk" && "border-destructive/50 bg-destructive/10 text-destructive-foreground hover:bg-destructive/20",
              )}
              onClick={() => setOpen(true)}
            >
              <Sparkles className="h-4 w-4" />
            </Button>,
            headerSlotEl,
          )
        : null}

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next && props.userId) markCoachClosedThisSession(props.userId);
        }}
      >
        <DialogContent className="top-[4vh] translate-y-0 gap-0 p-0 overflow-hidden max-h-[92vh] w-[96vw] sm:max-w-2xl flex flex-col min-h-0">
          <div className="sticky top-0 z-20 p-6 pb-4 border-b shrink-0 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Brain className="h-5 w-5" />
                AI Coach
                {shouldShowRiskBadge ? (
                  <RiskBadge level={canonical} evidence={props.metrics?.riskEvidence} weights={props.metrics?.riskWeights} />
                ) : null}
              </DialogTitle>
              <DialogDescription className="space-y-1">
                <span className="block">
                  Coaching based on your system-computed risk analysis—not a new risk assessment.
                </span>
                <span className="block text-xs text-muted-foreground">
                  Disclaimer: Academic coaching only. Risk classification comes from the risk analysis module.
                </span>
                <span className="block text-xs text-muted-foreground">
                  This chat is not monitored in real time and is not an emergency service. If you are in
                  crisis, contact emergency services or a trusted adult now.
                </span>
                <span className="block text-xs text-muted-foreground">
                  Model: <span className="font-medium text-foreground">{AI_COACH_MODEL_LABEL}</span>
                </span>
              </DialogDescription>
              {safetyConcernDetected && (
                <CrisisResourcesBanner show={true} />
              )}
            </DialogHeader>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Collapsible open={historyOpen} onOpenChange={setHistoryOpen} className="w-full space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <CollapsibleTrigger asChild>
                    <Button type="button" variant="outline" size="sm" className="gap-2">
                      <History className="h-4 w-4" />
                      Advice history
                      {assistantAdvice.length > 0 && (
                        <Badge variant="secondary" className="ml-1 font-normal">
                          {assistantAdvice.length}
                        </Badge>
                      )}
                    </Button>
                  </CollapsibleTrigger>
                  <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={resetChat}>
                    Reset chat
                  </Button>
                </div>
                <CollapsibleContent>
                  <div className="rounded-lg border bg-muted/25 p-3 max-h-52 overflow-y-auto space-y-3">
                    {assistantAdvice.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No assistant messages yet.</p>
                    ) : (
                      assistantAdvice.map((m) => (
                        <div
                          key={`${m.idx}-${m.ts ?? m.content.slice(0, 20)}`}
                          className="rounded-md border border-border/60 bg-background/80 p-3 text-sm"
                        >
                          {m.ts != null && (
                            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-2">
                              {formatDistanceToNow(m.ts, { addSuffix: true })}
                            </p>
                          )}
                          <FormattedAssistantContent text={m.content} className="!text-sm !leading-6" />
                        </div>
                      ))
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>
          </div>

          <div className="px-6 pt-3 shrink-0">
            {props.atRiskSubjects?.length ? (
              <Collapsible
                open={subjectsOpen}
                onOpenChange={setSubjectsOpen}
                className="rounded-lg border bg-muted/30 mb-2"
              >
                <CollapsibleTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full justify-between px-3 py-2 h-auto text-xs font-medium text-foreground"
                  >
                    <span>Current vulnerable subjects ({props.atRiskSubjects.length})</span>
                    <span className="text-muted-foreground">{subjectsOpen ? "Hide" : "Show"}</span>
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="px-3 pb-3 flex flex-wrap gap-2">
                    {props.atRiskSubjects.map((subject) => (
                      <Badge key={subject} variant="outline" className="border-destructive/40 bg-destructive/10 text-foreground">
                        {subject}
                      </Badge>
                    ))}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            ) : null}
            {props.variant === "detailed" && props.metrics ? (
              <div className="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground mb-3 space-y-2">
                <div className="font-medium text-foreground">System-computed metrics</div>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed">
                  {formatCoachingMetricsBlock(props.metrics)}
                </pre>
              </div>
            ) : null}
            {props.coachingSubjects && props.coachingSubjects.length > 1 ? (
              <div className="rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground mb-3">
                <span className="font-medium text-foreground">All enrolled subjects: </span>
                {props.coachingSubjects.map((s) => s.subjectCode).join(", ")}
              </div>
            ) : null}
          </div>

          <div
            className="min-h-[280px] h-[42vh] md:h-[48vh] overflow-y-auto overflow-x-hidden px-6 pr-4 overscroll-contain touch-pan-y"
            role="log"
            aria-label="Chat messages"
          >
            <div className="space-y-4 pb-4 pt-1">
              {messages.map((m, idx) => (
                <div
                  key={`${idx}-${m.ts ?? ""}-${m.content.slice(0, 12)}`}
                  className={cn("flex flex-col gap-1", m.role === "user" ? "items-end" : "items-start")}
                >
                  <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground px-1">
                    {m.role === "user" ? "You" : "Assistant"}
                    {m.ts != null ? (
                      <span className="normal-case font-normal text-muted-foreground/70">
                        {" "}
                        · {formatDistanceToNow(m.ts, { addSuffix: true })}
                      </span>
                    ) : null}
                  </span>
                  <div
                    className={cn(
                      "max-w-[90%] rounded-[15px] px-4 py-3 text-sm break-words",
                      m.role === "user"
                        ? "bg-primary text-primary-foreground rounded-br-md"
                        : "bg-muted/80 text-foreground border border-border/80 rounded-bl-md",
                    )}
                  >
                    {m.role === "assistant" ? (
                      <FormattedAssistantContent text={m.content} className="!text-inherit !leading-7 break-words" />
                    ) : (
                      <p className="whitespace-pre-wrap break-words leading-7">{m.content}</p>
                    )}
                  </div>
                </div>
              ))}
              {proactiveMutation.isPending ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground px-1">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
                  Preparing your study plan from your records…
                </div>
              ) : null}
              <div ref={listEndRef} />
            </div>
          </div>

          <div className="p-4 border-t bg-background shrink-0">
            <div className="flex gap-2 items-end">
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type your message…"
                className="min-h-[44px] max-h-[120px]"
                disabled={coachBusy}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submitDraft(draft);
                  }
                }}
              />
              <Button
                size="icon"
                aria-label="Send message"
                disabled={coachBusy || !draft.trim()}
                onClick={() => submitDraft(draft)}
              >
                <Send className="h-4 w-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mt-2">Tip: Press Enter to send, Shift+Enter for a new line.</p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
