import { baseUrl, config, imageUrls } from "@/lib/config";

/**
 * The manifest Farcaster reads from https://<your-domain>/.well-known/farcaster.json
 * Generated from lib/config.ts. accountAssociation proves you own the domain;
 * it is optional for opening/sharing the app, required for "Add app",
 * notifications and the app directory. See AGENTS.md > "Sign the manifest".
 */
export function GET() {
  const images = imageUrls();
  const { FARCASTER_HEADER, FARCASTER_PAYLOAD, FARCASTER_SIGNATURE } = process.env;
  const signed = Boolean(FARCASTER_HEADER && FARCASTER_PAYLOAD && FARCASTER_SIGNATURE);

  const miniapp = {
    version: "1",
    name: config.name,
    iconUrl: images.icon,
    homeUrl: baseUrl(),
    splashImageUrl: images.splash,
    splashBackgroundColor: config.backgroundColor,
    subtitle: config.subtitle,
    description: config.description,
    primaryCategory: config.primaryCategory,
    tags: config.tags,
    tagline: config.tagline,
    ogTitle: config.name.slice(0, 30),
    ogDescription: config.description.slice(0, 100),
    ogImageUrl: images.og,
    heroImageUrl: images.og,
    // Search lists only signed manifests, so an unsigned deploy stays out of it.
    noindex: !signed,
  };

  return Response.json({
    ...(signed
      ? { accountAssociation: { header: FARCASTER_HEADER, payload: FARCASTER_PAYLOAD, signature: FARCASTER_SIGNATURE } }
      : {}),
    miniapp,
  });
}
