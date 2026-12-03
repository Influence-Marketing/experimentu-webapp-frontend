// Double-checks on protocol readings: values inside the allowed range that are still unlikely, and
// look like the usual slips at a station or at home. A height of 5 ft 4 in typed as 54, a grip read
// in pounds, minutes a week entered as minutes a day, an HRV reading the score would set aside.
// They never refuse a value: the person entering it fixes it (often with one tap) or confirms it is
// right, and only then can the protocol be saved. Each rule is here because the slip it catches
// changes a score; values that are capped (fiber servings) or not scored (resting heart rate) are
// left alone. Nothing here works out points; the HRV and sit-to-stand age lines come from the
// backend's scoring config (GET api/scoring-config), so the two never disagree.
import { feetAndInches, measureUnit, ratioHalfUp } from "./protocols";
import type { DomainId, DomainInputState, MeasureUnit, Sex } from "./types";

export type Check = {
  /** The rule and the readings it looked at: a confirmation holds until one of them changes. */
  key: string;
  /** The field the note sits under. */
  field: string;
  message: string;
  /** A one-tap correction, when the likely slip is clear. */
  fix?: { label: string; patch: DomainInputState };
};

/** HRV rows of the scoring config: [age_max, p2, just_below_from, in_range_from, in_range_to, retake_above]. */
export type HrvTable = Partial<Record<Sex, (number | null)[][]>>;
/** Sit-to-stand rows of the scoring config: [age_max, p10, p25, p75]. */
export type StsTable = Partial<Record<Sex, number[][]>>;

export type CheckContext = {
  age: number | null;
  sex: Sex | null;
  /** From GET api/scoring-config; without it the HRV re-take prompt is skipped. */
  hrv?: HrvTable | null;
  /** From GET api/scoring-config; without it a sit-to-stand count is queried only over 30. */
  sts?: StsTable | null;
  /** At a Week-8 retest: this protocol's Baseline answers (GET api/form/progress), to check readings that don't change. */
  baseline?: DomainInputState | null;
};

/** The guest's row of an age table (first column age_max), if the table and the guest's age and sex are known. */
function ageRow<T extends (number | null)[]>(table: Partial<Record<Sex, T[]>> | null | undefined, ctx: CheckContext): T | undefined {
  if (ctx.age === null || !ctx.sex) return undefined;
  return table?.[ctx.sex]?.find((r) => typeof r[0] === "number" && ctx.age! <= r[0]);
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** 6.5, 7, 28.1: one decimal at most, no trailing zero. */
const show = (n: number) => String(Math.round(n * 10) / 10);
/** HRV milliseconds as the seconds typed on the screen: 80 → "0.08". */
const seconds = (ms: number) => String(Number((ms / 1000).toFixed(4)));
const LB_TO_KG = 0.45359237;
/** Pounds to kilograms on the grip field's half-kilogram step. */
const lbToKg = (lb: number) => Math.round(lb * LB_TO_KG * 2) / 2;
const toCm = (value: number, unit: MeasureUnit) => (unit === "cm" ? value : value * 2.54);
/** A height in its own unit, and in feet and inches: "64 in (5 ft 4 in)", "162 cm (about 5 ft 4 in)". */
const describeHeight = (value: number, unit: MeasureUnit) =>
  unit === "cm" ? `${show(value)} cm (about ${feetAndInches(value / 2.54)})` : `${show(value)} in (${feetAndInches(value)})`;

function nervous(i: DomainInputState, ctx: CheckContext): Check[] {
  const out: Check[] = [];
  const hrv = num(i.hrv_ms);
  // The re-take lines are the score's own: above the line the area is set aside as not scored, under
  // the 2nd percentile it scores "needs attention". Both are best caught while the strap is still on.
  const row = ageRow(ctx.hrv, ctx);
  if (hrv !== null && !i.hr_not_scored && row) {
    const [, p2, , , , retake] = row;
    const ms = Math.round(hrv); // the backend rounds HRV to a whole millisecond, halves up
    const who = `${ctx.sex === "M" ? "men" : "women"} aged ${ctx.age}`;
    if (typeof retake === "number" && ms > retake) {
      out.push({
        key: `hrv-retake:${hrv}`,
        field: "hrv_ms",
        message: `${seconds(hrv)} seconds (${show(hrv)} ms) is above ${seconds(retake)} seconds (${retake} ms), the re-take line for ${who}. A reading this high is more often an irregular rhythm or a loose strap than fitness. Take it again now; if it repeats, keep it and Nervous System will show as not scored.`,
      });
    } else if (typeof p2 === "number" && ms < p2) {
      out.push({
        key: `hrv-low:${hrv}`,
        field: "hrv_ms",
        message: `${seconds(hrv)} seconds (${show(hrv)} ms) is under ${seconds(p2)} seconds (${p2} ms), lower than 98 in 100 ${who}. Take it again now; if it repeats, keep it and it will be flagged for follow-up.`,
      });
    }
  }
  const sleep = num(i.sleep_hours);
  if (sleep !== null && (sleep < 4 || sleep > 11)) {
    out.push({
      key: `sleep:${sleep}`,
      field: "sleep_hours",
      message: `${show(sleep)} hours a night is unusually ${sleep < 4 ? "short" : "long"}. Check it is the hours actually asleep on an average night over the past month.`,
    });
  }
  return out;
}

function movement(i: DomainInputState, ctx: CheckContext): Check[] {
  const out: Check[] = [];

  const reps = num(i.full_stands_in_30_seconds);
  // Far past the top quarter for the age: at the November event every guest's count sat above it, and
  // halving the counts matched the norms, so stands were very likely counted twice (up and down).
  const p75 = ageRow(ctx.sts, ctx)?.[3];
  const tooMany = typeof p75 === "number" ? Math.round(p75 * 1.35) : 30;
  if (reps === 0 && i.used_arms !== true) {
    out.push({
      key: "sts-zero",
      field: "full_stands_in_30_seconds",
      message: "0 stands. If standing up needed a push from the arms, tick “Needed arms to stand” instead.",
    });
  } else if (reps !== null && reps > tooMany) {
    const who = `${ctx.sex === "M" ? "men" : "women"} aged ${ctx.age}`;
    out.push({
      key: `sts-high:${reps}`,
      field: "full_stands_in_30_seconds",
      message: `${reps} stands is far above what ${typeof p75 === "number" ? `${who} manage (${Math.floor(p75) + 1} already scores above average)` : "anyone manages in 30 seconds"}. Count one stand each time the guest comes up to full standing, over 30 seconds; sitting back down is not a second stand.`,
    });
  }

  // Grip: only the best squeeze is scored, so one mistyped or misread squeeze moves the score.
  const squeezes = (["grip_1", "grip_2", "grip_3"] as const)
    .map((handle) => ({ handle, kg: num(i[handle]) }))
    .filter((s): s is { handle: (typeof s)["handle"]; kg: number } => s.kg !== null)
    .sort((a, b) => b.kg - a.kg);
  if (squeezes.length && ctx.sex) {
    // Well past the strongest 1 in 4 at any age (Dodds 2014: 35 kg women, 58 kg men), and near
    // what a dynamometer showing pounds reads for an ordinary grip.
    const limit = ctx.sex === "M" ? 70 : 45;
    const [best, next] = squeezes;
    const key = `grip:${squeezes.map((s) => `${s.handle}=${s.kg}`).join(",")}`;
    if (squeezes.every((s) => s.kg > limit)) {
      out.push({
        key: `${key}:lb`,
        field: best.handle,
        message: `${show(best.kg)} kg is very strong for a ${ctx.sex === "M" ? "man" : "woman"}. If the dynamometer was showing pounds, that is ${show(lbToKg(best.kg))} kg.`,
        fix: { label: "Convert from pounds", patch: Object.fromEntries(squeezes.map((s) => [s.handle, lbToKg(s.kg)])) },
      });
    } else if (next && best.kg >= next.kg * 1.4 && best.kg - next.kg >= 6) {
      const pounds = best.kg > limit && Math.abs(lbToKg(best.kg) - next.kg) <= 5;
      out.push({
        key: `${key}:spread`,
        field: best.handle,
        message: `The best squeeze, ${show(best.kg)} kg, is far above the next, ${show(next.kg)} kg, and only the best is scored. Check it was typed right${pounds ? ` (in pounds it would be ${show(lbToKg(best.kg))} kg)` : ""}.`,
        fix: pounds ? { label: "Convert this one from pounds", patch: { [best.handle]: lbToKg(best.kg) } } : undefined,
      });
    }
  }

  // Activity: days × minutes makes the weekly minutes, so a 0 on either side, or a weekly total in
  // the per-day box, changes the points.
  const days = num(i.activity_days);
  const minutes = num(i.activity_minutes);
  if (days !== null && minutes !== null) {
    if (days === 0 && minutes > 0) {
      out.push({
        key: `activity-days:${minutes}`,
        field: "activity_days",
        message: `${show(minutes)} minutes are entered but 0 days, so they count as no exercise. Enter the days a week too.`,
      });
    } else if (days > 0 && minutes === 0) {
      out.push({
        key: `activity-minutes:${days}`,
        field: "activity_minutes",
        message: `${show(days)} days are entered but 0 minutes, so they count as no exercise. Enter the minutes on those days.`,
      });
    } else if (minutes > 120) {
      const perDay = Math.round(minutes / days / 5) * 5;
      out.push({
        key: `activity-weekly:${days}:${minutes}`,
        field: "activity_minutes",
        message: `${show(minutes)} minutes on each of ${show(days)} days is ${show((days * minutes) / 60)} hours a week. This box is minutes a day, not a week.`,
        fix: days > 1 && perDay >= 5 ? { label: `Use ${perDay} a day`, patch: { activity_minutes: perDay } } : undefined,
      });
    }
  }
  return out;
}

function metabolism(i: DomainInputState, ctx: CheckContext): Check[] {
  const out: Check[] = [];
  const unit = measureUnit(i);
  const waist = num(i.waist_at_navel);
  const height = num(i.height);
  const key = `${unit}:${waist}:${height}`;

  // At a retest, height should match Baseline: an adult's height doesn't change in weeks, and a
  // different one moves waist ÷ height (and so the score) with no change in the waist. More than
  // 2.5 cm (an inch) apart is queried, with the Baseline height in this session's unit one tap away.
  const base = ctx.baseline ? num(ctx.baseline.height) : null;
  let offBaseline = false;
  if (height !== null && base !== null) {
    const baseUnit = measureUnit(ctx.baseline!);
    if (Math.abs(toCm(height, unit) - toCm(base, baseUnit)) > 2.5) {
      offBaseline = true;
      const same = baseUnit === unit ? base : unit === "cm" ? Math.round(base * 2.54) : Math.round((base / 2.54) * 2) / 2;
      out.push({
        key: `height-baseline:${key}:${base}${baseUnit}`,
        field: "height",
        message: `At Baseline the height was ${describeHeight(base, baseUnit)}. Adult height doesn't change between visits, and a different height changes waist ÷ height on its own. Use the Baseline height, unless it was measured wrong then.`,
        fix: { label: `Use ${show(same)} ${unit}`, patch: { height: same } },
      });
    }
  }

  if (height !== null && !offBaseline) {
    if (unit === "in" && height < 58) {
      // 5 ft 0 in to 5 ft 7 in typed as 50 to 57; anything else this short is only queried.
      const meant = height >= 50 && Number.isInteger(height) ? 60 + (height - 50) : null;
      out.push({
        key: `height-short:${key}`,
        field: "height",
        message: `${show(height)} in is ${feetAndInches(height)}.${meant ? ` If the height is 5 ft ${height - 50} in, that is ${meant} in.` : " Check it is the height in inches (5 ft 4 in is 64 in)."}`,
        fix: meant ? { label: `Use ${meant} in`, patch: { height: meant } } : undefined,
      });
    } else if (unit === "in" && height > 78) {
      out.push({ key: `height-tall:${key}`, field: "height", message: `${show(height)} in is ${feetAndInches(height)}. Check the height.` });
    } else if (unit === "cm" && (height < 140 || height > 200)) {
      out.push({
        key: `height-cm:${key}`,
        field: "height",
        message: `${show(height)} cm is about ${feetAndInches(height / 2.54)}. Check the height is in centimetres.`,
      });
    }
  }

  // Waist and height in different units (a waist in centimetres with height in inches) gives a
  // ratio no adult has.
  const ratio = waist !== null && height !== null ? ratioHalfUp(waist, height) : null;
  if (ratio !== null && (Number(ratio) < 0.35 || Number(ratio) > 0.8)) {
    out.push({
      key: `whtr:${key}`,
      field: "waist_at_navel",
      message: `Waist ÷ height comes to ${ratio}, outside what adults measure (about 0.35 to 0.80). Check the waist and the height are both in ${unit === "cm" ? "centimetres" : "inches"}.`,
    });
  }
  return out;
}

function evidence(i: DomainInputState, ctx: CheckContext): Check[] {
  const pct = num(i.body_fat_percentage);
  if (pct === null || !ctx.sex) return [];
  const [low, high] = ctx.sex === "M" ? [4, 45] : [10, 55];
  if (pct >= low && pct <= high) return [];
  return [
    {
      key: `bodyfat:${pct}`,
      field: "body_fat_percentage",
      message: `${show(pct)}% is very ${pct < low ? "low" : "high"} for a ${ctx.sex === "M" ? "man" : "woman"}. Check it is the body fat percentage (PBF) from the scan, not the body fat mass in kilograms or pounds.`,
    },
  ];
}

/**
 * The double-checks a protocol's readings raise. A protocol marked "not scored" raises none: its
 * readings are set aside. Nervous System's reason covers only the heart reading, so sleep is still checked.
 */
export function plausibilityChecks(protocol: { id: DomainId; notScored?: string }, inputs: DomainInputState, ctx: CheckContext): Check[] {
  if (protocol.id !== "nervous" && protocol.notScored && inputs[protocol.notScored]) return [];
  switch (protocol.id) {
    case "nervous":
      return nervous(inputs, ctx);
    case "movement":
      return movement(inputs, ctx);
    case "metabolism":
      return metabolism(inputs, ctx);
    case "evidence":
      return evidence(inputs, ctx);
    default:
      return [];
  }
}

/** At a Week-8 retest, the Baseline reading shown under a field whose value shouldn't change (height). */
export function baselineHints(protocol: { id: DomainId }, baseline: DomainInputState | null | undefined): Record<string, string> {
  const height = protocol.id === "metabolism" && baseline ? num(baseline.height) : null;
  return height === null ? {} : { height: `At Baseline: ${describeHeight(height, measureUnit(baseline!))}` };
}

/**
 * The age on a Week-8 intake against the age at Baseline (from the retest link): it can only be the
 * same or a year more. HRV, sit-to-stand, grip and body fat are banded by age, so a slip here moves
 * those results with nothing having changed.
 */
export function retestAgeCheck(age: number | null, baselineAge: number | null | undefined): Check | null {
  if (age === null || !Number.isFinite(age) || typeof baselineAge !== "number") return null;
  if (age >= baselineAge && age <= baselineAge + 1) return null;
  return {
    key: `age:${age}:${baselineAge}`,
    field: "age",
    message: `You were ${baselineAge} at your Baseline, so you’re ${baselineAge} or ${baselineAge + 1} now. HRV, sit-to-stand, grip and body fat are compared with ranges for your age, so a different age would move those results on its own.`,
    fix: { label: `Use ${baselineAge}`, patch: { age: baselineAge } },
  };
}
