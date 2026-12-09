import { duelCard, familiarCard } from "@/lib/cards";
import { isValidFid } from "@/lib/familiar";
import { fidParam, personaOf } from "@/lib/share";

export async function GET(_req: Request, { params }: { params: Promise<{ a: string; b: string }> }) {
  const { a, b } = await params;
  const fa = fidParam(a);
  const fb = fidParam(b);
  if (!isValidFid(fa) || !isValidFid(fb) || fa === fb) return new Response("Not found", { status: 404 });
  const [pa, pb] = await Promise.all([personaOf(fa), personaOf(fb)]);
  return pa && pb ? duelCard(fa, fb, pa, pb) : familiarCard(fa, pa);
}
