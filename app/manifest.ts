import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return { name: "Asistente UNI", short_name: "UNI", description: "Tu centro de organización universitaria", id: "/", scope: "/", start_url: "/", display: "standalone", background_color: "#0e1116", theme_color: "#4f46e5",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }, { src: "/icon.svg", sizes: "any", type: "image/svg+xml" }] };
}
