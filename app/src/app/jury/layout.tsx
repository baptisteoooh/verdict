import type { Metadata } from "next";

export const metadata: Metadata = { title: "Jury room" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
