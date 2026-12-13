import { handleAssistant } from "../../../lib/server/assistant-web";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function POST(req: Request) {
  return handleAssistant(req, {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    enabled: process.env.NEXT_PUBLIC_FIELDWORK_ASSISTANT,
    deployment: process.env.FIELDWORK_ASSISTANT_ENV,
    origin: process.env.FIELDWORK_ASSISTANT_ORIGIN,
  });
}
