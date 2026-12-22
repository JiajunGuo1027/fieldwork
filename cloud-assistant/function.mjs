import { portal, qaSite } from "../lib/portal.mjs";
export default (request, context) => {
  const siteId = context.site?.id;
  if (siteId === qaSite)
    return portal(request, siteId, Netlify.env.get("FW_QA_SESSION"), "qa-preview");
  return portal(
    request,
    siteId,
    Netlify.env.get("FW_ASSISTANT_SESSION"),
    Netlify.env.get("FW_ASSISTANT_CONTEXT"),
  );
};
export const config = {
  rateLimit: {
    action: "rate_limit",
    aggregateBy: ["ip", "domain"],
    windowSize: 60,
    windowLimit: 24,
  },
};
