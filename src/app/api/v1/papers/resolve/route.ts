import { handleResolvePaperRequest } from "@/modules/papers/resolve-handler";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleResolvePaperRequest(request);
}
