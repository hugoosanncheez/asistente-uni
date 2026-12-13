import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Flash } from "@/components/Flash";

export const metadata: Metadata = { title: "Asistente UNI", description: "Tu centro de organización universitaria", icons: { icon: "/icon.svg", apple: "/apple-icon.png" }, appleWebApp: { capable: true, title: "Asistente UNI" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}catch(e){}` }} /></head>
      <body>{children}<Suspense><Flash /></Suspense></body>
    </html>
  );
}
