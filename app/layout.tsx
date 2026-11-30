import "./globals.css";
import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "Fieldwork · Research workspace",
  description: "Personal research and planning workspace — local demonstration",
};
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
