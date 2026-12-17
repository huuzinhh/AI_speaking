import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Speaking Partner",
  description: "Real-time English speaking practice with AI",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
