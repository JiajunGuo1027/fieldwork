import { checkHosting } from "./scripts/hosting.mjs";

export default function config(phase) {
  if (phase === "phase-production-build") checkHosting(process.env);
  return {
    devIndicators: false,
    ...(process.env.FIELDWORK_STATIC_EXPORT === "1" ? { output: "export" } : {}),
  };
}
