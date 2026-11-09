import type { Metadata } from "next";
import { DM_Sans } from "next/font/google";
import "./globals.css";

const workspaceFont = DM_Sans({
  variable: "--font-workspace",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "UNC CS Classroom Scheduling",
  description: "COMP 523 Team H — calendar integration and classroom scheduling",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${workspaceFont.variable} h-full antialiased`}
    >
      {/* Browser tools (e.g. Playwright codegen's data-pw-cursor) add attributes to <body> before React hydrates. */}
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
