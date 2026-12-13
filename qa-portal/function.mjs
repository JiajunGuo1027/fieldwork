import { portal } from "../lib/portal.mjs";
export default (request, context) =>
  portal(request, context.site?.id, Netlify.env.get("FW_QA_SESSION"));
export const config = {
  rateLimit: {
    action: "rate_limit",
    aggregateBy: ["ip", "domain"],
    windowSize: 60,
    windowLimit: 24,
  },
};
