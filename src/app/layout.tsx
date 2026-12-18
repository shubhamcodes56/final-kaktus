import type { Metadata, Viewport } from "next";
import { Space_Grotesk, Fira_Code, Lexend_Exa, Oxanium } from "next/font/google";
import "katex/dist/katex.min.css";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";
import { ThemeProvider, themeBootScript } from "@/components/theme/ThemeProvider";
import { Toaster } from 'sonner';

const customFont = Space_Grotesk({
  variable: "--font-custom",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});

const customMono = Fira_Code({
  variable: "--font-custom-mono",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});

// Thin, wide geometric display face (headlines)
const displayFont = Lexend_Exa({
  variable: "--font-ow-display",
  subsets: ["latin"],
  weight: ["200", "300", "400"],
});

// Squared, rounded tech face (labels, buttons, the wordmark)
const techFont = Oxanium({
  variable: "--font-ow-tech",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export const metadata: Metadata = {
  title: "OPENWELL LABS",
  description: "Design, wire, simulate and flash hardware with an AI co-pilot.",
  icons: { icon: "/brand/openwell-mark.png" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${customFont.variable} ${customMono.variable} ${displayFont.variable} ${techFont.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="min-h-full flex flex-col font-sans relative">
        <ThemeProvider>
          <AuthProvider>
            {children}
          </AuthProvider>
        </ThemeProvider>
        <Toaster richColors closeButton />
      </body>
    </html>
  );
}
