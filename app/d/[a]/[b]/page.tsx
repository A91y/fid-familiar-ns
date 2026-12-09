import type { Metadata } from "next";
import App from "@/app/App";
import { config } from "@/lib/config";
import { isValidFid } from "@/lib/familiar";
import { fidParam, personaOf, shareMetadata, version } from "@/lib/share";

type Props = { params: Promise<{ a: string; b: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { a, b } = await params;
  const fa = fidParam(a);
  const fb = fidParam(b);
  if (!isValidFid(fa) || !isValidFid(fb)) return {};
  const [pa, pb] = await Promise.all([personaOf(fa), personaOf(fb)]);
  return shareMetadata(`Familiar duel | ${config.name}`, `/images/d/${fa}/${fb}?v=${version(pa, pb)}`, "Duel me");
}

export default function DuelPage() {
  return <App />;
}
