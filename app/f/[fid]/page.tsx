import type { Metadata } from "next";
import App from "@/app/App";
import { config } from "@/lib/config";
import { isValidFid } from "@/lib/familiar";
import { fidParam, personaOf, shareMetadata, version } from "@/lib/share";

type Props = { params: Promise<{ fid: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const fid = fidParam((await params).fid);
  if (!isValidFid(fid)) return {};
  const persona = await personaOf(fid);
  const name = persona ? persona.name.charAt(0).toUpperCase() + persona.name.slice(1) : "A mystery familiar";
  return shareMetadata(`${name} | ${config.name}`, `/images/f/${fid}?v=${version(persona)}`, "Summon yours");
}

export default function FamiliarPage() {
  return <App />;
}
