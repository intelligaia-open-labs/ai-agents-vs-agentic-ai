import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AI Agents vs Agentic AI",
  description:
    "Side-by-side comparison of two architectures handling the same enterprise incident.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
