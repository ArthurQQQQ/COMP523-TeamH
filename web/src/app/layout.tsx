import type { Metadata } from "next";
import "./globals.css";
import "./liquid-glass.css";

export const metadata: Metadata = {
  title: "UNC CS Classroom Scheduling",
  description: "COMP 523 Team H — calendar integration and classroom scheduling",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-appearance={process.env.COMP523_APPEARANCE === "light" ? "light" : "dark"}
      className="h-full antialiased"
    >
      {/* Browser tools (e.g. Playwright codegen's data-pw-cursor) add attributes to <body> before React hydrates. */}
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
