import { googleAction } from "../../../../lib/server/google-auth-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return googleAction(request, "connect-sync");
}
