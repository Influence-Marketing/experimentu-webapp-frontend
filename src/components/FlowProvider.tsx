"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LEAD_FORM } from "@/lib/api/statamic";
import {
  addEntry,
  emptyFlow,
  findEntry,
  latestBaseline,
  loadFlow,
  newId,
  resetFlow as resetStoredFlow,
  saveFlow,
  updateEntry,
  setMemberStorageScope,
} from "@/lib/storage";
import { memberFlow, type MemberSessionPayload, type PortalMember } from "@/lib/member-session";
import { applyKioskParam } from "@/lib/kiosk";
import type { DomainId, DomainInputState, Entry, FlowState, Participant, Protocol } from "@/lib/types";
import { useContent } from "./ContentProvider";

type FlowContextValue = {
  member: PortalMember | null;
  memberError: boolean;
  memberSignInAvailable: boolean;
  ready: boolean;
  flow: FlowState;
  setParticipant: (patch: Partial<Participant> | Participant) => void;
  setDomainInputs: (id: DomainId, inputs: DomainInputState) => void;
  /** Records a successful form POST; a lead submission also replaces the bearer token and participant id. */
  markSubmitted: (
    formHandle: string,
    key: string,
    lead?: { token: string | null; participantId: number | null },
  ) => void;
  /** Forgets a token the server rejected, so the next intake submit fetches a new one. */
  clearAuthToken: () => void;
  /** Holds the token from a /retest link, and the Baseline age it came with, until the Week-8 lead is accepted. */
  setRetestToken: (token: string | null, baselineAge?: number | null) => void;
  /** Opens (or reuses) this session's entry; its score arrives from the API on the score page. */
  completeProtocols: () => Entry;
  currentEntry: Entry | null;
  setCurrentEntryId: (id: string | null) => void;
  reset: () => void;
  /** True while a return visit is being sent back to the step it left off on. */
  resuming: boolean;
};

const FlowContext = createContext<FlowContextValue | null>(null);

// Step pages a session can be resumed on. /score and /report are older paths a saved flow may
// still hold; both now redirect to /result and /report/{token}.
const isStepPath = (path: string) =>
  path.startsWith("/protocol/") ||
  path === "/result" ||
  path.startsWith("/report/") ||
  path === "/score" ||
  path === "/report";

/** A session is in progress from its intake until every protocol has been submitted after it. */
function inProgress(flow: FlowState, protocols: Protocol[]) {
  const lead = flow.submissions[LEAD_FORM];
  return lead != null && protocols.some((p) => (flow.submissions[p.form.handle]?.submittedAt ?? "") <= lead.submittedAt);
}

/** Every protocol has been submitted after the intake: whoever opens the intake next is a new guest. */
function sessionComplete(flow: FlowState, protocols: Protocol[]) {
  return flow.submissions[LEAD_FORM] != null && !inProgress(flow, protocols);
}

export function FlowProvider({ children }: { children: React.ReactNode }) {
  const { config } = useContent();
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [flow, setFlow] = useState<FlowState>(emptyFlow);
  const [resuming, setResuming] = useState(false);
  const [member, setMember] = useState<PortalMember | null>(null);
  const [memberError, setMemberError] = useState(false);
  const [memberSignInAvailable, setMemberSignInAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const initialize = async () => {
      if (!applyKioskParam()) {
        try {
          const response = await fetch("/api/member/session", { cache: "no-store", signal: AbortSignal.timeout(15000) });
          if (!response.ok) throw new Error("Member session unavailable");
          const session = await response.json() as MemberSessionPayload & { sign_in_available?: boolean };
          if (cancelled) return;
          setMemberSignInAvailable(session.sign_in_available === true);
          if (session.member) {
            setMemberStorageScope(session.member.id);
            setMember(session.member);
            const own = memberFlow(session, config.protocols);
            setFlow(own);
            if (pathname === "/" && own.resumePath) setResuming(true);
            setReady(true);
            return;
          }
          if (new URLSearchParams(window.location.search).get("member") === "1") throw new Error("Member session expired");
        } catch {
          if (!cancelled) { setMemberError(true); setReady(true); }
          return;
        }
      }
      if (cancelled) return;
      setMemberStorageScope(null);
      let saved = loadFlow();
      // Opening the intake starts a blank form, so no earlier visit's details are filled in. Only the
      // retest link from the report email prefills it, and a session under way is resumed below.
      if (pathname === "/" && !inProgress(saved, config.protocols) && saved.retestToken == null) saved = resetStoredFlow();
      setFlow(saved);
      // Opening the site at "/" mid-session goes back to the step it left off on. Only the page this
      // load opened on counts, so going back to the intake from Protocol I still works.
      if (pathname === "/" && saved.resumePath && isStepPath(saved.resumePath) && inProgress(saved, config.protocols)) {
        setResuming(true);
      }
      setReady(true);
    };
    void initialize();
    return () => { cancelled = true; };
    // Runs once, on the page the site was opened on.
  }, []);

  useEffect(() => {
    if (ready) saveFlow(flow);
  }, [flow, ready]);

  useEffect(() => {
    if (!resuming) return;
    if (pathname === "/" && flow.resumePath) router.replace(flow.resumePath);
    else setResuming(false);
  }, [resuming, pathname, flow.resumePath, router]);

  // Coming back to the intake (e.g. Back from the result) after a finished session also starts afresh.
  const complete = ready && sessionComplete(flow, config.protocols);
  useEffect(() => {
    if (complete && pathname === "/" && !member) setFlow(resetStoredFlow());
  }, [complete, pathname, member]);

  // Remember the step page the guest is on while the session is in progress.
  const active = ready && inProgress(flow, config.protocols);
  useEffect(() => {
    if (!active || !isStepPath(pathname)) return;
    setFlow((prev) => (prev.resumePath === pathname ? prev : { ...prev, resumePath: pathname }));
  }, [active, pathname]);

  const setParticipant = useCallback((patch: Partial<Participant> | Participant) => {
    setFlow((prev) => ({
      ...prev,
      participant: { ...prev.participant, ...patch, ...(member ? { email: member.email } : {}) },
    }));
  }, [member]);

  const setDomainInputs = useCallback((id: DomainId, inputs: DomainInputState) => {
    setFlow((prev) => ({
      ...prev,
      inputs: { ...prev.inputs, [id]: inputs },
    }));
  }, []);

  const markSubmitted = useCallback(
    (formHandle: string, key: string, lead?: { token: string | null; participantId: number | null }) => {
      setFlow((prev) => ({
        ...prev,
        submissions: { ...prev.submissions, [formHandle]: { key, submittedAt: new Date().toISOString() } },
        // A lead for someone else (e.g. the email was changed) mustn't carry the last guest's readings.
        ...(lead && lead.participantId !== prev.participantId ? { inputs: {} } : {}),
        authToken: lead ? lead.token : prev.authToken,
        participantId: lead ? lead.participantId : prev.participantId,
        // The retest link is single use: the accepted lead consumed it.
        retestToken: lead ? null : prev.retestToken,
        retestBaselineAge: lead ? null : prev.retestBaselineAge,
        // A new intake gets its own entry rather than updating the last session's, and starts
        // remembering its steps afresh.
        currentEntryId: lead ? null : prev.currentEntryId,
        resumePath: lead ? null : prev.resumePath,
      }));
    },
    [],
  );

  const clearAuthToken = useCallback(() => {
    setFlow((prev) => ({ ...prev, authToken: null }));
  }, []);

  const setRetestToken = useCallback((token: string | null, baselineAge: number | null = null) => {
    setFlow((prev) => ({
      ...prev,
      retestToken: token,
      retestBaselineAge: token ? baselineAge : null,
      participant: token ? { ...prev.participant, phase: "week8" } : prev.participant,
    }));
  }, []);

  const completeProtocols = useCallback(() => {
    const baseline = flow.participant.phase === "week8" ? latestBaseline(flow.participant.email) : null;
    // Scoring again in the same session (e.g. /score after two protocols, then after all five)
    // updates that session's entry instead of adding another.
    const existing = flow.currentEntryId ? findEntry(flow.currentEntryId) : null;
    const own =
      existing && existing.participantId === flow.participantId && existing.phase === flow.participant.phase
        ? existing
        : null;
    const created: Entry = {
      id: own?.id ?? newId(),
      createdAt: own?.createdAt ?? new Date().toISOString(),
      phase: flow.participant.phase,
      configVersion: own?.configVersion ?? config.version,
      participant: { ...flow.participant },
      inputs: flow.inputs,
      result: own?.result ?? null,
      baselineId: baseline ? baseline.id : null,
      baselineTotal: baseline?.result ? baseline.result.total : null,
      participantId: flow.participantId,
      scoreSource: "pending",
    };
    if (own) updateEntry(own.id, created);
    else addEntry(created);
    // Functional update: the last protocol's submission is recorded just before this runs.
    setFlow((prev) => saveFlow({ ...prev, currentEntryId: created.id }));
    return created;
  }, [flow, config]);

  const setCurrentEntryId = useCallback((id: string | null) => {
    setFlow((prev) => ({ ...prev, currentEntryId: id }));
  }, []);

  const reset = useCallback(() => {
    const fresh = member ? memberFlow({member, lead: null, forms: {}}, config.protocols) : emptyFlow();
    setFlow(saveFlow(fresh));
  }, [member, config.protocols]);

  const currentEntry = useMemo(() => {
    if (!flow.currentEntryId) return null;
    return findEntry(flow.currentEntryId);
  }, [flow.currentEntryId, ready, flow]);

  const value = useMemo(
    () => ({
      member,
      memberError,
      memberSignInAvailable,
      ready,
      flow,
      setParticipant,
      setDomainInputs,
      markSubmitted,
      clearAuthToken,
      setRetestToken,
      completeProtocols,
      currentEntry,
      setCurrentEntryId,
      reset,
      resuming,
    }),
    [
      member,
      memberError,
      memberSignInAvailable,
      ready,
      flow,
      setParticipant,
      setDomainInputs,
      markSubmitted,
      clearAuthToken,
      setRetestToken,
      completeProtocols,
      currentEntry,
      setCurrentEntryId,
      reset,
      resuming,
    ],
  );

  return <FlowContext.Provider value={value}>{children}</FlowContext.Provider>;
}

export function useFlow() {
  const ctx = useContext(FlowContext);
  if (!ctx) throw new Error("useFlow must be used inside FlowProvider");
  return ctx;
}
