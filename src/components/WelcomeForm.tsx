"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { leadFieldByHandle, toLeadPayload } from "@/lib/api/mappers";
import { captureAttribution } from "@/lib/attribution";
import { isKiosk } from "@/lib/kiosk";
import { memberSignInHref } from "@/lib/member-navigation";
import { checkRetest, LEAD_FORM, requestRetestLink, submitForm } from "@/lib/api/statamic";
import { retestAgeCheck } from "@/lib/checks";
import { intakeComplete, isEmail } from "@/lib/storage";
import { CheckNote } from "./CheckNote";
import { PageDialog, type LegalPageSlug } from "./PageDialog";
import { RecaptchaCheckbox, type RecaptchaHandle } from "./RecaptchaCheckbox";
import { retestNotice, SubmissionNoticeDialog, type SubmissionNotice } from "./SubmissionNoticeDialog";
import { TextCaptcha } from "./TextCaptcha";
import { useContent } from "./ContentProvider";
import { useFlow } from "./FlowProvider";
import { FieldLabel } from "./ui/FieldLabel";
import { NumberField } from "./ui/NumberField";
import { SegToggle } from "./ui/SegToggle";
import type { Participant, Phase, Sex } from "@/lib/types";

type FieldErrors = Partial<Record<keyof Participant, string>>;

/** The Week-8 retest check for one email: "closed" when it can't start now, "unreachable" when it couldn't be asked. */
type RetestCheckState = {
  email: string;
  status: "checking" | "open" | "closed" | "unreachable";
  /** Open, but the email alone won't start it: the guest needs the link we email them. */
  linkRequired?: boolean;
};

/** "Email me my retest link" for one email: sending, sent (to the masked address), or the API's refusal. */
type RetestLinkState = { email: string; status: "sending" | "sent" | "failed"; message: string };

const emailKey = (email: string) => email.trim().toLowerCase();

// Google reCAPTCHA v2 site key; without one the lead form uses the built-in TextCaptcha instead.
const RECAPTCHA_SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY ?? "";

function FieldError({ message }: { message?: string }) {
  return message ? <p className="field-error">{message}</p> : null;
}

/** The star after a consent the guest must give; the checkbox's `required` says so to screen readers. */
function RequiredMark({ required }: { required: boolean }) {
  return required ? (
    <span className="required-mark" aria-hidden="true">
      *
    </span>
  ) : null;
}

/**
 * CMS copy with one phrase turned into a link button. The button sits inside the consent's label, so
 * its click must not also tick the checkbox. Copy without the phrase shows as plain text.
 */
function LinkedPhrase({ text, phrase, onOpen }: { text: string; phrase: RegExp; onOpen: () => void }) {
  const match = phrase.exec(text);
  if (!match) return <>{text}</>;
  const end = match.index + match[0].length;
  return (
    <>
      {text.slice(0, match.index)}
      <button
        type="button"
        className="inline-link"
        onClick={(e) => {
          e.preventDefault();
          onOpen();
        }}
      >
        {match[0]}
      </button>
      {text.slice(end)}
    </>
  );
}

/** The intake's headline and protocol strip. Static, so it renders on the server, before the saved flow loads. */
export function WelcomeHero() {
  const { config } = useContent();
  return (
    <>
      <div className="welcome-hero">
        <span className="u-glyph rise" style={{ "--i": 0 }}>
          U.
        </span>
        <h1 className="rise" style={{ "--i": 1 }}>
          Advice is cheap.
          <br />
          <em>Evidence</em> is yours.
        </h1>
        <p className="lede rise" style={{ "--i": 2 }}>
          Five measurements. Five minutes. One number that marks where your experiment begins — and what
          to measure again.
        </p>
      </div>
      <div className="protocol-strip rise" style={{ "--i": 3 }}>
        {config.protocols.map((d) => (
          <div key={d.id} className="chip" style={{ "--chip-color": `var(--${d.color}-deep)` }}>
            <span className="n">{d.numeral}</span>
            <span className="t">{d.name.split(" ")[0]}</span>
          </div>
        ))}
      </div>
    </>
  );
}

export function WelcomeForm() {
  const router = useRouter();
  const { config, leadForm } = useContent();
  const { flow, member, memberError, memberSignInAvailable, ready: flowReady, setParticipant, markSubmitted } = useFlow();
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<SubmissionNotice | null>(null);
  const [openPage, setOpenPage] = useState<LegalPageSlug | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaPassed, setCaptchaPassed] = useState(false);
  const [retestCheck, setRetestCheck] = useState<RetestCheckState | null>(null);
  const [retestLink, setRetestLink] = useState<RetestLinkState | null>(null);
  /** The key of the age check the guest ticked as correct (lib/checks: a changed age asks again). */
  const [ageConfirmed, setAgeConfirmed] = useState<string | null>(null);
  const latestCheck = useRef<string | null>(null);
  const captcha = useRef<RecaptchaHandle>(null);
  const p = flow.participant;
  const kiosk = isKiosk();
  const viaRetestLink = flow.retestToken != null;
  // A Week-8 retest picked here, not opened from the email link, starts only once the API says it's
  // open for the email typed; the link was already checked on its own page.
  const needsRetestCheck = p.phase === "week8" && !viaRetestLink;
  const check = retestCheck?.email === emailKey(p.email) ? retestCheck : null;
  // With the retest link required (a control-panel setting), a retest picked here can't start from the
  // email alone: the guest asks for the link by email and opens the retest from it.
  const needsLink = needsRetestCheck && check?.status === "open" && check.linkRequired === true;
  const link = retestLink?.email === emailKey(p.email) ? retestLink : null;
  // A Week-8 age against the Baseline age the retest link brought: the same, or a year more.
  const ageCheck = p.phase === "week8" ? retestAgeCheck(p.age, flow.retestBaselineAge) : null;
  const ageOk = !ageCheck || ageConfirmed === ageCheck.key;
  const ready =
    flowReady && !memberError &&
    intakeComplete(p) &&
    ageOk &&
    (!needsRetestCheck || (check?.status === "open" && !needsLink)) &&
    (RECAPTCHA_SITE_KEY ? captchaToken != null : captchaPassed);

  // Asks the API whether this email's Week-8 retest is open, every time it's called; any other answer
  // shows in the notice dialog.
  const checkWeek8 = async (email: string) => {
    const key = emailKey(email);
    if (!isEmail(key)) return;
    latestCheck.current = key;
    setRetestCheck({ email: key, status: "checking" });
    const result = await checkRetest(key);
    // A newer email was asked about in the meantime.
    if (latestCheck.current !== key) return;
    if (result.ok) {
      setRetestCheck({ email: key, status: "open", linkRequired: result.retest.link_required === true });
      return;
    }
    setRetestCheck({ email: key, status: result.reason === "unreachable" ? "unreachable" : "closed" });
    setNotice(retestNotice(result));
  };

  // Emails the guest their retest link, to the address on file for the email typed.
  const emailRetestLink = async () => {
    const key = emailKey(p.email);
    if (!isEmail(key)) return;
    setRetestLink({ email: key, status: "sending", message: "" });
    const result = await requestRetestLink(key);
    setRetestLink(
      result.ok
        ? { email: key, status: "sent", message: `We've emailed your retest link${result.to ? ` to ${result.to}` : ""}. Open it to start your retest.` }
        : { email: key, status: "failed", message: result.message },
    );
  };

  // Back on the intake mid-session (e.g. from Protocol I) with a Week-8 email already in: check it again.
  useEffect(() => {
    if (flowReady && needsRetestCheck) void checkWeek8(p.email);
    // Once the saved flow is loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flowReady]);

  const week8Hint =
    check?.status === "checking"
      ? "Checking your retest…"
      : needsLink
        ? "Your retest is open. It starts from a private link, sent to your email so only you can open it."
        : check?.status === "open"
        ? "Your retest is open."
        : check?.status === "closed"
          ? "The retest isn't available for this email yet."
          : check?.status === "unreachable"
            ? "We couldn't check your retest. Leave the email field to try again."
            : "Enter the email you used for your baseline to check your retest.";

  // Keep the arrival URL's UTM / referrer / event from the first visit, before any navigation drops them.
  useEffect(() => {
    captureAttribution();
  }, []);
  const firstProtocol = config.protocols[0];
  const target = "/protocol/1";

  const update = (patch: Partial<Participant>) => {
    setParticipant(patch);
    setFieldErrors((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(patch)) delete next[key as keyof Participant];
      return next;
    });
  };

  // `retestConfirmed` resends after the "already submitted" popup, telling the API to go ahead.
  const begin = async (retestConfirmed = false) => {
    if (!flowReady || memberError) return;
    // First-touch UTM / referrer / event ride along, as does the retest link's token.
    const payload = toLeadPayload(p, {
      ...captureAttribution(),
      ...(flow.retestToken ? { retest_token: flow.retestToken } : {}),
    });
    const key = JSON.stringify(payload);
    setSubmitting(true);
    setFormError(null);
    setFieldErrors({});
    // The token rides along but stays out of `key`, which only says who the lead was for.
    const result = await submitForm(LEAD_FORM, {
      ...payload,
      ...(retestConfirmed ? { retest_confirmed: true } : {}),
      ...(captchaToken ? { recaptcha_token: captchaToken } : {}),
    }, null, Boolean(member));
    setSubmitting(false);
    if (!result.ok) {
      // A token the API turned down can't be used again: the guest ticks the box afresh.
      if (result.fieldErrors.recaptcha_token) captcha.current?.reset();
      if (result.alreadySubmitted) {
        setNotice({ kind: "already-submitted", message: result.message, ...result.alreadySubmitted });
        return;
      }
      if (result.retestRequired) {
        setFormError(result.message);
        return;
      }
      if (result.retestNotOpen) {
        setNotice({
          kind: "retest-not-open",
          message: result.message,
          submissionDate: null,
          retestDate: result.retestNotOpen.retestDate,
        });
        return;
      }
      const mapped: FieldErrors = {};
      for (const [handle, message] of Object.entries(result.fieldErrors)) {
        const field = leadFieldByHandle[handle];
        // Don't repeat under the field what the banner already says.
        if (field && message !== result.message) mapped[field] = message;
      }
      setFieldErrors(mapped);
      setFormError(
        Object.keys(mapped).length ? result.message : (Object.values(result.fieldErrors)[0] ?? result.message),
      );
      return;
    }
    markSubmitted(LEAD_FORM, key, { token: result.token, participantId: result.participantId });
    router.push(target);
  };

  if (!flowReady) return <p role="status">Loading your assessment…</p>;
  if (memberError) return <div role="alert"><p>We couldn’t check your member session.</p><a href={memberSignInHref(flow.retestToken)}>Reconnect your member account →</a></div>;
  return (
    <div>
      {member ? <p className="field-hint">Signed in as {member.email}. Your assessment is linked to your member account.</p> : memberSignInAvailable && !kiosk ? <p className="field-hint">Already an Experiment U member? <a href={memberSignInHref(flow.retestToken)}>Continue with your member sign-in →</a></p> : null}
      <div className="rise" style={{ "--i": 4 }}>
        <div className="field-block phase-select">
          <span className="field-label" id="lead-session-label">
            {leadForm.session.label}
          </span>
          <SegToggle
            options={["baseline", "week8"] as Phase[]}
            labels={[leadForm.session.baselineLabel, leadForm.session.week8Label]}
            value={viaRetestLink ? "week8" : p.phase}
            onChange={(phase) => {
              update({ phase });
              if (phase === "week8") void checkWeek8(p.email);
            }}
            disabled={viaRetestLink}
            ariaLabel={leadForm.session.label}
          />
          {viaRetestLink ? (
            <p className="field-hint">
              Your retest is open from your personal link.{p.email ? "" : " Enter the email you used for your baseline."}
            </p>
          ) : p.phase === "week8" ? (
            <p className="field-hint" aria-live="polite">
              {week8Hint}
            </p>
          ) : null}
          {needsLink ? (
            <div className="retest-link-request">
              <button type="button" className="ghost-btn" disabled={link?.status === "sending"} onClick={emailRetestLink}>
                {link?.status === "sending" ? "Sending…" : link?.status === "sent" ? "Email it again" : "Email me my retest link"}
              </button>
              {link && link.status !== "sending" ? (
                <p className={link.status === "sent" ? "field-hint" : "field-error"} role="status">
                  {link.message}
                </p>
              ) : null}
            </div>
          ) : null}
          <FieldError message={fieldErrors.phase} />
        </div>
        <div className="field-block">
          <FieldLabel label={leadForm.firstName.label} opt={leadForm.firstName.opt} htmlFor="lead-first-name" />
          <input
            id="lead-first-name"
            className="text-input"
            type="text"
            autoComplete={kiosk ? "off" : "given-name"}
            aria-invalid={Boolean(fieldErrors.firstName) || undefined}
            placeholder={leadForm.firstName.placeholder}
            maxLength={leadForm.firstName.maxLength}
            value={p.firstName}
            onChange={(e) => update({ firstName: e.target.value })}
          />
          <FieldError message={fieldErrors.firstName} />
        </div>
        <div className="field-block">
          <FieldLabel label={leadForm.email.label} opt={leadForm.email.opt} htmlFor="lead-email" />
          <input
            id="lead-email"
            className="text-input"
            type="email"
            inputMode="email"
            aria-invalid={Boolean(fieldErrors.email) || undefined}
            autoComplete={kiosk ? "off" : "email"}
            placeholder={leadForm.email.placeholder}
            maxLength={leadForm.email.maxLength}
            value={p.email}
            readOnly={Boolean(member)}
            onChange={(e) => update({ email: e.target.value })}
            onBlur={(e) => {
              if (needsRetestCheck) void checkWeek8(e.target.value);
            }}
          />
          <FieldError message={fieldErrors.email} />
        </div>
        <div className="field-block">
          <FieldLabel label={leadForm.age.label} opt={leadForm.age.opt} htmlFor="lead-age" />
          <NumberField
            id="lead-age"
            value={p.age}
            onChange={(age) => update({ age })}
            min={18}
            max={105}
            unit="yrs"
            placeholder={leadForm.age.placeholder}
            ariaLabel="Age in years"
          />
          <FieldError message={fieldErrors.age} />
          {ageCheck ? (
            <CheckNote
              check={ageCheck}
              confirmed={ageConfirmed === ageCheck.key}
              onConfirm={(key, yes) => setAgeConfirmed(yes ? key : null)}
              onFix={(patch) => update({ age: typeof patch.age === "number" ? patch.age : p.age })}
            />
          ) : null}
        </div>
        <div className="field-block">
          <span className="field-label" id="lead-sex-label">
            {leadForm.sex.label}
          </span>
          <SegToggle
            options={leadForm.sex.options.map((o) => o.key) as Sex[]}
            labels={leadForm.sex.options.map((o) => o.label)}
            value={p.sex ?? ("" as Sex)}
            onChange={(sex) => update({ sex })}
            ariaLabel={leadForm.sex.label}
          />
          {leadForm.sex.note ? <p className="field-hint">{leadForm.sex.note}</p> : null}
          <FieldError message={fieldErrors.sex} />
        </div>
        <div className="field-block">
          <FieldLabel label={leadForm.fearWord.label} opt={leadForm.fearWord.opt} htmlFor="lead-fear-word" />
          <input
            id="lead-fear-word"
            className="text-input"
            type="text"
            autoComplete="off"
            aria-invalid={Boolean(fieldErrors.fearWord) || undefined}
            placeholder={leadForm.fearWord.placeholder}
            maxLength={leadForm.fearWord.maxLength}
            value={p.fearWord}
            onChange={(e) => update({ fearWord: e.target.value.split(/\s+/)[0] || "" })}
          />
          {leadForm.fearWord.note ? <p className="fear-note">{leadForm.fearWord.note}</p> : null}
          <FieldError message={fieldErrors.fearWord} />
        </div>
        <div className="field-block consents">
          <label className="consent-check">
            <input
              type="checkbox"
              required={leadForm.marketingOptIn.required}
              checked={p.marketingOptIn === true}
              onChange={(e) => update({ marketingOptIn: e.target.checked })}
            />
            <span>
              {leadForm.marketingOptIn.text}
              <RequiredMark required={leadForm.marketingOptIn.required} />
            </span>
          </label>
          <FieldError message={fieldErrors.marketingOptIn} />
          <label className="consent-check">
            <input
              type="checkbox"
              required={leadForm.dataConsent.required}
              checked={p.dataConsent === true}
              onChange={(e) => update({ dataConsent: e.target.checked })}
            />
            <span>
              <LinkedPhrase
                text={leadForm.dataConsent.text}
                phrase={/health data collection/i}
                onOpen={() => setOpenPage("health-data-collection")}
              />
              <RequiredMark required={leadForm.dataConsent.required} />
            </span>
          </label>
          <FieldError message={fieldErrors.dataConsent} />
        </div>
        {RECAPTCHA_SITE_KEY ? (
          <RecaptchaCheckbox ref={captcha} siteKey={RECAPTCHA_SITE_KEY} onChange={setCaptchaToken} />
        ) : (
          <TextCaptcha onChange={setCaptchaPassed} />
        )}
        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : !ageOk ? (
          <p className="form-warning" role="status">
            Check your age above: fix it, or tick “It’s correct as entered”.
          </p>
        ) : null}
        <div className="btn-row">
          <button type="button" className="primary-btn" disabled={!ready || submitting} onClick={() => begin()}>
            {submitting ? "Saving…" : `Begin Protocol ${firstProtocol.numeral}`}
          </button>
        </div>
      </div>
      <PageDialog slug={openPage} onClose={() => setOpenPage(null)} />
      <SubmissionNoticeDialog
        notice={notice}
        onClose={() => setNotice(null)}
        onContinue={() => begin(true)}
      />
    </div>
  );
}
