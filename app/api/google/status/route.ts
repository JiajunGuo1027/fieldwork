import { googleAction } from "../../../../lib/server/google-auth-routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return googleAction(request, "status");
}
