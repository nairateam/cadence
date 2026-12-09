import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cadence",
    short_name: "Cadence",
    description: "Turn any PDF into a natural-sounding audiobook, and read along as it plays.",
    start_url: "/",
    display: "standalone",
    background_color: "#F4F0E8",
    theme_color: "#F4F0E8",
    id: "/",
    scope: "/",
    orientation: "portrait",
    categories: ["books", "education", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    // Puts Cadence in Android's share sheet for PDFs (handled in public/sw.js).
    share_target: {
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: { files: [{ name: "pdf", accept: ["application/pdf", ".pdf"] }] },
    },
  };
}
