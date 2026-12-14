import { portal } from "../lib/portal.mjs";
export default (request, context) =>
  portal(
    request,
    context.site?.id,
    Netlify.env.get("FW_ASSISTANT_SESSION"),
    Netlify.env.get("FW_ASSISTANT_CONTEXT"),
  );
export const config = {
  rateLimit: {
    action: "rate_limit",
    aggregateBy: ["ip", "domain"],
    windowSize: 60,
    windowLimit: 24,
  },
};
