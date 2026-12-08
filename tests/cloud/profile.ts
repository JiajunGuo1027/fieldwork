import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Read only the explicitly selected QA profile. The host and client key for
// the disposable web server and test clients come from the same profile.
export function loadQA() {
  const regression = process.env.FIELDWORK_QA_PAIR === "regression";
  const profile = parseEnv(
    readFileSync(
      regression ? ".env.fieldwork-qa-regression" : ".env.fieldwork-qa",
      "utf8",
    ),
  );
  const ref = profile.FIELDWORK_QA_PROJECT_REF;
  if (
    ref !== "mfpaslmieuhdradwvynv" ||
    profile.FIELDWORK_QA_URL !== `https://${ref}.supabase.co`
  ) {
    throw Error(
      "Set the dedicated QA project reference and its exact https://<ref>.supabase.co URL in .env.fieldwork-qa.",
    );
  }
  if (
    !profile.FIELDWORK_QA_PUBLIC_KEY ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(
      profile.FIELDWORK_QA_PUBLIC_KEY ?? "",
    )
  ) {
    throw Error("The QA project requires its publishable client key.");
  }
  for (const label of ["A", "B"]) {
    if (
      profile["FIELDWORK_QA_EMAIL_" + label] !==
        "fieldwork-qa-" +
          (regression ? "regression-" : "") +
          label.toLowerCase() +
          "@example.test" ||
      !profile["FIELDWORK_QA_PASSWORD_" + label]
    ) {
      throw Error(
        "Configure both dedicated confirmed QA users in the local QA profile.",
      );
    }
  }
  if (profile.FIELDWORK_QA_EMAIL_A === profile.FIELDWORK_QA_EMAIL_B)
    throw Error("Two distinct test accounts are required.");
  return {
    url: profile.FIELDWORK_QA_URL,
    key: profile.FIELDWORK_QA_PUBLIC_KEY,
    credentials: (who: "A" | "B") => ({
      email: profile["FIELDWORK_QA_EMAIL_" + who]!,
      password: profile["FIELDWORK_QA_PASSWORD_" + who]!,
    }),
  };
}
