import { familiarCard } from "@/lib/cards";
import { isValidFid } from "@/lib/familiar";
import { fidParam, personaOf } from "@/lib/share";

export async function GET(_req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const fid = fidParam((await params).fid);
  if (!isValidFid(fid)) return new Response("Not found", { status: 404 });
  return familiarCard(fid, await personaOf(fid));
}
