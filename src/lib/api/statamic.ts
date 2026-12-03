// Statamic REST API: raw response shapes, endpoints and fetchers.
// Mapping these shapes onto the app's own types lives in ./mappers.ts.

export type StatamicOption = { key: string | number; value: string | null };

export type StatamicField = {
  handle: string;
  type: string;
  display?: string;
  instructions?: string;
  placeholder?: string;
  append?: string;
  input_type?: string;
  character_limit?: number;
  inline_label?: string;
  inline_label_when_true?: string;
  options?: StatamicOption[] | Record<string, string | null>;
  validate?: string[];
  visibility?: string;
  if?: Record<string, string>;
};

/** An entry of the `pages` collection; `content` is the CMS's rich-text HTML. */
export type StatamicPage = {
  id: string;
  title: string;
  slug: string;
  content: string | null;
};

export type StatamicForm = {
  handle: string;
  title: string;
  fields: Record<string, StatamicField>;
};

export type StatamicProtocolEntry = {
  id: string;
  title: string;
  order: number | null;
  numeral: string | null;
  domain: { value: string; label: string } | null;
  tagline_bold: string | null;
  tagline_small: string | null;
  step_title: string | null;
  how_to: string[] | null;
  form_field: { handle: string; title: string; api_url: string } | null;
};

/** Body for POST api/form/lead_form/submit, keyed by the lead_form blueprint handles. */
export type LeadSubmissionPayload = {
  session: "Baseline" | "Week-8 Retest";
  first_name: string;
  email: string;
  age: number | null;
  /** "F" (women's ranges) or "M" (men's ranges): the lead_form sex radio's option keys. */
  sex?: string;
  one_word: string;
  promotional_email_agreement: 0 | 1;
  data_consent: 0 | 1;
  /** Resend after a 409 "already submitted" answer to submit anyway. */
  retest_confirmed?: boolean;
  /** Google reCAPTCHA v2 token from the lead form's robot check. */
  recaptcha_token?: string;
  /** The signed link from the report email; required for a Week-8 Retest. */
  retest_token?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  referrer?: string;
  event_id?: string;
};

/** Body for POST api/form/protocol_*\/submit, keyed by that protocol form's field handles. */
export type ProtocolSubmissionPayload = Record<string, string | number | boolean>;

/** Saved values from GET api/form/protocol_*\/submission, keyed the same way; unanswered fields are null. */
export type ProtocolSubmissionValues = Record<string, string | number | boolean | null>;

/** lead_form's answer when this participant already has a submission; dates are YYYY-MM-DD. */
export type AlreadySubmitted = { submissionDate: string | null; retestDate: string | null };

export type ApiFearWallWord = { word: string; weight: number };

/** GET api/fear-wall?event=: approved words only, never a name. */
export type ApiFearWall = { event: string | null; count: number; words: ApiFearWallWord[]; generated_at: string };

/**
 * GET api/participants/{id}/report/{phase}: the sealed report PDF, itself encrypted with `password`
 * (first 4 letters of the first name in capitals + age). Older builds send `phase`, newer `session`.
 */
export type ApiSealedReport = {
  participant_id: number;
  session?: "baseline" | "week8";
  phase?: "baseline" | "week8";
  filename: string;
  password: string;
  password_hint: string;
  content_type: string;
  pdf_base64: string;
};

export type ApiDomainKey = "nervous" | "movement" | "metabolism" | "evidence" | "mindset";

/** GET api/scoring-config (not wrapped in `data`), trimmed to what the app reads: the version, display copy and the HRV re-take lines. */
export type ApiScoringConfig = {
  version: string;
  schema?: number;
  nervous_system?: "hrv" | "rhr";
  cohorts: { set: string; tiers: { min: number; max?: number; name: string; meaning?: string }[] };
  display?: { scoreLabel?: string; framing?: string; missing?: string; flagsFraming?: string };
  validation?: Record<string, { min?: number; max?: number }>;
  /** HRV rows by sex: [age_max, p2, just_below_from, in_range_from, in_range_to, retake_above]. Read only for the re-take prompt (lib/checks). */
  hrv?: { F?: (number | null)[][]; M?: (number | null)[][] };
  /** Sit-to-stand rows by sex: [age_max, p10, p25, p75]. Read only to query an implausible count (lib/checks). */
  sts?: { F?: number[][]; M?: number[][] };
};

/** One scored component of an area (a measured test or a questionnaire), as the backend presents it. */
export type ApiComponent = {
  key: string | null;
  measure: string;
  value: string;
  band: string | null;
  label: string;
  points: number | null;
  max: number;
  flag: boolean;
  note: string;
  questionnaire: boolean;
  line: string | null;
  ranges: { band: string; label: string; text: string; points: number }[];
};

export type ApiArea = {
  key: ApiDomainKey;
  numeral: string;
  name: string;
  heading: string;
  points: number | null;
  max: number;
  not_scored: string | null;
  paragraph: string | null;
  /** Lines that show with a flag in this area: the snoring note, the weight-loss note, the wellbeing check-in note. */
  notes?: string[];
  components: ApiComponent[];
  delta: number | null;
};

export type ApiFlag = {
  id: string;
  domain: ApiDomainKey;
  severity: string;
  eyebrow: string;
  title: string;
  message: string;
  critical: boolean;
  /** The guest-facing line for the flag, when it has one of its own. */
  paragraph?: string | null;
};

export type ApiRecorded = {
  key: string;
  label: string;
  value: string;
  standing: string;
  note: string;
  paragraph: string | null;
};

export type ApiMembership = {
  mode: string | null;
  eyebrow: string | null;
  headline: string | null;
  body: string | null;
  bullets: string[] | null;
  button: string | null;
  url: string | null;
  price_note: string | null;
};

/** One session (Baseline or Week-8 Retest) of GET api/participants/{id}/score, scoring schema 2. */
export type ApiSessionScore = {
  date: string | null;
  age: number;
  complete: boolean;
  missing: ApiDomainKey[];
  total: number;
  out_of: number;
  cohort: string | null;
  word: string | null;
  score_label: string | null;
  result_eyebrow: string | null;
  overall: string | null;
  /** The line under a total that leaves out an area that was not scored; null when all five are scored. */
  total_not_scored?: string | null;
  /** The retest line ("when you measure again ..."). */
  retest?: string | null;
  cohort_detail: { name: string; range: string | null; tagline: string | null; body: string | null } | null;
  cohort_scale: { name: string; min: number; max: number | null; range: string | null; meaning: string | null; current: boolean }[];
  areas: ApiArea[];
  flags: ApiFlag[];
  flags_framing: string | null;
  recorded: ApiRecorded[];
  membership: ApiMembership;
  disclaimer: string | null;
  config_version: string;
  derived: Record<string, unknown>;
};

/** GET api/participants/{id}/score (not wrapped in `data`). */
export type ApiParticipantScore = {
  participant: { id: number; first_name: string };
  config_version: string;
  baseline: ApiSessionScore | null;
  week_8_retest: ApiSessionScore | null;
  delta_from_baseline: {
    total: number | null;
    out_of?: { current: number; baseline: number };
    domains: Record<ApiDomainKey, number | null>;
    baseline_cohort: string | null;
    current_cohort: string | null;
  } | null;
  copy?: {
    domains_heading?: string | null;
    levers_heading?: string | null;
    report_button?: string | null;
    not_medical_notice?: string | null;
  };
};

/**
 * GET api/retest/{tokenOrEmail} for a guest with a baseline: when their Week-8 retest opens. A retest
 * link (not an email) also says whose it is, so the intake can be prefilled from it.
 */
export type ApiRetest = {
  valid: true;
  message: string;
  phase: "week8";
  baseline_completed_at: string | null;
  retest_starts_at: string | null;
  /**
   * On an email lookup: whether the retest must be opened from an emailed link. True means the email
   * alone won't start it, so the intake offers to email the link (requestRetestLink).
   */
  link_required?: boolean;
  participant?: { first_name: string; masked_email: string; email?: string | null; age: number | null };
  baseline?: {
    session_id: string | number;
    completed_at: string | null;
    total: number | null;
    cohort: string | null;
    config_version: string | null;
  };
  expires_at?: string;
};

/**
 * Why a Week-8 retest can't start now: it opens later ("not-open", with the days as YYYY-MM-DD), the
 * API found no baseline or usable link ("refused"), or it couldn't be asked ("unreachable").
 */
export type RetestRefusal = {
  ok: false;
  reason: "not-open" | "refused" | "unreachable";
  message: string;
  baselineDate: string | null;
  retestDate: string | null;
};

export type RetestCheck = { ok: true; retest: ApiRetest } | RetestRefusal;

export type SubmitResult =
  | { ok: true; token: string | null; participantId: number | null }
  | {
      ok: false;
      message: string;
      fieldErrors: Record<string, string>;
      unauthorized?: boolean;
      /** Week-8 Retest without the signed link from the report email. */
      retestRequired?: boolean;
      alreadySubmitted?: AlreadySubmitted;
      /** Week-8 Retest picked before it opens; carries the opening date (YYYY-MM-DD). */
      retestNotOpen?: { retestDate: string };
    };

// `{{base_url}}` from the API list, e.g. https://experimentu-webapp-backend-vhg0puhq.on-forge.com/
const BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").replace(/\/+$/, "");

export const LEAD_FORM = "lead_form";

export const endpoints = {
  protocols: "api/collections/protocols/entries",
  // lead_form, protocol_i_nervous_system … protocol_v_mindset (handles come from each protocol entry's form_field)
  form: (handle: string) => `api/forms/${encodeURIComponent(handle)}`,
  submitForm: (handle: string) => `api/form/${encodeURIComponent(handle)}/submit`,
  formSubmission: (handle: string) => `api/form/${encodeURIComponent(handle)}/submission`,
  // Baseline and Week-8 values side by side for every protocol form, for the lead token's guest.
  formProgress: "api/form/progress",
  scoringConfig: "api/scoring-config",
  participantScore: (id: number) => `api/participants/${id}/score`,
  participantReport: (id: number, phase: "baseline" | "week8") => `api/participants/${id}/report/${phase}`,
  // A retest link's token, or the email a Week-8 retest was typed in with.
  retest: (tokenOrEmail: string) => `api/retest/${encodeURIComponent(tokenOrEmail)}`,
  // Emails a guest their retest link, to the address on file.
  retestLink: "api/retest/link",
  fearWall: (event: string) => `api/fear-wall${event ? `?event=${encodeURIComponent(event)}` : ""}`,
  // Honesty & Privacy, Terms and Conditions, Health Data Collection, …
  pages: "api/collections/pages/entries",
};

export function apiConfigured() {
  return BASE_URL.length > 0;
}

export function apiUrl(path: string) {
  return `${BASE_URL}/${path.replace(/^\/+/, "")}`;
}

// GETs run on the Next.js server (see ./content.ts), so they never appear in the browser's
// Network tab; in dev they're logged to the `next dev` terminal instead.
async function getJson<T>(path: string): Promise<T> {
  const started = Date.now();
  const res = await fetch(apiUrl(path), {
    headers: { Accept: "application/json" },
    next: { revalidate: 60 },
    signal: AbortSignal.timeout(10_000),
  });
  if (process.env.NODE_ENV === "development") {
    console.log(`[statamic] GET ${apiUrl(path)} ${res.status} in ${Date.now() - started}ms`);
  }
  if (!res.ok) throw new Error(`GET ${path} responded ${res.status}`);
  return (await res.json()) as T;
}

// Statamic's own endpoints wrap their payload in `data`.
async function getData<T>(path: string): Promise<T> {
  return (await getJson<{ data: T }>(path)).data;
}

export const getLeadForm = () => getData<StatamicForm>(endpoints.form(LEAD_FORM));
export const getProtocols = () => getData<StatamicProtocolEntry[]>(endpoints.protocols);
export const getForm = (handle: string) => getData<StatamicForm>(endpoints.form(handle));
export const getScoringConfig = () => getJson<ApiScoringConfig>(endpoints.scoringConfig);

/** GET api/participants/{id}/score from the browser with the lead token; null when it can't be had. */
export async function getParticipantScore(participantId: number, token: string): Promise<ApiParticipantScore | null> {
  if (!apiConfigured()) return null;
  try {
    const res = await fetch(apiUrl(endpoints.participantScore(participantId)), {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? ((await res.json()) as ApiParticipantScore) : null;
  } catch {
    return null;
  }
}

/**
 * GET api/participants/{id}/report/{phase} from the browser with the lead token. The API's own
 * message when there's no report or the token doesn't fit (401/403/404), a generic one otherwise.
 */
export async function getSealedReport(
  participantId: number,
  phase: "baseline" | "week8",
  token: string,
): Promise<{ ok: true; report: ApiSealedReport } | { ok: false; message: string }> {
  if (!apiConfigured()) return { ok: false, message: "The API isn't configured (NEXT_PUBLIC_API_BASE_URL)." };
  try {
    const res = await fetch(apiUrl(endpoints.participantReport(participantId, phase)), {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      cache: "no-store",
      // The PDF comes inline as base64, so this answer is larger and slower than the others.
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.json().catch(() => null)) as (ApiSealedReport & { message?: string }) | null;
    if (res.ok && body?.pdf_base64 && body.password) return { ok: true, report: body };
    if ([401, 403, 404].includes(res.status) && body?.message) return { ok: false, message: body.message };
    return { ok: false, message: "We couldn't open your sealed report. Please try again in a moment." };
  } catch {
    return { ok: false, message: "We couldn't reach the server. Check your connection and try again." };
  }
}

// The API's ISO timestamps as the YYYY-MM-DD days the notice dialog shows.
const isoDay = (iso: string | null) => {
  const time = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
};

/**
 * GET api/retest/{tokenOrEmail} from the browser: whether this guest's Week-8 retest can start now.
 * It can't when the API finds no baseline or usable link (`valid: false`, with a message meant for
 * the guest), or when `retest_starts_at` is still ahead.
 */
export async function checkRetest(tokenOrEmail: string): Promise<RetestCheck> {
  const refused = (reason: RetestRefusal["reason"], message: string): RetestRefusal => ({
    ok: false,
    reason,
    message,
    baselineDate: null,
    retestDate: null,
  });
  if (!apiConfigured()) return refused("unreachable", "The API isn't configured (NEXT_PUBLIC_API_BASE_URL).");
  try {
    const res = await fetch(apiUrl(endpoints.retest(tokenOrEmail.trim())), {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as (ApiRetest | { valid: false; message?: string }) | null;
    if (res.ok && body?.valid) {
      const opensAt = body.retest_starts_at ? Date.parse(body.retest_starts_at) : NaN;
      if (Number.isNaN(opensAt) || opensAt <= Date.now()) return { ok: true, retest: body };
      return {
        ok: false,
        reason: "not-open",
        message: body.message,
        baselineDate: isoDay(body.baseline_completed_at),
        retestDate: isoDay(body.retest_starts_at),
      };
    }
    // 404 (no baseline, unknown or expired link) and 410 (link already used) carry a message meant for
    // the guest; any other failure's message is a server error, which isn't.
    if ((res.status === 404 || res.status === 410) && body?.message) return refused("refused", body.message);
    return refused("unreachable", "We couldn't check your retest. Please try again in a moment.");
  } catch {
    return refused("unreachable", "We couldn't reach the server. Check your connection and try again.");
  }
}

export type RetestLinkResult = { ok: true; to: string | null } | { ok: false; message: string };

/**
 * POST api/retest/link from the browser: asks the API to email this guest their retest link. It goes
 * to the address on file for that email, so only its owner can open it. The API's own message when it
 * says no (no baseline, not open yet, asked a moment ago), a generic one otherwise.
 */
export async function requestRetestLink(email: string): Promise<RetestLinkResult> {
  if (!apiConfigured()) return { ok: false, message: "The API isn't configured (NEXT_PUBLIC_API_BASE_URL)." };
  try {
    const res = await fetch(apiUrl(endpoints.retestLink), {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim() }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => null)) as { sent?: boolean; to?: string; message?: string } | null;
    if (res.ok && body?.sent) return { ok: true, to: body.to ?? null };
    if ([404, 422, 429].includes(res.status) && body?.message) return { ok: false, message: body.message };
    return { ok: false, message: "We couldn't send your retest link. Please try again in a moment." };
  } catch {
    return { ok: false, message: "We couldn't reach the server. Check your connection and try again." };
  }
}

/**
 * GET api/form/{handle}/submission from the browser with the lead token: what this participant
 * already submitted to that form in the token's session. Null when there is none or it can't be had.
 */
export async function getFormSubmission(handle: string, token: string): Promise<ProtocolSubmissionValues | null> {
  if (!apiConfigured()) return null;
  try {
    const res = await fetch(apiUrl(endpoints.formSubmission(handle)), {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { submission?: { values?: ProtocolSubmissionValues } | null };
    return body.submission?.values ?? null;
  } catch {
    return null;
  }
}

/**
 * The guest's Baseline values for one protocol form, from GET api/form/progress with a Week-8 lead
 * token; null when there is no Baseline entry for it or the API can't be asked. The retest checks
 * readings that shouldn't change (height) against them.
 */
export async function getBaselineValues(handle: string, token: string): Promise<ProtocolSubmissionValues | null> {
  if (!apiConfigured()) return null;
  try {
    const res = await fetch(apiUrl(endpoints.formProgress), {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { forms?: Record<string, { baseline?: { values?: ProtocolSubmissionValues } | null }> };
    return body.forms?.[handle]?.baseline?.values ?? null;
  } catch {
    return null;
  }
}

/** GET api/fear-wall?event= from the browser; null when it can't be had. */
export async function getFearWall(event: string): Promise<ApiFearWall | null> {
  if (!apiConfigured()) return null;
  try {
    const res = await fetch(apiUrl(endpoints.fearWall(event)), {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? ((await res.json()) as ApiFearWall) : null;
  } catch {
    return null;
  }
}

/**
 * POST {{base_url}}api/form/{handle}/submit from the browser. Sent as JSON rather than the
 * Postman form-data so toggles arrive as real booleans ("false" in form-data casts to true).
 */
export async function submitForm(
  handle: string,
  payload: LeadSubmissionPayload | ProtocolSubmissionPayload,
  token?: string | null,
  memberIntake = false,
): Promise<SubmitResult> {
  if (!apiConfigured()) {
    return { ok: false, message: "The API isn't configured (NEXT_PUBLIC_API_BASE_URL).", fieldErrors: {} };
  }
  let res: Response;
  try {
    res = await fetch(memberIntake && handle === LEAD_FORM ? "/api/member/intake" : apiUrl(endpoints.submitForm(handle)), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, message: "We couldn't reach the server. Check your connection and try again.", fieldErrors: {} };
  }

  const body = (await res.json().catch(() => null)) as
    | {
        token?: string;
        participant_id?: number | string;
        message?: string;
        errors?: Record<string, string[] | string>;
        requires_confirmation?: boolean;
        requires_retest_token?: boolean;
        submission_date?: string;
        retest_week_8_date?: string;
      }
    | null;
  // Checked before res.ok: the "already submitted" answer is identified by its body, not its status.
  if (body?.requires_confirmation) {
    return {
      ok: false,
      message: body.message ?? "You've already submitted.",
      fieldErrors: {},
      alreadySubmitted: {
        submissionDate: body.submission_date ?? null,
        retestDate: body.retest_week_8_date ?? null,
      },
    };
  }
  // Week-8 Retest without the signed link from the report email.
  if (res.status === 422 && body?.requires_retest_token) {
    return {
      ok: false,
      message: body.message ?? "Open your retest from the link in your report email.",
      fieldErrors: {},
      retestRequired: true,
    };
  }
  // Week-8 Retest before it opens: a 422 on `session` that carries the opening date.
  if (res.status === 422 && body?.retest_week_8_date && body.errors?.session) {
    return {
      ok: false,
      message: body.message ?? "Your retest isn't open yet.",
      fieldErrors: {},
      retestNotOpen: { retestDate: body.retest_week_8_date },
    };
  }
  if (res.ok) {
    const participantId = body?.participant_id != null ? Number(body.participant_id) : NaN;
    return {
      ok: true,
      token: typeof body?.token === "string" ? body.token : null,
      participantId: Number.isFinite(participantId) ? participantId : null,
    };
  }

  if (res.status === 422 && body?.errors) {
    const fieldErrors = Object.fromEntries(
      Object.entries(body.errors).map(([handle, messages]) => [
        handle,
        Array.isArray(messages) ? messages[0] : String(messages),
      ]),
    );
    // Laravel's generic summary says nothing; a specific one (e.g. the Week-8 opening date) does.
    const specific = body.message && body.message !== "The given data was invalid." ? body.message : null;
    return { ok: false, message: specific ?? "Please check the highlighted fields.", fieldErrors };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      message: "Your session has expired. Start again from the intake screen.",
      fieldErrors: {},
      unauthorized: true,
    };
  }
  if (res.status === 429) {
    return { ok: false, message: "Too many attempts. Please wait a minute and try again.", fieldErrors: {} };
  }
  return { ok: false, message: "We couldn't save your answers. Please try again.", fieldErrors: {} };
}

let pagesRequest: Promise<StatamicPage[] | null> | null = null;

/**
 * GET {{base_url}}api/collections/pages/entries from the browser, once per page load and shared by
 * every caller; null when it can't be had, and a failed request is tried again on the next call.
 */
export function getPages(): Promise<StatamicPage[] | null> {
  if (!apiConfigured()) return Promise.resolve(null);
  pagesRequest ??= fetch(apiUrl(endpoints.pages), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  })
    .then((res) => (res.ok ? (res.json() as Promise<{ data?: StatamicPage[] }>) : null))
    .then((body) => body?.data ?? null)
    .catch(() => null)
    .then((pages) => {
      if (!pages) pagesRequest = null;
      return pages;
    });
  return pagesRequest;
}
