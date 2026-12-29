import "@fontsource-variable/manrope";
import "@fontsource-variable/fraunces";
import "./style.css";
export const metadata = { title: "GastroBiznes360 · Panel szefa kuchni" };
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pl">
      <body>{children}</body>
    </html>
  );
}
