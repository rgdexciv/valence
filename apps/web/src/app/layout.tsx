import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Manrope } from "next/font/google";
import "./globals.css";

// Greek is needed for α, β, δ, π and μ in the readouts
const ui = Manrope({ variable: "--font-ui", subsets: ["latin", "greek"] });
const code = JetBrains_Mono({ variable: "--font-code", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Valence: sketch a molecule, fold it into 3D",
  description:
    "Draw a 2D skeletal structure and watch a live force field fold it into its 3D shape. Build atom by atom, twist bonds, flip rings, and explore organic and inorganic chemistry.",
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${ui.variable} ${code.variable} h-full antialiased`}>
      <body className="h-full">{children}</body>
    </html>
  );
}
