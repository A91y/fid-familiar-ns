import type { Metadata } from "next";
import { baseUrl, config, embed } from "@/lib/config";
import { isValidFid, type Persona } from "@/lib/familiar";
import { cacheGet } from "@/lib/limits";

/** A FID from a URL segment: plain digits only, so "1e3" or "0x10" never alias another card. */
export const fidParam = (s: string) => (/^[1-9][0-9]{0,7}$/.test(s) ? Number(s) : NaN);

export const personaOf = (fid: number) => (isValidFid(fid) ? cacheGet<Persona>(`persona:${fid}`) : Promise.resolve(null));

/** Cast embed for a share page: its own image, and a button that opens the app. */
export function shareMetadata(title: string, imagePath: string, buttonTitle: string): Metadata {
  const base = embed();
  const imageUrl = `${baseUrl()}${imagePath}`;
  return {
    title,
    description: config.description,
    openGraph: { title, description: config.description, images: [{ url: imageUrl, width: 1200, height: 800 }] },
    twitter: { card: "summary_large_image", title, images: [imageUrl] },
    other: { "fc:miniapp": JSON.stringify({ ...base, imageUrl, button: { ...base.button, title: buttonTitle } }) },
  };
}

/** Changes when a familiar is resummoned, so Farcaster does not reuse an old card. */
export const version = (...personas: (Persona | null)[]) =>
  encodeURIComponent(personas.map((p) => p?.name ?? "x").join("-"));
