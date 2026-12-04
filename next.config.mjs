import { checkHosting } from "./scripts/hosting.mjs";

export default function config(phase) {
  if (phase === "phase-production-build") checkHosting(process.env);
  return {
    devIndicators: false,
    env: {
      NEXT_PUBLIC_FIELDWORK_STATIC:
        process.env.FIELDWORK_STATIC_EXPORT === "1" ? "1" : "0",
    },
    // OAuth callback query parameters contain one-time credentials.
    logging: {
      incomingRequests: { ignore: [/^\/api\/google\/callback(?:[/?]|$)/] },
    },
    // The optional static build includes the TSX workspace, without Node route handlers.
    ...(process.env.FIELDWORK_STATIC_EXPORT === "1"
      ? { output: "export", pageExtensions: ["tsx", "jsx"] }
      : {}),
  };
}
