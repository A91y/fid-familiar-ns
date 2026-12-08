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

  const miniapp = {
    version: "1",
    name: config.name,
    iconUrl: images.icon,
    homeUrl: baseUrl(),
    imageUrl: images.embed,
    buttonTitle: config.buttonTitle,
    splashImageUrl: images.splash,
    splashBackgroundColor: config.backgroundColor,
    subtitle: config.subtitle,
    description: config.description,
    primaryCategory: config.primaryCategory,
    tags: config.tags,
    tagline: config.tagline,
    ogTitle: config.name.slice(0, 30),
    ogDescription: config.description.slice(0, 100),
    ogImageUrl: images.embed,
    heroImageUrl: images.embed,
    // Keep test apps out of search. Remove when you want to be listed.
    noindex: true,
  };

  return Response.json({
    ...(FARCASTER_HEADER && FARCASTER_PAYLOAD && FARCASTER_SIGNATURE
      ? { accountAssociation: { header: FARCASTER_HEADER, payload: FARCASTER_PAYLOAD, signature: FARCASTER_SIGNATURE } }
      : {}),
    miniapp,
  });
}
