// Build-time checks only. Never echo a credential, URL or environment dump.
const qaRef = "mfpaslmieuhdradwvynv";
const productionRef = "mwqbkkzzgxjoddhlfzhc";

export function checkHosting(env) {
  const netlify = env.NETLIFY === "true";
  if (!netlify && env.VERCEL !== "1") return;
  const context = netlify ? env.CONTEXT : env.VERCEL_ENV;
  const branch = netlify ? env.BRANCH : env.VERCEL_GIT_COMMIT_REF;
  const production = context === "production";
  const previews = netlify ? ["deploy-preview", "branch-deploy"] : ["preview"];
  if (!production && !previews.includes(context))
    throw Error("Unrecognized hosted build context.");
  if (production && branch !== "production")
    throw Error("Production requires the production Git branch.");

  const ref = production ? productionRef : qaRef;
  if (env.NEXT_PUBLIC_SUPABASE_URL !== "https://" + ref + ".supabase.co")
    throw Error("Supabase endpoint does not match the deploy context.");
  if (
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(
      env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
    )
  )
    throw Error("The browser requires a Supabase publishable key.");
  if (env.FIELDWORK_STATIC_EXPORT === "1")
    throw Error("The hosted release uses standard Next.js output.");
  // Runtime-only variables might not be present during a build. If the
  // hosting plan also exposes them to builds, fail closed on context drift.
  if (
    (env.NEXT_PUBLIC_FIELDWORK_ASSISTANT && (!production || env.NEXT_PUBLIC_FIELDWORK_ASSISTANT !== "production")) ||
    (env.FIELDWORK_ASSISTANT_ENV && (!production || env.FIELDWORK_ASSISTANT_ENV !== "production")) ||
    (env.FIELDWORK_ASSISTANT_ORIGIN && (production
      ? env.FIELDWORK_ASSISTANT_ORIGIN !== "https://fieldwork-personal-beta.netlify.app"
      : !/^https:\/\/[a-z0-9-]+\.netlify\.app$/.test(env.FIELDWORK_ASSISTANT_ORIGIN) ||
        env.FIELDWORK_ASSISTANT_ORIGIN === "https://fieldwork-personal-beta.netlify.app"))
  )
    throw Error("Assistant origin does not match this environment.");
  const provider = [
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_TOKEN_ENCRYPTION_KEY",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "GOOGLE_REDIRECT_URI",
  ];
  if (
    !production &&
    (env.FIELDWORK_GOOGLE_ENV === "production" || provider.some((k) => env[k]))
  )
    throw Error(
      "Hosted previews must not receive calendar backend credentials.",
    );
  if (
    production &&
    ((env.FIELDWORK_GOOGLE_ENV && env.FIELDWORK_GOOGLE_ENV !== "production") ||
      (env.GOOGLE_REDIRECT_URI &&
        env.GOOGLE_REDIRECT_URI !==
          "https://fieldwork-personal-beta.netlify.app/api/google/callback"))
  )
    throw Error("Calendar configuration does not match the production site.");
  for (const [name, value] of Object.entries(env)) {
    if (
      name.startsWith("NEXT_PUBLIC_") &&
      (/PASSWORD|SECRET|SERVICE_ROLE|PRIVATE_KEY|ACCESS_TOKEN|REFRESH_TOKEN|ENCRYPTION_KEY|DATABASE_URL/i.test(
        name,
      ) ||
        /^(?:GOCSPX-|1\/\/[A-Za-z0-9_-]+|ya29\.|sb_secret_|sbp_|postgres(?:ql)?:\/\/|-----BEGIN .*PRIVATE KEY)/.test(
          value ?? "",
        ))
    )
      throw Error("A private credential appears in the public environment.");
  }
}
