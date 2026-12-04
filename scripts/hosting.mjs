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
